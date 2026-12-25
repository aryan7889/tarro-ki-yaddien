/** Which points go on which page of a postcard. Plain code: no point is lost, shortened or repeated. */
import type { StickerName } from '../postcard-library/stickers.ts';

export type Section = 'shared' | 'memories' | 'thoughts' | 'remember';
export interface BookPoint { ref: string; text: string; clip_url: string }
/** Comes from the server once the story is sorted. A drawing shows something that this point names. */
export type Sorted = Record<string, { page: Section; drawings: StickerName[] }>;
export interface NotesPage { title: string; left: BookPoint[]; right: BookPoint[] }

const TITLES: [Section, string][] = [['shared', 'What I shared'], ['memories', 'Important memories'], ['thoughts', 'My thoughts'], ['remember', 'Worth remembering']];
/** How many notes fit on each half at an easy reading size. A long note takes the room of two. */
const ROOM = { wide: { left: 2, right: 4, longLeft: 60, longRight: 95 }, narrow: { left: 2, right: 2, longLeft: 62, longRight: 62 } };
type Room = (typeof ROOM)['wide'];

/** The letters of Odia, Tamil, Telugu, Kannada and Malayalam are wider, so the same number of them needs more room. */
const WIDE_LETTERS = /[\u0b00-\u0d7f]/g;
export const roomFor = (text: string) => text.length + (text.match(WIDE_LETTERS)?.length ?? 0) / 2;
/** On a phone a note this long gets the whole half, without a photo beside it. */
export const VERY_LONG = 90;

/** The two halves of one page, as even as possible. null when the notes do not fit. */
function halves(points: BookPoint[], room: Room) {
  const size = (part: BookPoint[], long: number) => part.reduce((sum, p) => sum + (roomFor(p.text) > long ? 2 : 1), 0);
  const middle = Math.floor(points.length / 2);
  for (const cut of points.map((_, i) => i).sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))) {
    const left = points.slice(0, cut), right = points.slice(cut);
    if (size(left, room.longLeft) <= room.left && size(right, room.longRight) <= room.right) return { left, right };
  }
  return null;
}
/** Splits evenly, so no page is left with one lonely note after a full one. */
function split(points: BookPoint[], room: Room) {
  for (let count = 1; ; count++) {
    const parts = Array.from({ length: count }, (_, i) => halves(points.slice(Math.round(i * points.length / count), Math.round((i + 1) * points.length / count)), room));
    if (parts.every((p) => p !== null)) return parts;
  }
}

export function notesPages(points: BookPoint[], sorted: Sorted | null, wide: boolean): NotesPage[] {
  const known = (p: BookPoint) => TITLES.some(([s]) => s === sorted?.[p.ref]?.page);
  const groups: [string, BookPoint[]][] = [...TITLES.map(([section, title]): [string, BookPoint[]] => [title, points.filter((p) => sorted?.[p.ref]?.page === section)]),
    ['My story', points.filter((p) => !known(p))]];
  return titledPages(groups, wide);
}
/** Every group starts on a page of its own. Empty ones are left out. */
export const titledPages = (groups: [string, BookPoint[]][], wide: boolean): NotesPage[] =>
  groups.filter(([, mine]) => mine.length).flatMap(([title, mine]) => split(mine, ROOM[wide ? 'wide' : 'narrow']).map((page) => ({ title, ...page })));

/** The same story and design always get the same papers and angles. A new design gets new ones. */
export const seedOf = (id: string) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
