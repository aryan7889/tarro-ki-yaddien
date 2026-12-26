import type { ReactNode } from 'react';
import { ground, px, type Box } from './grounds.ts';
import type { SceneProps, StickerProps } from './schema.ts';
import { SCALE, standing } from './places.ts';
import { PIXELS, STICKERS, type StickerName } from './stickers.ts';

/** The pixel canvas of a layout: width, height, and the part at the bottom that is always in view. */
const CANVAS = { normal: [120, 68, 68], column: [80, 190, 84], slim: [56, 190, 60], ribbon: [156, 42, 42], arch: [72, 76, 62] } as const;
export type Canvas = keyof typeof CANVAS;
const WEATHER = new Set<StickerName>(['rain', 'snow', 'stars']);
const FLYING = new Set<StickerName>(['sun', 'moon', 'cloud', 'plane', 'bird', 'butterfly', 'kite', 'firework']);

const boxes = (list: Box[]) => list.map(([x, y, w, h, fill, opacity], i) => <rect key={i} x={x} y={y} width={w} height={h} fill={fill} opacity={opacity} />);
/** Neighbouring pixels of one colour become one box, so a scene stays light to draw. */
function Pixels({ name, x, y, scale }: { name: StickerName; x: number; y: number; scale: number }) {
  const list: Box[] = [];
  STICKERS[name].split('|').forEach((row, r) => {
    for (const run of row.matchAll(/([a-zA-Z])\1*/g)) list.push([x + run.index * scale, y + r * scale, run[0].length * scale, scale, px(PIXELS[run[1]!]!)]);
  });
  return <g>{boxes(list)}</g>;
}

/** One drawing on its own, cut out like a paper sticker. */
export const PixelSticker = ({ name }: { name: StickerName }) => (
  <svg className="px-sticker" viewBox="0 0 12 12" shapeRendering="crispEdges" role="img" aria-label={`A drawing: ${name}`}><Pixels name={name} x={0} y={0} scale={1} /></svg>
);

/** Empty rows under a drawing, so it stands on the ground and does not float. */
const below = (name: StickerName) => { const rows = STICKERS[name].split('|').reverse(); return rows.findIndex((r) => /[a-z]/i.test(r)); };

function place(stickers: StickerProps[], W: number, y: number, top: number) {
  const drawn: { size: number; node: ReactNode }[] = [];
  let flying = 0;
  for (const [i, s] of stickers.entries()) {
    if (WEATHER.has(s.name)) {
      const size = s.name === 'stars' ? 24 : 18;
      const tiles = [];
      for (let tx = 0; tx < W; tx += size) for (let ty = 0; ty < y - (s.name === 'stars' ? 26 : 8); ty += size) tiles.push(<Pixels key={`${tx}-${ty}`} name={s.name} x={tx + (ty / size % 2) * 6} y={ty} scale={1} />);
      drawn.push({ size: 9, node: <g key={i} opacity={0.75}>{tiles}</g> });
    } else if (FLYING.has(s.name)) {
      const scale = Math.min(SCALE[s.size], 2), at = [0.78, 0.2, 0.5, 0.35, 0.65][flying % 5]!;
      drawn.push({ size: 8, node: <Pixels key={i} name={s.name} x={Math.round(W * at - 6 * scale)} y={top + 3 + (flying % 2) * 5} scale={scale} /> });
      flying++;
    }
  }
  standing(stickers.filter((s) => !WEATHER.has(s.name) && !FLYING.has(s.name)), W, y > 50 ? 3 : 2).forEach(({ name, x, scale }, i) => {
    drawn.push({ size: scale, node: <Pixels key={`s${i}`} name={name} x={x} y={y + 4 - (12 - below(name)) * scale + (3 - scale)} scale={scale} /> });
  });
  // Weather and sky first, then large things, then the small ones in front.
  return drawn.sort((a, b) => b.size - a.size).map((d) => d.node);
}

export function SceneView({ time, ground: kind, stickers, canvas }: { time: SceneProps['time']; ground: SceneProps['ground']; stickers: StickerProps[]; canvas: Canvas }) {
  const [W, H, view] = CANVAS[canvas], y = H - (canvas === 'ribbon' ? 8 : 14), bands = Math.round(H / 10);
  return (
    <div className="pc-scene" data-time={time} data-canvas={canvas}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax meet" shapeRendering="crispEdges" aria-hidden="true">
        {Array.from({ length: bands }, (_, i) => (
          <rect key={i} x={0} y={Math.floor(i * y / bands)} width={W} height={Math.ceil(y / bands) + 1} fill={`color-mix(in srgb, var(--sky-low) ${Math.round(i / (bands - 1) * 100)}%, var(--sky-high))`} />
        ))}
        {boxes(ground(kind, W, H, y))}
        {place(stickers, W, y, H - view)}
      </svg>
    </div>
  );
}
