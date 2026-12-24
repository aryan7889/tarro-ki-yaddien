// The design vocabulary. The AI may only write OpenUI Lang using these components, so it can never
// return HTML or code. It also never writes the words on the card: Text points at a slot, and the
// words come from the checked content.
import { createLibrary, defineComponent } from "@openuidev/lang-core";
import { z } from "zod/v4";

export const DISPLAY = ["Fraunces", "Playfair Display", "Cormorant Garamond", "Libre Caslon Display", "Newsreader",
  "Instrument Serif", "Archivo", "Space Grotesk", "Bricolage Grotesque", "Syne", "Big Shoulders Display", "Caveat"];
export const BODY = ["Newsreader", "Instrument Sans", "Archivo", "Space Grotesk", "IBM Plex Mono", "Cormorant Garamond"];
export const HINDI = ["Tiro Devanagari Hindi", "Rozha One", "Kalam", "Mukta"];
export const TEXTURES = ["none", "grain", "ruled", "graph", "laid", "halftone"];
export const FORMATS = { landscape: [3, 2], portrait: [5, 7], square: [1, 1] }; // width : height
export const FIELDS = ["rays", "rings", "rain", "waves", "dots", "scatter", "stripes", "steps", "arches", "grid",
  "sun", "hills", "windows", "petals", "threads", "confetti"];
export const OBJECTS = ["oil lamp", "sweets", "moon", "house", "window", "stairs", "kite", "tree", "leaf", "flower", "river",
  "boat", "train", "bicycle", "bird", "book", "letter", "cup", "cooking pot", "hands", "umbrella", "cloud", "firework",
  "drum", "chair", "key", "clock", "bangles", "swing", "star"];
const COLOURS = ["paper", "ink", "accent", "second"];
const colour = (what) => z.enum(COLOURS).describe(what);
const hex = (what) => z.string().describe(`${what}, a hex code like "#RRGGBB"`);
const share = z.number().describe("1 to 10, how much room it takes compared with its neighbours");

// The card is divided like a magazine page: rows and columns inside each other. Areas can never overlap or
// leave the card, whatever the AI writes, and there is no limit to the layouts it can make.
export function build(define, create, renderers = {}) {
  const make = (name, description, props) => define({ name, description, props: z.object(props), component: renderers[name] ?? null });
  const Palette = make("Palette", "Four colours that belong to this memory",
    { paper: hex("main background"), ink: hex("reads clearly on paper"), accent: hex("strong colour"), second: hex("supporting colour") });
  const Type = make("Type", "The typefaces", { display: z.enum(DISPLAY), body: z.enum(BODY), hindi: z.enum(HINDI) });
  const Text = make("Text", "Places one content slot. The words are filled in automatically, so never write them", {
    slot: z.string().describe("slot name"), size: z.enum(["huge", "large", "medium", "small"]),
    look: z.enum(["normal", "italic", "caps", "bold", "vertical"]), color: colour("text colour") });
  const Field = make("Field", "Abstract picture made of a repeating form", {
    kind: z.enum(FIELDS), color: colour("main colour"), second: colour("other colour"), amount: z.number().describe("1 sparse to 10 dense") });
  const Object_ = make("Object", "Illustration of one thing that the person spoke of", {
    kind: z.enum(OBJECTS), color: colour("main colour"), second: colour("other colour"), drawing: z.enum(["solid", "line", "print"]) });
  const Words = make("Words", "An area that holds 1 to 3 texts, one below the other", {
    share, ground: colour("background of this area"), texts: z.array(Text.ref), align: z.enum(["left", "center", "right"]),
    place: z.enum(["top", "middle", "bottom", "spread"]), line: z.enum(["none", "above", "below", "frame"]) });
  const Art = make("Art", "An area that holds one picture", {
    share, ground: colour("background of this area"), picture: z.union([Object_.ref, Field.ref]),
    crop: z.enum(["whole", "close", "very close"]).describe("how far the picture is cut by the area's edges") });
  const Space = make("Space", "A quiet empty area", { share, ground: colour("background of this area") });
  const leaves = [Words.ref, Art.ref, Space.ref];
  // Rows and columns hold each other, so the inner list is described as "any area".
  const areas = z.lazy(() => z.array(z.union([...leaves, Row.ref, Column.ref])));
  const Row = make("Row", "Places its areas side by side", { share, areas });
  const Column = make("Column", "Places its areas from top to bottom", { share, areas });
  const Card = make("Card", "The whole postcard", {
    theme: z.string().describe("name of this visual direction, 2 to 5 words"),
    why: z.string().describe("one sentence: how the design comes from what this person said"),
    format: z.enum(Object.keys(FORMATS)), palette: Palette.ref, type: Type.ref,
    texture: z.enum(TEXTURES), layout: z.union([Row.ref, Column.ref]) });
  return create({ root: "Card", components: [Card, Palette, Type, Row, Column, Words, Art, Space, Text, Object_, Field] });
}
export const library = build(defineComponent, createLibrary);
