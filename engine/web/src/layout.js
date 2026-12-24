// Shared by the checks and the page: where every area lies, and which colours can be read on each other.
import { FORMATS } from "./schema.js";

export const HEX = /^#[0-9a-fA-F]{6}$/;
const light = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

// The colour the AI asked for if it can be read on this ground, otherwise the clearest one of its own palette.
export function readable(palette, wanted, ground, min = 4.5) {
  const on = palette[ground];
  if (contrast(palette[wanted], on) >= min) return palette[wanted];
  return Object.values(palette).sort((a, b) => contrast(b, on) - contrast(a, on))[0];
}

export const shareOf = (area) => Math.min(60, Math.max(0.5, Number(area.props.share) || 1));

// Flat list of areas with their place on a card that is 1 wide.
export function describe(card) {
  const [w, h] = FORMATS[card.format], areas = [];
  const walk = (node, x, y, width, height) => {
    const { typeName: type, props } = node;
    if (type !== "Row" && type !== "Column") {
      areas.push({ type, x, y, w: width, h: height, ground: props.ground, line: props.line, texts: (props.texts ?? []).map((t) => t.props),
        picture: props.picture?.props?.kind ?? null, isObject: props.picture?.typeName === "Object", crop: props.crop });
      return;
    }
    const total = props.areas.reduce((n, a) => n + shareOf(a), 0);
    for (const a of props.areas) {
      const part = shareOf(a) / total;
      if (type === "Row") { walk(a, x, y, width * part, height); x += width * part; }
      else { walk(a, x, y, width, height * part); y += height * part; }
    }
  };
  walk(card.layout, 0, 0, 1, h / w);
  return { theme: card.theme, why: card.why, format: card.format, palette: card.palette.props, type: card.type.props,
    texture: card.texture, areas };
}

const LEAVES = ["Words", "Art", "Space"];
const leavesOf = (node) => (LEAVES.includes(node.typeName) ? [node] : (node.props.areas ?? []).flatMap(leavesOf));
const needed = (slot) => ["title", "name", "quote"].includes(slot) || slot.endsWith("_quote");

// Letter sizes in hundredths of the card's width: [smallest comfortable, largest].
export const SIZE = { huge: [5.4, 25], large: [3.8, 9], medium: [3, 6], small: [2.6, 3.3] };
export const tallness = (format) => (format === "portrait" ? 1.25 : 1); // portrait cards are shown narrower
export const isVertical = (texts) => texts.length === 1 && texts[0].look === "vertical";

// Estimates, with some reserve, whether the words fit their area at the smallest comfortable size.
export function fits(area, slots, format) {
  if (area.type !== "Words") return Math.min(area.w, area.h) >= 0.07;
  const size = (t) => (SIZE[t.size][0] / 100) * tallness(format), framed = area.line === "frame" ? 0.06 : 0;
  if (isVertical(area.texts)) return area.w >= 0.13 && area.h >= slots[area.texts[0].slot].length * size(area.texts[0]) * 0.62 + 0.1;
  const width = area.w - 0.09 - framed;
  let height = 0.1 + framed + (area.texts.length - 1) * 0.02;
  for (const t of area.texts) {
    const text = slots[t.slot], hindi = /[\u0900-\u097f]/.test(text), letter = size(t) * (hindi ? 0.46 : t.look === "caps" ? 0.7 : 0.54);
    if (Math.max(...text.split(/\s+/).map((w) => w.length)) * letter > width) return false;
    height += t.slot === "name" ? size(t) * 3.2 : Math.ceil((text.length * letter * 1.12) / width) * size(t) * (hindi ? 1.55 : t.size === "huge" ? 1.1 : 1.36);
  }
  return width > 0.16 && area.h >= height;
}

// The AI sometimes puts a text or a picture straight into a row or column. Give it the area it needs.
function wrap(node) {
  const area = (typeName, props) => ({ type: "element", partial: false, typeName, props: { share: 3, ground: "paper", ...props } });
  node.props.areas = node.props.areas.flat().filter((a) => a?.typeName).map((a) => {
    if (a.typeName === "Text") return area("Words", { texts: [a], align: "left", place: "middle", line: "none" });
    if (["Object", "Field"].includes(a.typeName)) return area("Art", { picture: a, crop: "whole" });
    if (a.props.areas) wrap(a);
    return a;
  }).filter((a) => !a.props.areas || a.props.areas.length);
}

