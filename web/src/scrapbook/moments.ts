/** Which moments go on which page of the shared postcard. Plain code: no moment and no voice is lost, shortened or repeated. */
import { roomFor } from './pages.ts';

export interface Voice { id: string; member_id: string; text: string; clip_url: string }
export interface Moment { id: string; points: Voice[]; different: boolean; not_told: string[] }
/** One paper. A moment that many people told can need more than one; then part counts them. */
export interface Slip extends Moment { part: number; parts: number }
export interface MomentsPage { left: Slip[]; right: Slip[] }

/** The room of one half on a wide page, or of a whole sheet on a phone: letters in a line, and height in pixels. */
export interface Room { letters: number; height: number }
/** book: the height of the open book, or 0 before it is known. Then the lowest it can be. */
export const roomOf = (wide: boolean, book: number): Room => (wide ? { letters: 46, height: Math.max(book, 440) - 95 } : { letters: 27, height: Math.max(book, 450) - 70 });

const voiceHeight = (v: Voice, room: Room) => Math.max(48, 20 + Math.ceil(roomFor(v.text) / room.letters) * 21) + 8;
/** Label, padding, the space to the next paper, and the line about who did not tell it. */
export const slipHeight = (m: Moment, room: Room) => 62 + m.points.reduce((sum, v) => sum + voiceHeight(v, room), 0) + (m.not_told.length ? 24 * Math.ceil((14 + m.not_told.length * 9) / room.letters) : 0);

/** Splits a moment with more voices than one half can hold. Only its last paper says who did not tell it. */
function slips(moment: Moment, room: Room): Slip[] {
  const parts: Voice[][] = [[]];
  for (const v of moment.points) {
    const last = parts.at(-1)!;
    if (last.length && slipHeight({ ...moment, points: [...last, v] }, room) > room.height) parts.push([v]);
    else last.push(v);
  }
  return parts.map((points, i) => ({ ...moment, points, part: i + 1, parts: parts.length, not_told: i === parts.length - 1 ? moment.not_told : [] }));
}

export function momentsPages(moments: Moment[], wide: boolean, room: Room): MomentsPage[] {
  const halves: Slip[][] = [];
  let left = 0;
  for (const slip of moments.flatMap((m) => slips(m, room))) {
    const height = slipHeight(slip, room);
    if (!halves.length || height > left) { halves.push([]); left = room.height; }
    halves.at(-1)!.push(slip);
    left -= height;
  }
  if (!wide) return halves.map((half) => ({ left: half, right: [] }));
  return Array.from({ length: Math.ceil(halves.length / 2) }, (_, i) => ({ left: halves[i * 2]!, right: halves[i * 2 + 1] ?? [] }));
}
/** How full a half is, from 0 to 1 or a little more. A photo fits where it is low. */
export const fullness = (half: Slip[], room: Room) => half.reduce((sum, s) => sum + slipHeight(s, room), 0) / room.height;
