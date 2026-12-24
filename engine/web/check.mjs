// Python sends OpenUI Lang programs as JSON on stdin; this parses each one and lists what is wrong with it.
// The rules keep every card printable and readable. They never decide what it should look like.
import { createParser } from "@openuidev/lang-core";
import { library } from "./src/schema.js";
import { HEX, contrast, describe, fits, prepare } from "./src/layout.js";

const parser = createParser(library.toJSONSchema(), library.root);

function problems(card, slots, objects) {
  const out = [], p = card.palette.props;
  for (const [name, value] of Object.entries(p)) if (!HEX.test(value)) out.push(`the colour ${name} is "${value}"; write a hex code like "#RRGGBB"`);
  if (out.length) return out;
  if (contrast(p.ink, p.paper) < 6) out.push(`ink ${p.ink} is hard to read on paper ${p.paper}; make one much darker or lighter`);
  if (contrast(p.accent, p.paper) < 1.5) out.push(`accent ${p.accent} disappears on paper ${p.paper}; choose a colour that stands out`);
  const { areas } = describe(prepare(card, slots));
  const used = areas.flatMap((a) => (a.type === "Words" ? a.texts.map((t) => t.slot) : []));
  for (const s of Object.keys(slots)) if ((s === "title" || s.endsWith("quote")) && !used.includes(s))
    out.push(`the slot "${s}" is missing`);
  const art = areas.filter((a) => a.type === "Art");
  if (!art.length) out.push("there is no picture; add one Art area");
  for (const a of art) if (a.isObject && !objects.includes(a.picture))
    out.push(`nobody spoke of a ${a.picture}; draw ${objects.join(", ") || "a Field"} or use a Field`);
  if (art.length > 3) out.push("there are more than 3 pictures; keep the strongest one or two");
  if (areas.length > 9) out.push("there are too many areas; use 3 to 6");
  const crowded = areas.filter((a) => !fits(a, slots, card.format));
  if (crowded.length) out.push(`there is not enough room for ${crowded.map((a) => a.texts.map((t) => t.slot).join(" and ") || a.type).join(", ")}; `
    + "use fewer areas, or stack them instead of placing them side by side");
  return out;
}

let input = "";
for await (const chunk of process.stdin) input += chunk;
console.log(JSON.stringify(JSON.parse(input).map(({ program, slots, objects }) => {
  const result = parser.parse(program);
  const errors = result.meta.errors.map((e) => `${e.component ?? ""} ${e.path ?? ""}: ${e.message}`);
  if (result.meta.unresolved?.length) errors.push(`used but never defined: ${result.meta.unresolved.join(", ")}`);
  if (!errors.length && (result.meta.incomplete || !result.root)) errors.push("the program is not complete");
  if (errors.length) return { problems: errors };
  const wrong = problems(result.root.props, slots, objects);
  return { problems: wrong, look: describe(prepare(result.root.props, slots)) };
})));
