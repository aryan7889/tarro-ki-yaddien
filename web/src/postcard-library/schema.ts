import { z } from 'zod/v4';
import { STICKERS, type StickerName } from './stickers.ts';

/** The vocabulary of a postcard. The AI answers in OpenUI Lang and can only use these parts and choices, so it can never
 *  write HTML, code, a free colour or a person's words. The browser and the server's checker share this file.
 *  Saved cards depend on it: add choices freely, but keep the old ones. */
export const LIBRARY_VERSION = '1';

export const LAYOUTS = ['tall', 'wide', 'poster', 'window', 'letter', 'split', 'diary', 'ribbon'] as const;
export const COLOURS = ['rainy-night', 'lamp-gold', 'river-blue', 'monsoon-green', 'brick-dusk', 'mango-morning', 'rose-evening',
  'snow-day', 'clay-earth', 'moss-garden', 'violet-festival', 'paper-letter',
  'peacock-teal', 'haldi-yellow', 'midnight-indigo', 'lotus-pink', 'copper-night', 'pista-morning'] as const;
export const TIMES = ['dawn', 'day', 'dusk', 'night'] as const;
export const GROUNDS = ['field', 'railway', 'water', 'street', 'hills', 'room', 'courtyard', 'snow', 'rooftop'] as const;
export const PLACES = ['left', 'center', 'right', 'sky'] as const;
export const SIZES = ['small', 'medium', 'large'] as const;
export const HIGHLIGHTS = ['quote', 'banner', 'framed'] as const;
export const LISTS = ['lines', 'tiles', 'path'] as const;
export const PATTERNS = ['rangoli', 'skyline', 'wave'] as const;
export const FRAMES = ['instant', 'arch', 'film'] as const;
export const STICKER_NAMES = Object.keys(STICKERS) as [StickerName, ...StickerName[]];

export interface StickerProps { name: StickerName; place: (typeof PLACES)[number]; size: (typeof SIZES)[number] }
export interface SceneProps { time: (typeof TIMES)[number]; ground: (typeof GROUNDS)[number]; stickers: Part<StickerProps>[] }
export interface HighlightProps { pointId: string; look: (typeof HIGHLIGHTS)[number] }
export interface VoicePointsProps { pointIds: string[]; look: (typeof LISTS)[number] }
export interface PhotoFrameProps { photoId: string; frame: (typeof FRAMES)[number] }
export interface PostcardProps { layout: (typeof LAYOUTS)[number]; colours: (typeof COLOURS)[number]; parts: Part[] }
/** What OpenUI's parser makes of one line. */
export interface Part<P = Record<string, unknown>> { typeName: string; props: P }

const point = z.string().describe('ID of a point');

/** define and create come from react-lang in the browser and from lang-core in Node; views draw the parts. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function build<L>(define: (part: any) => any, create: (library: any) => L, views: Record<string, unknown> = {}): L {
  const part = (name: string, description: string, props: z.ZodRawShape) =>
    define({ name, description, props: z.object(props), component: views[name] ?? null });
  const Sticker = part('Sticker', 'One pixel drawing of something the person really mentioned', {
    name: z.enum(STICKER_NAMES), place: z.enum(PLACES).describe('sky is for sun, moon, stars, cloud, rain, snow, plane, bird, butterfly, kite and firework'),
    size: z.enum(SIZES) });
  const Scene = part('Scene', 'The picture: a place at a time of day, with up to 5 stickers', {
    time: z.enum(TIMES), ground: z.enum(GROUNDS), stickers: z.array(Sticker.ref) });
  const CardTitle = part('CardTitle', 'The title', { words: z.string().describe('2 to 6 words, in the language and script of the points') });
  const Highlight = part('Highlight', 'The single most personal point, shown large with its play button', { pointId: point, look: z.enum(HIGHLIGHTS) });
  const VoicePoints = part('VoicePoints', 'All the other points, each with its play button', { pointIds: z.array(point), look: z.enum(LISTS) });
  const PhotoFrame = part('PhotoFrame', 'One of the family\'s photos. Only when its caption clearly matches the story', { photoId: z.string(), frame: z.enum(FRAMES) });
  const VoicePattern = part('VoicePattern', 'The loud and soft moments of the real recording, drawn as a pattern', { pattern: z.enum(PATTERNS) });
  const Postcard = part('Postcard', 'The whole card. The order of parts is the order on the card', {
    layout: z.enum(LAYOUTS).describe('tall: picture on top; wide: picture beside the words; poster: huge title over a big picture; window: a small round-topped picture; '
      + 'letter: words first, like a written page; split: the highlighted point fills one half; diary: a narrow picture and a numbered page; ribbon: a long low picture between the words'),
    colours: z.enum(COLOURS), parts: z.array(z.union([Scene.ref, CardTitle.ref, Highlight.ref, VoicePoints.ref, PhotoFrame.ref, VoicePattern.ref])) });
  return create({ root: 'Postcard', components: [Postcard, Scene, Sticker, CardTitle, Highlight, VoicePoints, PhotoFrame, VoicePattern] });
}
