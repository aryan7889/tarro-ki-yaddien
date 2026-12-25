/** Where the notes hang. Plain code: every note is in exactly one column, so none can ever cover another's words. */
import { roomFor } from '../scrapbook/pages.ts';

export type Kind = 'missed' | 'detail' | 'gap' | 'different' | 'open';
/** What the height of a note depends on. */
export interface Sized { kind: Kind; text: string; points: { text: string }[]; between: { before: { text: string }; after: { text: string } } | null }

export const columnsFor = (width: number, notes: number) => Math.min(width < 600 ? 1 : width < 900 ? 2 : width < 1240 ? 3 : 4, Math.max(2, notes));

/** About how tall a note will be, in pixels. It only has to be good enough to keep the columns even. */
export function heightOf(n: Sized) {
  const lines = (text: string) => Math.ceil(roomFor(text) / 27) * 24;
  if (n.kind === 'different') return 150 + n.points.reduce((sum, p) => sum + lines(p.text) + 48, 0);
  if (n.kind === 'gap' && n.between) return 190 + lines(n.text) + lines(n.between.before.text) + lines(n.between.after.text);
  return 165 + lines(n.text);
}

/** How to read this note. A translation can make two versions the same ("at noon", "in the afternoon"). Then the note would show no
 *  difference at all, so it keeps the original words. */
export function readerOf(note: Pick<Sized, 'kind' | 'points'>, say: (text: string) => string) {
  const count = (list: string[]) => new Set(list).size, said = note.points.map((p) => p.text);
  return note.kind === 'different' && count(said.map(say)) < count(said) ? (text: string) => text : say;
}

/** The columns the title paper hangs over, in the middle when there are enough. */
export const titleColumns = (columns: number): [first: number, count: number] => (columns === 4 ? [1, 2] : columns === 3 ? [0, 2] : [0, columns]);

/** Each note goes to the column that is shortest so far. The title already takes room in its own columns. spare: about how much
 *  cork stays empty under a column. */
export function hang<T extends Sized>(notes: T[], columns: number, titleHeight = 230): { notes: T[]; spare: number }[] {
  const [first, count] = titleColumns(columns), found: T[][] = Array.from({ length: columns }, () => []);
  const full = found.map((_, i) => (i >= first && i < first + count ? titleHeight : 0));
  for (const note of notes) {
    const to = full.indexOf(Math.min(...full));
    found[to]!.push(note);
    full[to]! += heightOf(note) + 40;
  }
  return found.map((notes, i) => ({ notes, spare: Math.max(...full) - full[i]! }));
}

/** Pairs of notes about the same words, such as a missed line and the question it leaves open. */
export function linked(notes: { key: string; points: { id: string }[] }[]): [string, string][] {
  return notes.flatMap((a, i) => notes.slice(i + 1).filter((b) => b.points.some((p) => a.points.some((q) => q.id === p.id))).map((b): [string, string] => [a.key, b.key]));
}

/** Important notes first, then the kinds take turns, so the board does not hang in blocks of one colour. */
export function mixed<T extends { kind: Kind; important: boolean }>(notes: T[]): T[] {
  const first = notes.filter((n) => n.important), rest = notes.filter((n) => !n.important);
  const kinds = (['different', 'missed', 'gap', 'detail', 'open'] as const).map((kind) => rest.filter((n) => n.kind === kind));
  while (kinds.some((k) => k.length)) for (const k of kinds) { const next = k.shift(); if (next) first.push(next); }
  return first;
}

/** The same note always hangs the same way. from and to are whole numbers. */
export function chance(key: string, salt: number, from: number, to: number) {
  let n = 2166136261 ^ (salt * 2654435761);
  for (const c of key) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  return from + ((n ^ (n >>> 13)) >>> 0) % (to - from + 1);
}
