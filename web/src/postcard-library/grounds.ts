import type { SceneProps } from './schema.ts';

export type Box = [x: number, y: number, w: number, h: number, colour: string, opacity?: number];
export const px = (name: string) => `var(--px-${name})`;
/** One or more boxes at every step from left to right. */
const every = (step: number, to: number, box: (x: number, i: number) => Box | Box[]): Box[] =>
  Array.from({ length: Math.ceil(to / step) }, (_, i) => box(i * step, i)).flatMap((b) => (Array.isArray(b[0]) ? b as Box[] : [b as Box]));
/** The same "random" numbers every time, so a saved card never changes. */
const scatter = (n: number) => ((n * 7919) % 104729) / 104729;

const LAND = 'var(--c-land)', DEEP = 'var(--c-land-deep)';

/** What stands or lies at the bottom. y is the horizon. */
export function ground(kind: SceneProps['ground'], W: number, H: number, y: number): Box[] {
  const deep = H - y, base: Box[] = [[0, y, W, deep, LAND], [0, H - Math.ceil(deep / 2), W, Math.ceil(deep / 2), DEEP]];
  switch (kind) {
    case 'field': return [...base, ...every(7, W, (x, i) => [x + (i % 3), y - 1 - (i % 2), 1, 1 + (i % 2), LAND])];
    case 'railway': return [...base, ...every(6, W, (x) => [x, y + 3, 3, deep > 9 ? 4 : 3, px('wood-deep')]), [0, y + 2, W, 1, px('grey')], [0, y + (deep > 9 ? 7 : 5), W, 1, px('grey')]];
    case 'water': return [[0, y, W, deep, px('blue')], [0, y, W, 1, px('blue-light')], ...every(13, W, (x, i) => [x + (i % 4) * 2, y + 3 + (i % 3) * 3, 6, 1, px('blue-light'), 0.7])];
    case 'street': return [...every(15, W, (x, i) => {
      const h = 14 + Math.floor(scatter(i + 3) * 14);
      return [[x, y - h, 13, h, DEEP, 0.85], ...[0, 1, 2, 3].map((n): Box => [x + 3 + (n % 2) * 5, y - h + 4 + Math.floor(n / 2) * 6, 2, 3, px('yellow'), scatter(i * 5 + n) > 0.4 ? 0.9 : 0.15])];
    }), ...base, ...every(14, W, (x) => [x + 3, y + Math.floor(deep / 2) + 1, 7, 1, px('white'), 0.5])];
    case 'hills': return [...every(4, W, (x) => { const h = Math.max(2, Math.round(10 + 7 * Math.sin(x / 15) + 4 * Math.sin(x / 6))); return [x, y - h, 4, h, DEEP, 0.7]; }), ...base];
    case 'room': return [[0, 0, W, y, LAND, 0.55], ...every(10, W, (x) => [x, 0, 1, y, DEEP, 0.35]), [0, y - 2, W, 2, px('wood-deep')], [0, y, W, deep, px('wood')], ...every(18, W, (x, i) => [x + (i % 2) * 5, y + 3 + (i % 2) * 4, 12, 1, px('wood-deep'), 0.6])];
    case 'courtyard': return [[0, y - 12, W, 12, LAND], [0, y - 13, W, 2, DEEP], ...every(16, W, (x) => [[x + 5, y - 9, 6, 9, DEEP], [x + 6, y - 10, 4, 1, DEEP]]), ...base, ...every(8, W, (x, i) => [x, y + (i % 2) * 5, 4, 4, LAND, 0.6])];
    case 'snow': return [...every(5, W, (x) => { const h = Math.round(4 + 3 * Math.sin(x / 9)); return [x, y - h, 5, h, px('white'), 0.8]; }), [0, y, W, deep, px('white')], ...every(17, W, (x, i) => [x + 4, y + 4 + (i % 2) * 3, 6, 1, px('blue-light')])];
    case 'rooftop': return [...every(19, W, (x, i) => { const h = 6 + Math.floor(scatter(i + 11) * 12); return [x, y - h, 16, h, DEEP, 0.55]; }), [0, y - 5, W, 2, LAND], ...every(6, W, (x) => [x + 1, y - 3, 2, 3, LAND]), ...base];
  }
}
