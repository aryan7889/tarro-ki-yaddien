import { LOOKS } from '../components/Portrait';
import type { AssistantState } from '../state/types';
import { token } from '../styles/token';

export interface ScenePerson { id: string; portrait: number; connected: boolean }
export interface SceneState {
  speakerId: string | null;
  /** The recording lamp: off, on air, or waiting. */
  lamp: 'off' | 'on' | 'paused';
  muted: boolean;
  host: AssistantState;
  /** Recent loudness, newest last. It lights the towers outside. */
  levels: number[];
  level: number;
}

type Rgb = [number, number, number];
const hex = (c: string): Rgb => { const n = parseInt(c.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const css = ([r, g, b]: Rgb) => `rgb(${r | 0},${g | 0},${b | 0})`;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
/** A repeatable 0 to 1 number for a place in the picture. */
const chance = (a: number, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

const PERSON_W = 28;
const HEAD = {
  short: [
    '....hhhhhhhh....', '..hhhhhhhhhhhh..', '.hhhhhhhhhhhhhh.', '.hhhhhhhhhhhhhh.', '.hhhsshhhsshhhh.', '.hhsssssssssshh.', '.hssssssssssssh.',
    '.hsbbbssssbbbsh.', 'ssssssssssssssss', 'sssweesssweessss', 'sssweesssweessss', '.ssssssssssssss.', '.sssssssdssssss.', '..sssssddsssss..', '..ssmssssssmss..', '..sssmmmmmmsss..', '...ssssssssss...', '....ssssssss....',
  ],
  long: [
    '....hhhhhhhh....', '..hhhhhhhhhhhh..', '.hhhhhhhhhhhhhh.', 'hhhhhhhhhhhhhhhh', 'hhhhhsshhhhhhhhh', 'hhhssssssshhhhhh', 'hhssssssssssshhh',
    'hhsbbbssssbbbshh', 'hhsssssssssssshh', 'hhsweesssweesshh', 'hhsweesssweesshh', 'hhsssssssssssshh', 'hhsssssdsssssshh', 'hhhssssddsssshhh', 'hhhsmssssssmshhh', 'hhhssmmmmmmsshhh', 'hhhhsssssssshhhh', 'hhhhhsssssshhhhh',
  ],
};

export interface Stage { w: number; h: number; shown: ScenePerson[]; xs: number[]; tableY: number }

/** Seats as many people as fit, always including whoever is speaking. */
export function stage(w: number, h: number, people: ScenePerson[], speakerId: string | null): Stage {
  const room = Math.max(1, Math.floor((w - 4) / PERSON_W));
  let shown = people.slice(0, room);
  const speaker = people.find((p) => p.id === speakerId);
  if (speaker && !shown.includes(speaker)) shown = [...shown.slice(0, -1), speaker];
  const gap = Math.min(44, (w - 4) / shown.length);
  return { w, h, shown, xs: shown.map((_, i) => Math.round(w / 2 + (i - (shown.length - 1) / 2) * gap)), tableY: Math.round(h * 0.79) };
}

export function createPainter() {
  const c = (name: `--${string}`) => hex(token(name));
  const pal = {
    top: c('--night-top'), low: c('--night-low'), tower: c('--tower'), far: c('--tower-far'), frame: c('--frame'), frameDark: c('--frame-dark'),
    wood: c('--wood'), woodDark: c('--wood-dark'), orb: c('--orb'), orbDeep: c('--orb-deep'), amber: c('--amber'), ember: c('--ember'), ivory: c('--ivory'), ground: c('--night'), navy: c('--navy'),
  };
  const looks = LOOKS.map((l) => ({ ...l, skin: hex(l.skin), hair: hex(l.hair), top: l.top.startsWith('var') ? c(l.top.slice(4, -1) as `--${string}`) : hex(l.top) }));

  return function paint(g: CanvasRenderingContext2D, s: Stage, st: SceneState, t: number) {
    const { w, h, tableY } = s;
    const box = (x: number, y: number, bw: number, bh: number, color: Rgb, a = 1) => {
      g.globalAlpha = a; g.fillStyle = css(color); g.fillRect(Math.round(x), Math.round(y), Math.round(bw), Math.round(bh)); g.globalAlpha = 1;
    };
    /** A soft light made of a few flat steps. */
    const glow = (x: number, y: number, r: number, color: Rgb, a: number) => {
      for (let i = 4; i > 0; i--) { g.globalAlpha = a / 4; g.fillStyle = css(color); const R = (r * i) / 4; for (let dy = -R; dy <= R; dy += 2) { const half = Math.sqrt(R * R - dy * dy) & ~1; g.fillRect(Math.round(x - half), Math.round(y + dy), half * 2, 2); } }
      g.globalAlpha = 1;
    };

    // wall
    box(0, 0, w, h, mix(pal.navy, pal.ground, 0.45));
    box(0, tableY - 6, w, h, pal.ground, 0.5);

    // window
    const wx = 8, wy = 7, ww = w - 16, wh = Math.round(h * 0.6);
    for (let y = 0; y < wh; y += 4) box(wx, wy + y, ww, 4, mix(pal.top, pal.low, y / wh));
    for (let i = 0; i < ww / 5; i++) box(wx + 2 + chance(i, 1) * (ww - 4), wy + 2 + chance(i, 2) * wh * 0.5, 1, 1, pal.ivory, 0.25 + 0.4 * chance(i, Math.floor(t * 0.5 + i)));
    g.save(); g.beginPath(); g.rect(wx, wy, ww, wh); g.clip();
    for (let x = wx - 3, i = 0; x < wx + ww; i++) { const bw = 9 + Math.floor(chance(i, 9) * 8), bh = wh * (0.3 + 0.38 * chance(i, 8)); box(x, wy + wh - bh, bw, bh, pal.far); x += bw - 1; }
    // Each near tower is one moment of sound; the newest is on the right.
    const TOWER = 13, count = Math.ceil(ww / TOWER);
    for (let i = 0; i < count; i++) {
      const x = wx + ww - (i + 1) * TOWER, bh = Math.round(wh * (0.36 + 0.42 * chance(i, 3)));
      const y = wy + wh - bh, floors = Math.floor((bh - 3) / 4), lit = Math.round((st.levels.at(-1 - i) ?? 0) * floors);
      box(x + 1, y, TOWER - 2, bh, pal.tower); box(x + 1, y, 1, bh, mix(pal.tower, pal.frame, 0.4));
      for (let f = 0; f < floors; f++) for (let k = 0; k < 3; k++) {
        const on = f < lit, dim = chance(i * 7 + k, f) > 0.72;
        if (on || dim) box(x + 3 + k * 3, y + bh - 5 - f * 4, 2, 2, on ? mix(pal.ember, pal.amber, f / floors) : pal.amber, on ? 0.95 : 0.26);
      }
    }
    g.restore();
    // frame
    const mid = Math.round(wx + ww / 2), cross = Math.round(wy + wh * 0.4);
    for (const [x, y, a, b] of [[wx - 3, wy - 3, ww + 6, 3], [wx - 3, wy, 3, wh], [wx + ww, wy, 3, wh], [mid - 1, wy, 3, wh], [wx, cross, ww, 2]] as const) { box(x, y, a, b, pal.frame); box(x, y + b - 1, a, 1, pal.frameDark); }
    box(wx - 6, wy + wh, ww + 12, 4, pal.frame); box(wx - 6, wy + wh + 3, ww + 12, 2, pal.frameDark);

    s.shown.forEach((p, i) => person(p, s.xs[i]!, i));

    // table
    box(0, tableY, w, 5, pal.wood); box(0, tableY, w, 1, mix(pal.wood, pal.amber, 0.35)); box(0, tableY + 5, w, h - tableY, pal.woodDark);
    for (let y = tableY + 5, k = 0; y < h; y += 7, k++) box(0, y, w, 1, pal.ground, 0.35 - k * 0.02);
    s.xs.forEach((x, i) => { if (!s.shown[i]!.connected) return; box(x - 6, tableY + 1, 12, 2, pal.ivory, 0.75); box(x - 6, tableY + 3, 12, 1, pal.ground, 0.4); });
    recorder(Math.round(w / 2), tableY + 9);

    function person(p: ScenePerson, x: number, seat: number) {
      const look = looks[p.portrait % looks.length]!, speaking = p.id === st.speakerId;
      const nod = speaking ? Math.round(st.level * 1.4) : Math.floor(t * 0.7 + seat * 1.7) % 5 === 0 ? 1 : 0;
      const away = !p.connected, dim = away ? 0.78 : speaking || !st.speakerId ? 0 : 0.26;
      const ink = (color: Rgb) => mix(color, away ? pal.frameDark : pal.navy, dim);
      const y = tableY - 35 + (away ? 0 : nod);
      if (speaking) glow(x, y + 12, 23, pal.amber, 0.18);
      // shoulders
      const top = ink(look.top), shade = mix(top, pal.navy, 0.35);
      box(x - 9, y + 20, 18, 3, top); box(x - 12, y + 22, 24, 4, top); box(x - 13, y + 25, 26, 14, top); box(x + 9, y + 24, 4, 15, shade); box(x - 9, y + 28, 1, 11, shade);
      box(x - 3, y + 17, 6, 5, mix(ink(look.skin), pal.navy, 0.3));
      if (look.long) { box(x - 9, y + 14, 4, 11, ink(look.hair)); box(x + 5, y + 14, 4, 11, ink(look.hair)); }
      const blink = !away && chance(seat, Math.floor(t * 5)) > 0.965, open = speaking && st.level > 0.22;
      HEAD[look.long ? 'long' : 'short'].forEach((row, r) => [...row].forEach((ch, k) => {
        if (ch === '.') return;
        const lit = k > 10 ? 0.24 : k < 3 ? -0.08 : 0;
        let color = ch === 'h' ? look.hair : look.skin;
        if (ch === 'h' && r < 3 && k > 3 && k < 9) color = mix(color, look.skin, 0.16);
        if (ch === 'b') color = mix(look.hair, look.skin, 0.42);
        if (ch === 'w') color = away || blink ? mix(look.skin, look.hair, 0.3) : pal.ivory;
        if (ch === 'd') color = mix(look.skin, look.hair, 0.28);
        if (ch === 'e') color = away ? mix(look.skin, look.hair, 0.4) : blink ? mix(look.skin, look.hair, 0.5) : pal.ground;
        if (ch === 'm') color = open ? pal.ground : mix(look.skin, look.hair, 0.55);
        color = ink(lit > 0 ? mix(color, pal.navy, lit) : mix(color, pal.ivory, -lit));
        box(x - 8 + k, y + r, 1, 1, color);
        if (ch === 'm' && open && st.level > 0.5) box(x - 8 + k, y + r + 1, 1, 1, ink(mix(pal.ember, pal.ground, 0.4)));
      }));
      if (speaking) [0, 1, 2].forEach((k) => { const bar = 2 + Math.round(st.level * 5 * (0.5 + 0.5 * Math.abs(Math.sin(t * 9 + k * 1.9)))); box(x + 11 + k * 3, y + 6 - bar / 2, 2, bar, pal.amber); });
    }

    /** The recorder on the table: its lamp is the recording, its orb is the host. */
    function recorder(x: number, y: number) {
      const busy = st.host === 'processing' ? 0.5 + 0.5 * Math.sin(t * 5) : st.host === 'speaking' ? 0.4 + st.level * 0.6 : st.host === 'listening' ? 0.45 + 0.1 * Math.sin(t * 2) : 0.12;
      box(x - 14, y + 5, 28, 9, pal.frameDark); box(x - 14, y + 5, 28, 1, pal.frame); box(x - 14, y + 13, 28, 1, pal.ground);
      glow(x, y - 1, 15, pal.orb, 0.12 + busy * 0.28);
      for (let dy = -6; dy <= 6; dy++) { const half = Math.floor(Math.sqrt(41 - dy * dy)); for (let k = -half; k <= half; k++) box(x + k, y - 1 + dy, 1, 1, mix(mix(pal.orbDeep, pal.ground, 0.45 * (1 - busy)), pal.orb, Math.max(0, Math.min(1, (-(k + dy) / 9 + 0.35) * (0.45 + busy))))); }
      box(x - 3, y - 5, 2, 1, pal.ivory, 0.8);
      const lampOn = st.lamp === 'on' && !st.muted, color = st.lamp === 'off' || st.muted ? pal.frame : st.lamp === 'paused' ? pal.amber : pal.ember;
      if (lampOn) glow(x + 10, y + 9, 8, pal.ember, 0.35 + 0.15 * Math.sin(t * 3));
      box(x + 9, y + 8, 3, 3, color);
      const bars = 5; for (let k = 0; k < bars; k++) { const v = lampOn ? Math.max(1, Math.round((st.levels.at(-1 - k) ?? 0) * 5)) : 1; box(x - 12 + k * 3, y + 11 - v, 2, v, lampOn ? pal.orb : pal.frame); }
    }
  };
}
