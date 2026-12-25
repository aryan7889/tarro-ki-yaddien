import type { StickerProps } from './schema.ts';

export const SCALE = { small: 1, medium: 2, large: 3 };
const ORDER = { left: 0, center: 1, sky: 1, right: 2 };

/** Where the things on the ground stand: in the order the AI chose, with even gaps, so none hides another. */
export function standing(stickers: StickerProps[], width: number, biggest: number) {
  const row = [...stickers].sort((a, b) => ORDER[a.place] - ORDER[b.place]).map((s) => ({ name: s.name, scale: Math.min(SCALE[s.size], biggest) }));
  const taken = () => row.reduce((sum, s) => sum + s.scale * 12, 0);
  while (taken() > width) { const large = row.reduce((a, b) => (b.scale > a.scale ? b : a)); if (large.scale === 1) break; large.scale--; }
  // One thing alone may stand to a side.
  if (row.length === 1) return row.map((s) => ({ ...s, x: Math.round(width * [0.25, 0.5, 0.75][ORDER[stickers[0]!.place]]! - s.scale * 6) }));
  const gap = (width - taken()) / (row.length + 1);
  let x = 0;
  return row.map((s) => { const at = x + gap; x = at + s.scale * 12; return { ...s, x: Math.round(at) }; });
}