// Removes clutter: stray blocks of colour, stamp-sized pictures and boxes around every text.
function calm(card) {
  const { areas } = describe(card), leaves = leavesOf(card.layout);
  const whole = areas.reduce((n, a) => n + a.w * a.h, 0), size = (l) => (areas[leaves.indexOf(l)].w * areas[leaves.indexOf(l)].h) / whole;
  const art = leaves.filter((l) => l.typeName === "Art").sort((a, b) => size(b) - size(a));
  for (const small of art.slice(1)) if (size(small) < 0.07) small.typeName = "Space";
  const walk = (node) => {
    const areas = node.props.areas ?? [];
    areas.forEach((a, i) => {
      if (a.typeName !== "Space") return walk(a);
      // An empty area joins its neighbour, so it reads as open space and not as another block.
      const near = areas[i - 1] ?? areas.slice(i + 1).find((n) => n.typeName !== "Space");
      const leaf = near && (leavesOf(near).find((l) => l.typeName === "Words") ?? leavesOf(near)[0]);
      a.props.ground = leaf?.props.ground ?? "paper";
    });
  };
  walk(card.layout);
  let lines = 0;
  for (const l of leaves) if (l.typeName === "Words" && l.props.line !== "none" && ++lines > 1) l.props.line = "none";
}

// Corrects small slips, such as a text too many or an area a little too small, without changing the AI's idea.
// The checks and the page both use it, so what was checked is what is shown.
export function prepare(original, slots) {
  const card = JSON.parse(JSON.stringify(original));
  wrap(card.layout);
  const leaves = leavesOf(card.layout), words = leaves.filter((l) => l.typeName === "Words"), seen = new Set();
  let extra = 0;
  for (const l of leaves) if (l.typeName === "Art" && !l.props.picture?.props?.kind) l.typeName = "Space";
  for (const l of leaves) if (!(l.props.ground in card.palette.props)) l.props.ground = "paper";
  for (const area of words) {
    area.props.texts = area.props.texts.filter(({ props: t }) => {
      if (!(t.slot in slots) || seen.has(t.slot) || (!needed(t.slot) && ++extra > 2)) return false;
      return seen.add(t.slot);
    });
  }
  const filled = words.filter((a) => a.props.texts.length);
  // Words that every card needs go to the emptiest text area if the AI left them out.
  for (const slot of Object.keys(slots).filter((s) => needed(s) && !seen.has(s)).reverse()) {
    if (!filled.length) break;
    const letters = (a) => a.props.texts.reduce((n, t) => n + slots[t.props.slot].length, 0);
    const home = filled.reduce((a, b) => (letters(b) / shareOf(b) < letters(a) / shareOf(a) ? b : a));
    home.props.texts.push({ type: "element", typeName: "Text", partial: false,
      props: { slot, size: slot === "name" ? "small" : "medium", look: "normal", color: "ink" } });
  }
  for (const a of words) if (!a.props.texts.length) { a.typeName = "Space"; }
  const texts = filled.flatMap((a) => a.props.texts.map((t) => t.props));
  // One text leads. The title does if the AI named no leader.
  const lead = texts.find((t) => t.size === "huge") ?? texts.find((t) => t.slot === "title");
  for (const t of texts) if (t !== lead && t.size === "huge") t.size = "large";
  if (lead) lead.size = "huge";
  for (const t of texts) if (t.slot === "name" && t !== lead) t.size = "small";
  for (const a of filled) for (const { props: t } of a.props.texts)
    if (t.look === "vertical" && (a.props.texts.length > 1 || slots[t.slot].length > 26 || t.slot.includes("quote"))) t.look = "normal";

  calm(card);

  // Give areas that are too small a larger share, a little at a time.
  const paths = [];
  const trace = (node, path) => (node.props.areas ? node.props.areas.forEach((c) => trace(c, [...path, c])) : paths.push(path));
  trace(card.layout, []);
  for (let n = 0; n < 60; n++) {
    const { areas } = describe(card);
    const small = areas.map((a, i) => (fits(a, slots, card.format) ? -1 : i)).filter((i) => i >= 0);
    if (!small.length) break;
    for (const i of small) for (const node of paths[i]) node.props.share = shareOf(node) * 1.07;
  }
  return card;
}
