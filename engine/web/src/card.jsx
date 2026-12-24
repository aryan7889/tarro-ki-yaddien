// Turns a checked OpenUI program into a postcard. These are the only React components the AI can reach.
import { createContext, useContext, useLayoutEffect, useMemo, useRef } from "react";
import { Renderer, createLibrary, defineComponent, useRenderNode } from "@openuidev/react-lang";
import { FieldArt, ObjectArt } from "./art.jsx";
import { SIZE, contrast, describe, isVertical, prepare, readable, shareOf, tallness } from "./layout.js";
import { FORMATS, build } from "./schema.js";

const Content = createContext(null); // words of this card, its number in the collection
const Look = createContext(null); // palette, typefaces, measured areas

const flex = (props) => ({ flexGrow: shareOf({ props }), flexShrink: 1, flexBasis: 0 });
const isHindi = (text) => /[\u0900-\u097f]/.test(text);

function Postmark({ number, count }) {
  const id = `ring-${number}-${count}`;
  return (
    <svg className="postmark" viewBox="0 0 60 60" aria-hidden="true">
      <path id={id} d="M30 30m-20.5 0a20.5 20.5 0 1 1 41 0a20.5 20.5 0 1 1-41 0" fill="none" />
      <circle cx="30" cy="30" r="28.5" className="ring" /><circle cx="30" cy="30" r="16.5" className="ring" />
      <text className="around"><textPath href={`#${id}`} textLength="126">DO YAADEIN · TWO MEMORIES ·</textPath></text>
      <text x="30" y="34.6" textAnchor="middle" className="number">{number}/{count}</text>
    </svg>
  );
}

function Words({ props }) {
  const { slots, number, count } = useContext(Content), { palette, type, card } = useContext(Look);
  const box = useRef(null), texts = props.texts.map((t) => t.props), vertical = isVertical(texts), tall = tallness(card.format);

  // Make the words as large as the area allows. If they do not fit at the smallest size, go a little below it.
  useLayoutEffect(() => {
    const area = box.current, inner = area.firstElementChild;
    const fit = () => {
      const set = (all, lead = all) => {
        for (const el of inner.querySelectorAll("[data-size]")) {
          const [min, max] = SIZE[el.dataset.size];
          const t = el.dataset.size === "huge" ? lead : all;
          el.style.fontSize = `${((t >= 0 ? min + (max - min) * t : min * (1 + t)) * tall).toFixed(3)}cqw`;
        }
        // Text pushed out at the top does not count as scrollable, so measure the words themselves.
        const style = getComputedStyle(inner), lines = [...inner.children];
        const room = inner.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
        const used = lines.reduce((n, l) => n + l.offsetHeight, 0) + parseFloat(style.rowGap) * (lines.length - 1);
        return used <= room * 0.985 && lines.every((l) => l.scrollWidth <= l.clientWidth) && inner.scrollWidth <= inner.clientWidth;
      };
      const largest = (low, works) => {
        let high = 1;
        if (works(high)) return high;
        for (let i = 0; i < 11; i++) { const mid = (low + high) / 2; if (works(mid)) low = mid; else high = mid; }
        return low;
      };
      // First all texts together, a little held back, then the leading text takes the room that is left.
      const all = largest(-0.3, set), calm = all > 0 ? all * 0.7 : all;
      set(calm, largest(all, (lead) => set(calm, lead)));
    };
    fit();
    document.fonts?.ready.then(fit);
    const watch = new ResizeObserver(fit);
    watch.observe(area);
    return () => watch.disconnect();
  }, [slots]);

  return (
    <div ref={box} className={`area words line-${props.line} ${vertical ? "upright" : ""}`} style={{ ...flex(props), background: palette[props.ground], color: palette[props.ground] }}>
      <div className={`inner align-${props.align} place-${props.place}`} style={{ "--rule": readable(palette, "accent", props.ground, 1.8) }}>
        {texts.map((t) => {
          const text = slots[t.slot], hindi = isHindi(text), display = t.size === "huge" || t.slot === "title";
          return (
            <p key={t.slot} data-size={t.size} data-slot={t.slot} lang={hindi ? "hi" : "en"}
              className={`${hindi ? "hindi" : t.look} ${display ? "display" : ""}`}
              style={{ color: readable(palette, t.color, props.ground, t.size === "huge" ? 3 : 4.5), fontFamily: `"${hindi ? type.hindi : display ? type.display : type.body}"` }}>
              {t.slot === "name" && !vertical && <Postmark number={number} count={count} />}<span>{text}</span>
            </p>
          );
        })}
      </div>
    </div>
  );
}

function Art({ props }) {
  const { slots } = useContext(Content), { palette, areaOf } = useContext(Look);
  const { typeName, props: picture } = props.picture, area = areaOf(props);
  const main = readable(palette, picture.color, props.ground, 1.6);
  let second = palette[picture.second];
  if (second === main || contrast(second, palette[props.ground]) < 1.25)
    second = Object.values(palette).find((c) => c !== main && contrast(c, palette[props.ground]) >= 1.25) ?? main;
  return (
    <div className="area picture" style={{ ...flex(props), background: palette[props.ground], color: palette[props.ground], "--m": main, "--s": second, "--g": palette[props.ground] }}>
      {typeName === "Object" ? <ObjectArt {...picture} crop={props.crop} w={area.w} h={area.h} /> : <FieldArt {...picture} crop={props.crop} seed={slots.title} w={area.w} h={area.h} />}
    </div>
  );
}

function Division({ props, direction }) {
  const renderNode = useRenderNode();
  return <div className="division" style={{ ...flex(props), flexDirection: direction }}>{renderNode(props.areas)}</div>;
}

function Card({ props }) {
  const renderNode = useRenderNode(), { slots } = useContext(Content);
  const look = useMemo(() => {
    const card = prepare(props, slots), leaves = [];
    const walk = (n) => (n.props.areas ? n.props.areas.forEach(walk) : leaves.push(n.props));
    walk(card.layout);
    const { areas } = describe(card);
    return { card, palette: card.palette.props, type: card.type.props, areaOf: (p) => areas[leaves.indexOf(p)] ?? { w: 1, h: 1 } };
  }, [props, slots]);
  const { palette, card } = look, [w, h] = FORMATS[card.format];
  return (
    <Look.Provider value={look}>
      <div className={`postcard ${card.format}`} data-theme={card.theme} style={{ aspectRatio: `${w} / ${h}`, background: palette.paper, color: palette.ink }}>
        <div className="sheet">{renderNode(card.layout)}</div>
        {card.texture !== "none" && <div className={`texture ${card.texture}`} style={{ color: palette.ink }} />}
      </div>
    </Look.Provider>
  );
}

const library = build(defineComponent, createLibrary, {
  Card, Words, Art,
  Row: (p) => <Division {...p} direction="row" />,
  Column: (p) => <Division {...p} direction="column" />,
  Space: ({ props }) => <Space {...props} />,
  // These three are read by their parent and never drawn alone.
  Palette: () => null, Type: () => null, Text: () => null, Object: () => null, Field: () => null,
});
function Space(props) {
  const ground = useContext(Look).palette[props.ground];
  return <div className="area" style={{ ...flex(props), background: ground, color: ground }} />;
}

export function Postcard({ card, number, count }) {
  const content = useMemo(() => ({ slots: card.slots, number, count }), [card, number, count]);
  return (
    <Content.Provider value={content}>
      <Renderer response={card.program} library={library} isStreaming={false} onError={(e) => e.length && console.error("postcard", e)} />
    </Content.Provider>
  );
}
