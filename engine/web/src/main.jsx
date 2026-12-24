import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Postcard } from "./card.jsx";
import "./fonts.js";
import "./style.css";

const collections = JSON.parse(document.getElementById("collections").textContent);
const LABEL = { both_remember: "Both remember", remembered_differently: "Remembered differently", only_dadi: "Only Dadi", only_grandchild: "Only grandchild" };
const HEAR = { dadi: "Hear Dadi", grandchild: "Hear grandchild" };

// One voice at a time. Pressing the same button again stops it.
let audio = null, release = null;
function silence() { audio?.pause(); release?.(); audio = release = null; }

function Voice({ who, clip }) {
  const [playing, setPlaying] = useState(false), [broken, setBroken] = useState(false);
  const press = () => {
    if (playing) return silence();
    silence();
    audio = new Audio(clip);
    release = () => setPlaying(false);
    audio.onended = silence;
    setPlaying(true);
    audio.play().catch((e) => { if (e.name !== "AbortError") { silence(); setBroken(true); } });
  };
  return (
    <button type="button" className="voice" aria-pressed={playing} onClick={press}>
      <svg viewBox="0 0 12 12" aria-hidden="true">{playing ? <path d="M2 2h8v8H2z" /> : <path d="M2.5 1l8 5-8 5z" />}</svg>
      {broken ? "This clip could not be played" : HEAR[who]}
    </button>
  );
}

function Memory({ item }) {
  return (
    <li>
      {item.type && <p className="kind">{LABEL[item.type]}</p>}
      <p className="point">{item.text}</p>
      {item.said.map((s) => <p key={s.who} className="spoken" lang="hi">{s.words}</p>)}
      <div className="voices">{item.said.map((s) => <Voice key={s.who} {...s} />)}</div>
    </li>
  );
}

function Viewer({ collection, index, onMove, onClose }) {
  const dialog = useRef(null), card = collection.cards[index], count = collection.cards.length;
  useEffect(() => { dialog.current.showModal(); return silence; }, []);
  useEffect(() => { silence(); dialog.current.scrollTop = 0; }, [index]);
  const move = (by) => onMove((index + by + count) % count);
  return (
    <dialog ref={dialog} aria-label={`${card.slots.name}: ${card.slots.title}`} onClose={onClose}
      onClick={(e) => e.target === dialog.current && dialog.current.close()}
      onKeyDown={(e) => { if (e.key === "ArrowRight") move(1); if (e.key === "ArrowLeft") move(-1); }}>
      <div className="viewer">
        <div className={`stage ${card.look.format}`} key={index}><div><Postcard card={card} number={index + 1} count={count} /></div></div>
        <div className="told">
          <h2>{card.slots.name}</h2>
          <p className="essence">{card.slots.essence}</p>
          <ul>{card.memories.map((m, i) => <Memory key={i} item={m} />)}</ul>
        </div>
      </div>
      <nav>
        <button type="button" onClick={() => move(-1)}>Previous</button>
        <span>{index + 1} of {count}</span>
        <button type="button" onClick={() => move(1)}>Next</button>
        <button type="button" className="close" onClick={() => dialog.current.close()}>Close</button>
      </nav>
    </dialog>
  );
}

function Gallery() {
  const [open, setOpen] = useState(null);
  return (
    <>
      <header><h1>Do Yaadein</h1><p>One day, kept by two people. Open a card to hear them tell it.</p></header>
      <main>
        {!collections.length && <p className="empty">No postcards yet. Add the two recordings and run <code>python run.py</code>.</p>}
        {collections.map((c, n) => (
          <section key={c.id} className="collection" aria-label={c.title}>
            <div className="heading"><h2>{c.title}</h2><p>{new Date(c.created).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}</p></div>
            <div className="table">
              {c.cards.map((card, i) => (
                <button type="button" key={card.who} className={`lay ${card.look.format} at${i % 3}`} style={{ "--i": i }} onClick={() => setOpen([n, i])}
                  aria-label={`Open the postcard of ${card.slots.name}: ${card.slots.title}`}>
                  <Postcard card={card} number={i + 1} count={c.cards.length} />
                </button>
              ))}
            </div>
          </section>
        ))}
      </main>
      {open && <Viewer collection={collections[open[0]]} index={open[1]} onMove={(i) => setOpen([open[0], i])} onClose={() => setOpen(null)} />}
    </>
  );
}

createRoot(document.getElementById("app")).render(<StrictMode><Gallery /></StrictMode>);
