import type { Look, Pattern } from './cast.ts';
import {
  both, box, clamp, cone, cross, cut, dome, ellipsoid, grow, hash, join, lerp, loft, noise, smax, smin, smooth, surface, tube,
  type Mesh, type Sdf, type V3, type V4,
} from './sdf.ts';

/** Bones: 0 body, 1 chest, 2 head, 3 lids, 4 jaw, then per side: upper, fore, hand, index 1-2, fingers 1-2. */
export const BONES = 19;
const ARM = 5, PER_SIDE = 7;
/** Hands are drawn large, as in the clip. */
const HAND = 1.24;
export interface Built { id: string; k: number; joints: V3[]; pos: number[]; nor: number[]; col: number[]; mat: number[]; bone: number[]; weight: number[]; idx: number[] }

/** Larger is coarser. Heads are about 100 px tall on screen. */
const DETAIL = 1.25;
type Rgb = V3;
type Weights = [bone: number, w: number][];
interface Paint { color: Rgb | ((p: V3, n: V3) => Rgb); pattern?: Pattern; rough?: number; skin?: number; weights?: (p: V3) => Weights }

const PATTERNS: Record<Pattern, number> = { plaid: 1, stripes: 2, denim: 3, rib: 4, check: 5, split: 6 };
export const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb;
const mix = (a: Rgb, b: Rgb, t: number) => a.map((v, i) => lerp(v, b[i]!, t)) as Rgb;
const shade = (a: Rgb, k: number) => a.map((v) => clamp(v * k)) as Rgb;

class Builder {
  out: Built;
  solids: Sdf[] = [];
  constructor(id: string, k: number, joints: V3[]) { this.out = { id, k, joints, pos: [], nor: [], col: [], mat: [], bone: [], weight: [], idx: [] }; }
  mesh(m: Mesh, paint: Paint) {
    const o = this.out, base = o.pos.length / 3;
    m.pos.forEach((p, i) => {
      const n = m.nor[i]!;
      const c = typeof paint.color === 'function' ? paint.color(p, n) : paint.color;
      const w = (paint.weights?.(p) ?? [[2, 1]] as Weights).filter((e) => e[1] > 0.004).sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = w.reduce((s, e) => s + e[1], 0);
      let left = 255;
      const packed = w.map((e, j) => { const v = j === w.length - 1 ? left : Math.min(left, Math.round((e[1] / sum) * 255)); left -= v; return v; });
      o.pos.push(...p); o.nor.push(...n);
      o.col.push(...c.map((v) => Math.round(clamp(v) * 255)), 255);
      o.mat.push(paint.pattern ? PATTERNS[paint.pattern] : 0, Math.round((paint.rough ?? 0.7) * 255), Math.round((paint.skin ?? 0) * 255), 0);
      for (let j = 0; j < 4; j++) { o.bone.push(w[j]?.[0] ?? 0); o.weight.push(packed[j] ?? 0); }
    });
    for (let i = 0; i < m.idx.length; i += 3) {
      const [a, b, c] = [m.idx[i]!, m.idx[i + 1]!, m.idx[i + 2]!];
      const A = m.pos[a]!, B = m.pos[b]!, C = m.pos[c]!, N = m.nor[a]!;
      const f = cross([B[0] - A[0], B[1] - A[1], B[2] - A[2]], [C[0] - A[0], C[1] - A[1], C[2] - A[2]]);
      if (f[0] * N[0] + f[1] * N[1] + f[2] * N[2] < 0) o.idx.push(base + a, base + c, base + b); else o.idx.push(base + a, base + b, base + c);
    }
  }
  solid(f: Sdf, lo: V3, hi: V3, h: number, paint: Paint, casts = true) { if (casts) this.solids.push(f); this.mesh(surface(f, lo, hi, h * DETAIL), paint); }
  /** The crowd always faces the viewer: drop backs, and skin hidden under clothes. */
  cull() {
    const o = this.out, n = o.pos.length / 3, hidden = new Uint8Array(n), finger = (b: number) => b >= ARM && (b - ARM) % PER_SIDE > 2;
    for (let i = 0; i < n; i++) {
      const [x, y, z] = [o.pos[i * 3]!, o.pos[i * 3 + 1]!, o.pos[i * 3 + 2]!];
      if (this.solids.some((f) => f(x, y, z) < -0.035)) hidden[i] = 1;
      else if (o.nor[i * 3 + 2]! < -0.55 && !finger(o.bone[i * 4]!)) hidden[i] = 1;
    }
    const map = new Int32Array(n).fill(-1), old = { ...o };
    Object.assign(o, { pos: [], nor: [], col: [], mat: [], bone: [], weight: [], idx: [] });
    for (let t = 0; t < old.idx.length; t += 3) {
      const tri = old.idx.slice(t, t + 3);
      if (tri.every((v) => hidden[v])) continue;
      for (const v of tri) {
        if (map[v]! < 0) {
          map[v] = o.pos.length / 3;
          o.pos.push(...old.pos.slice(v * 3, v * 3 + 3)); o.nor.push(...old.nor.slice(v * 3, v * 3 + 3));
          for (const k of ['col', 'mat', 'bone', 'weight'] as const) o[k].push(...old[k].slice(v * 4, v * 4 + 4));
        }
        o.idx.push(map[v]!);
      }
    }
  }
  /** Darkens creases, so the crowd has soft contact shading without extra lights. */
  finish() {
    this.cull();
    const o = this.out;
    for (let i = 0; i < o.pos.length / 3; i++) {
      const [x, y, z] = [o.pos[i * 3]!, o.pos[i * 3 + 1]!, o.pos[i * 3 + 2]!], [a, b, c] = [o.nor[i * 3]!, o.nor[i * 3 + 1]!, o.nor[i * 3 + 2]!];
      let occ = 0;
      for (const [s, w] of [[0.05, 0.35], [0.12, 0.35], [0.26, 0.3]] as const) {
        let d: number = s;
        for (const f of this.solids) d = Math.min(d, f(x + a * s, y + b * s, z + c * s));
        occ += w * clamp(1 - d / s);
      }
      o.col[i * 4 + 3] = Math.round(255 * (1 - 0.8 * clamp(occ)));
    }
    return o;
  }
}

export function buildPerson(L: Look): Built {
  const T = L.tall ?? 1, armK = L.arm ?? 1, [sw, waist, hip] = L.body;
  const Y = (y: number) => -0.62 + (y + 0.62) * T; // body heights shrink towards the neck for children
  const UP = 0.9 * armK, FORE = 0.8 * armK;
  const seed = hash(L.k * 10, L.id.length, L.id.charCodeAt(0));
  const skin = hex(L.skin);

  // ---- skeleton ---------------------------------------------------------
  const sides = [-1, 1].map((s, i) => {
    const a = (L.bind[i]! * Math.PI) / 180;
    const d: V3 = [s * Math.cos(a), Math.sin(a), 0], x = cross(d, [0, 0, 1]);
    const S: V3 = [s * (sw - 0.13), Y(-0.9), 0];
    const at = (l: number, u = 0, z = 0): V3 => [S[0] + d[0] * l + x[0] * u, S[1] + d[1] * l + x[1] * u, S[2] + z];
    return { s, d, x, S, at, base: ARM + i * PER_SIDE, wrist: UP + FORE, thumb: -s };
  });
  const joints: V3[] = [[0, Y(-2.1), 0], [0, Y(-1.5), 0], [0, -0.56, -0.05], [0, 0.07, 0.27], [0, -0.12, 0]];
  for (const a of sides) joints.push(a.at(0), a.at(UP), a.at(a.wrist), a.at(a.wrist + 0.2 * HAND, a.thumb * 0.08), a.at(a.wrist + 0.31 * HAND, a.thumb * 0.08), a.at(a.wrist + 0.2 * HAND, -a.thumb * 0.03), a.at(a.wrist + 0.31 * HAND, -a.thumb * 0.03));
  const B = new Builder(L.id, L.k, joints);

  const bodyWeights = (p: V3): Weights => {
    const h = smooth(-0.78, -0.56, p[1]), c = smooth(Y(-2.0), Y(-1.35), p[1]);
    return [[2, h], [1, (1 - h) * c], [0, (1 - h) * (1 - c)]];
  };
  const armWeights = (p: V3): Weights => {
    const out = bodyWeights(p);
    for (const a of sides) {
      const q: V3 = [p[0] - a.S[0], p[1] - a.S[1], p[2]];
      const l = q[0] * a.d[0] + q[1] * a.d[1], u = q[0] * a.x[0] + q[1] * a.x[1];
      const down = a.d[1] < 0;
      const m = smooth(-0.13, 0.13, l) * (1 - smooth(l > a.wrist ? 0.36 : down ? 0.2 : 0.3, l > a.wrist ? 0.42 : down ? 0.27 : 0.42, Math.hypot(u, q[2] * 0.6))) * smooth(0, 0.06, Math.abs(p[0]) * a.s === p[0] ? Math.abs(p[0]) : -1);
      if (m <= 0) continue;
      const f = smooth(UP - 0.12, UP + 0.12, l), h = smooth(a.wrist - 0.05, a.wrist + 0.07, l), g = (l - a.wrist) / HAND, t = (u * a.thumb) / HAND;
      const isThumb = t > 0.1 + Math.max(0, g - 0.2) * 0.2 && g < 0.27;
      const k1 = isThumb ? 0 : smooth(0.17, 0.23, g), k2 = isThumb ? 0 : smooth(0.285, 0.335, g), idx = t > 0.052 + 0.16 * Math.max(0, g - 0.21);
      for (const e of out) e[1] *= 1 - m;
      out.push([a.base, m * (1 - f)], [a.base + 1, m * f * (1 - h)], [a.base + 2, m * h * (1 - k1)], [a.base + (idx ? 3 : 5), m * h * k1 * (1 - k2)], [a.base + (idx ? 4 : 6), m * h * k1 * k2]);
    }
    return out;
  };

  // ---- head -------------------------------------------------------------
  const jw = L.jaw ?? 1, nw = L.nose ?? 1;
  const rawHead = join(0.16,
    ellipsoid(0, 0.08, -0.04, 0.42, 0.42, 0.43), ellipsoid(0, -0.2, 0.05, 0.3 * jw, 0.3, 0.32),
    ellipsoid(-0.2, -0.13, 0.2, 0.15, 0.13, 0.16), ellipsoid(0.2, -0.13, 0.2, 0.15, 0.13, 0.16),
    ellipsoid(0, -0.42, 0.18, 0.14 * jw, 0.09, 0.14));
  const nose = join(0.06, ellipsoid(0, -0.045, 0.435, 0.068 * nw, 0.06, 0.085 * nw), cone([0, 0.1, 0.36], [0, -0.03, 0.42], 0.035), ellipsoid(-0.05 * nw, -0.065, 0.39, 0.04, 0.035, 0.05), ellipsoid(0.05 * nw, -0.065, 0.39, 0.04, 0.035, 0.05));
  const sockets = join(0.02, ellipsoid(-0.16, 0.075, 0.47, 0.13, 0.11, 0.12), ellipsoid(0.16, 0.075, 0.47, 0.13, 0.11, 0.12));
  const face: Sdf = (x, y, z) => smin(smax(rawHead(x, y, z), -sockets(x, y, z), 0.09), nose(x, y, z), 0.05);
  const zAt = (x: number, y: number) => { let z = 0.8; for (let i = 0; i < 40; i++) { const d = face(x, y, z); if (d < 0.002) break; z -= d * 0.8; } return z; };
  const [mw, mo] = L.smile;
  const lipTop = (x: number) => -0.205 + 0.05 * (x / mw) ** 2, lipLow = (x: number) => lipTop(x) - 0.02 - mo * Math.max(0, 1 - (x / mw) ** 2) ** 0.6;
  /** Distance to the mouth opening, seen from the front. */
  const mouth2 = (x: number, y: number) => { const q = clamp(x, -mw, mw); return Math.hypot(Math.max(y - lipTop(q), lipLow(q) - y, 0), x - q) || Math.max(y - lipTop(x), lipLow(x) - y) * 0.7; };
  const mouthHole: Sdf = (x, y, z) => (z < 0 ? 0.3 : smax(mouth2(x, y), 0.12 - (z + 0.13 - 0.12) + 0.05, 0.03));
  const ears = join(0.01, ellipsoid(-0.43, -0.02, -0.03, 0.05, 0.1, 0.075), ellipsoid(0.43, -0.02, -0.03, 0.05, 0.1, 0.075));
  const lips: Sdf = (x, y, z) => { const m = mouth2(x, y); return z < 0.1 ? 1 : smax(rawHead(x, y, z) - 0.022, Math.abs(m - 0.018) - 0.026, 0.03); };
  const head: Sdf = (x, y, z) => smax(smin(smin(face(x, y, z), ears(x, y, z), 0.04), lips(x, y, z), 0.03), -mouthHole(x, y, z), 0.025);
  const jawed = (p: V3): Weights => { const j = smooth(-0.2, -0.33, p[1]) * smooth(-0.1, 0.15, p[2]); return [[2, 1 - j], [4, j]]; };
  const dark: Rgb = [0.27, 0.05, 0.06], blush = mix(skin, [0.93, 0.36, 0.28], 0.22);
  const lipColor = L.lips ? hex(L.lips) : mix(skin, [0.68, 0.24, 0.2], 0.12);
  B.solid(head, [-0.52, -0.56, -0.52], [0.52, 0.54, 0.62], 0.0235, {
    rough: 0.52, skin: 1, weights: jawed,
    color: (p) => {
      const m = mouth2(p[0], p[1]);
      if (p[2] > 0.05 && m < 0.012 && rawHead(...p) < -0.008) return dark;
      const c = Math.exp(-(((Math.abs(p[0]) - 0.25) / 0.12) ** 2) - ((p[1] + 0.13) / 0.1) ** 2) * smooth(0, 0.3, p[2]);
      const n = Math.exp(-((p[0] / 0.08) ** 2) - ((p[1] + 0.05) / 0.06) ** 2) * smooth(0.35, 0.45, p[2]);
      return mix(mix(skin, blush, clamp(c + n * 0.7)), lipColor, p[2] > 0.1 ? 0.75 * (1 - smooth(0.012, 0.045, Math.abs(m))) : 0);
    },
  });
  // Upper teeth follow the lip; the tongue rides on the jaw.
  const teeth: Sdf = (x, y, z) => {
    const q = clamp(x, -mw * 0.93, mw * 0.93), hgt = Math.min(0.075, mo * 0.5 + 0.03);
    const m = Math.max(y - lipTop(q) - 0.02, lipTop(q) - hgt - y, Math.abs(x) - mw * 0.93);
    return smax(m, Math.abs(rawHead(x, y, z) + 0.05) - 0.018, 0.02);
  };
  B.solid(teeth, [-0.26, -0.36, 0.05], [0.26, -0.1, 0.5], 0.022, { color: [1, 0.97, 0.92], rough: 0.3 }, false);
  if (mo > 0.1) B.mesh(surface(ellipsoid(0, -0.2 - mo * 0.95, 0.24, mw * 0.55, mo * 0.42, 0.13), [-0.2, -0.5, 0.05], [0.2, -0.1, 0.42], 0.035), { color: [0.83, 0.3, 0.29], rough: 0.4, weights: () => [[4, 1]] });

  // ---- eyes -------------------------------------------------------------
  const ER = 0.1;
  for (const s of [-1, 1]) {
    const c: V3 = [s * 0.158, 0.075, zAt(s * 0.158, 0.075) - 0.052];
    joints[3] = [0, c[1], c[2]];
    B.mesh(dome(c, ER, [0, 0, 1], 0, 1.9, 9, 22), { color: [1, 0.98, 0.95], rough: 0.12 });
    const gaze: V3 = [-s * 0.06, -0.03, 1];
    const iris = L.skin < '#b5' ? '#3a1c10' : ['#5a3219', '#6a3d1c', '#4d4a26'][Math.floor(seed * 3)]!;
    B.mesh(dome(c, ER * 1.012, gaze, 0, 0.62, 4, 22), { color: hex(iris), rough: 0.12 });
    B.mesh(dome(c, ER * 1.026, gaze, 0, 0.38, 3, 18), { color: [0.03, 0.02, 0.02], rough: 0.1 });
    B.mesh(dome([c[0] - 0.026, c[1] + 0.03, c[2] + ER * 0.95], 0.0165, [0, 0, 1], 0, 1.5, 3, 10), { color: [2, 2, 2], rough: 0 });
    // Lids: the upper one hangs on its own bone so it can blink.
    const lidSkin = shade(skin, 0.93);
    B.mesh(dome(c, ER * 1.1, [0, 0.8, -0.6], 0, 1.2, 8, 22), { color: lidSkin, rough: 0.55, skin: 1, weights: () => [[3, 1]] });
    B.mesh(dome(c, ER * 1.07, [0, -0.93, -0.32], 0, 1.27, 6, 20), { color: shade(blush, 0.98), rough: 0.55, skin: 1 });
    const lash = Array.from({ length: 11 }, (_, i): V3 => {
      const a = lerp(-1.15, 1.15, i / 10), up = 0.62;
      return [c[0] + Math.sin(a) * ER * 1.12, c[1] + (up * Math.cos(a) + (L.lips ? Math.max(0, a * s - 0.7) * 0.35 : 0)) * ER, c[2] + Math.cos(a) * ER * 1.09];
    });
    B.mesh(tube(lash, (t) => (L.lips ? 0.013 : 0.008) * (0.4 + 0.6 * Math.sin(Math.PI * t))), { color: [0.09, 0.05, 0.05], rough: 0.7, weights: () => [[3, 1]] });
    const bt = L.brow ?? 1, pts = [[0.06, 0.262], [0.13, 0.292], [0.21, 0.276], [0.285, 0.205]].map(([x, y]): V3 => [s * x!, y!, zAt(s * x!, y!) + 0.012]);
    B.mesh(tube(smoothLine(pts, 12), (t) => (L.lips ? 0.021 : 0.031) * bt * (t < 0.15 ? 0.65 + t * 2.3 : 1 - 0.7 * ((t - 0.15) / 0.85) ** 1.5)), { color: shade(hex(L.hair.color), 0.72), rough: 0.8 });
  }
  if (L.glasses) {
    const g = L.glasses, col = hex(g.color), zF = 0.47;
    for (const s of [-1, 1]) {
      const ring = Array.from({ length: 28 }, (_, i): V3 => {
        const a = (i / 28) * Math.PI * 2, e = g.square ? 0.62 : 1, c = Math.cos(a), n = Math.sin(a);
        const x = Math.sign(c) * Math.abs(c) ** e * 0.135, y = Math.sign(n) * Math.abs(n) ** e * (g.square ? 0.1 : 0.128);
        return [s * 0.16 + x, 0.065 + y, zF - (s * 0.16 + x) ** 2 * 0.55];
      });
      B.mesh(tube(ring, () => (g.square ? 0.019 : 0.0135), true), { color: col, rough: 0.25 });
      B.mesh(tube([[s * 0.292, 0.09, zF - 0.05], [s * 0.4, 0.08, 0.2], [s * 0.43, 0.04, 0]], () => 0.013), { color: col, rough: 0.25 });
    }
    B.mesh(tube([[-0.035, 0.085, zF], [0, 0.1, zF + 0.012], [0.035, 0.085, zF]], () => 0.014), { color: col, rough: 0.25 });
  }

  // ---- hair, beard, hats ------------------------------------------------
  const hc = hex(L.hair.color), strands = (p: V3, f: number) => 0.9 + 0.2 * noise(Math.atan2(p[0], p[2]) * f, p[1] * 1.5, seed * 9);
  const hairPaint = (f = 14): Paint => ({ color: (p) => shade(hc, strands(p, f) * lerp(0.82, 1.12, smooth(-0.2, 0.6, p[1]))), rough: 0.55 });
  const scalp = join(0.1, ellipsoid(0, 0.08, -0.04, 0.42, 0.42, 0.43), ellipsoid(0, -0.1, -0.12, 0.38, 0.36, 0.34));
  const faceCut = (top: number, w = 0.36): Sdf => ellipsoid(0, top - 0.45, 0.5, w, 0.45, 0.46);
  const hatted = !!L.hat && L.hat.style !== 'band';
  const tuck = (f: Sdf): Sdf => (hatted ? both(0.04, f, (_x, y) => y - 0.2) : f);
  const side = (low: number): Sdf => (_x, y, z) => (low + 0.32 * smooth(-0.05, 0.3, z) - y) * 0.9;
  const wavy = (f: number, a: number): Sdf => (x, y, z) => a * Math.sin(Math.atan2(x, z + 0.02) * f + y * 5 + 2 * noise(x * 4, y * 4, z * 4));
  const lo: V3 = [-0.95, -1.15, -0.95], hi: V3 = [0.95, 1.05, 0.9];
  switch (L.hair.style) {
    case 'afro': case 'curls': {
      const big = L.hair.style === 'afro';
      const cx = big ? ellipsoid(0, 0.13, -0.08, 0.7, 0.6, 0.54) : ellipsoid(0, 0.2, -0.06, 0.53, 0.45, 0.5);
      const f = big ? 12 : 9.5;
      const curl: Sdf = (x, y, z) => cx(x, y, z) - (big ? 0.05 : 0.055) * (Math.sin(x * f * 1.9 + noise(y * 3, z * 3, 1) * 4) * Math.sin(y * f * 1.9 + noise(x * 3, z * 3, 2) * 4) * Math.sin(z * f * 1.9 + noise(x * 3, y * 3, 3) * 4)) - 0.035 * noise(x * f, y * f, z * f);
      B.solid(cut(0.06, curl, faceCut(big ? 0.32 : 0.34, big ? 0.37 : 0.39)), lo, hi, 0.032, { color: (p) => { const d = cx(...p); return shade(hc, clamp(0.95 + d * 5.5, 0.55, 1.35)); }, rough: 0.75 });
      break;
    }
    case 'quiff': case 'crop': case 'mop': {
      const st = L.hair.style, lift = st === 'quiff' ? 0.2 : st === 'mop' ? 0.12 : 0.07;
      const shell = grow(scalp, st === 'mop' ? 0.075 : 0.045);
      const mass = ellipsoid(st === 'crop' ? 0 : 0.05, 0.38, 0.06, 0.4, 0.13 + lift, 0.42);
      const roll = st === 'quiff' ? cone([-0.24, 0.48, 0.32], [0.24, 0.58, 0.3], 0.14, 0.17) : st === 'mop' ? cone([-0.26, 0.4, 0.33], [0.26, 0.36, 0.33], 0.12, 0.11) : cone([-0.24, 0.42, 0.32], [0.24, 0.42, 0.32], 0.09);
      const w = wavy(st === 'crop' ? 15 : 9, st === 'crop' ? 0.008 : 0.022);
      const body = both(0.05, join(0.08, shell, mass, roll), side(st === 'mop' ? -0.22 : -0.12));
      B.solid((x, y, z) => cut(0.05, body, faceCut(st === 'mop' ? 0.3 : st === 'crop' ? 0.42 : 0.37, 0.385))(x, y, z) - w(x, y, z), lo, hi, 0.036, hairPaint());
      break;
    }
    case 'bob': case 'long': {
      const long = L.hair.style === 'long', end = long ? -1.0 : -0.62;
      const fall = join(0.12, cone([-0.33, 0, -0.1], [-0.4, end, -0.04], 0.2, 0.17), cone([0.33, 0, -0.1], [0.4, end, -0.04], 0.2, 0.17), cone([0, 0, -0.26], [0, end, -0.26], 0.28, 0.24));
      const w = wavy(9, 0.02);
      const f = cut(0.06, join(0.1, grow(scalp, 0.08), fall), join(0.05, faceCut(0.33, 0.335), ellipsoid(0, -0.55, 0.32, 0.3, 0.45, 0.42)));
      B.solid((x, y, z) => smax(tuck(f)(x, y, z) - w(x, y, z), end - 0.12 - y + 0.05 * Math.cos(x * 7), 0.06), lo, hi, 0.038, hairPaint(10));
      break;
    }
    case 'fringe':
      B.solid(tuck(both(0.04, cut(0.04, grow(scalp, 0.05), faceCut(0.3, 0.37)), side(-0.2))), lo, hi, 0.036, hairPaint());
  }
  if (L.beard) {
    const bc = hex(L.beard);
    const f: Sdf = (x, y, z) => {
      const line = -0.12 - 0.09 * smooth(0.36, 0.12, Math.abs(x)) ;
      const chin = smin(rawHead(x, y, z) - 0.035, ellipsoid(0, -0.45, 0.2, 0.2, 0.17, 0.17)(x, y, z), 0.12);
      const moustache = smax(Math.abs(y + 0.158 - 0.05 * (x / 0.2) ** 2) - 0.03, Math.abs(x) - 0.2, 0.03);
      return smax(smax(chin - 0.012 * noise(x * 16, y * 16, z * 16), Math.min(y - line, moustache), 0.04), Math.max(-(mouth2(x, y) - 0.045) * (z > 0 ? 1 : -9), -0.02 - z), 0.03);
    };
    B.solid(f, [-0.5, -0.72, -0.1], [0.5, 0, 0.6], 0.03, { color: (p) => shade(bc, 1 + 0.3 * noise(p[0] * 14, p[1] * 14, 1)), rough: 0.85, weights: jawed });
  }
  if (L.hat) {
    const c = hex(L.hat.color), t = hex(L.hat.trim ?? L.hat.color);
    const cap = (r: number, low: number, tallness = 1): Sdf => both(0.03, ellipsoid(0, 0.14, -0.04, 0.45 + r, (0.42 + r) * tallness, 0.46 + r), (_x, y, z) => low - 0.12 * z - y);
    const brim = (rx: number, rz: number, y0: number, drop: number, wob = 0): Sdf => (x, y, z) => {
      const r = Math.hypot(x / rx, (z + 0.02) / rz), a = Math.atan2(z, x);
      return smax((r - 1) * Math.min(rx, rz) * 0.8, Math.abs(y - y0 + drop * r * r + wob * r * Math.sin(a * 3 + seed * 6)) * 0.8 - 0.032, 0.03);
    };
    const paint: Paint = { color: c, rough: 0.8 };
    switch (L.hat.style) {
      case 'cap':
        B.solid(cap(0.045, 0.21, 1.02), lo, hi, 0.04, { color: (p) => (Math.abs(p[0]) < 0.15 && p[1] < 0.5 && p[1] > 0.31 && p[2] > 0.2 ? t : c), rough: 0.75 });
        B.solid((x, y, z) => smax(ellipsoid(0, 0.24, 0.42, 0.37, 0.5, 0.38)(x, y, z), Math.abs(y - 0.3 + 0.5 * x * x + 0.34 * (z - 0.34)) - 0.034, 0.02), [-0.5, 0, 0], [0.5, 0.5, 0.95], 0.032, { color: t, rough: 0.75 });
        break;
      case 'bucket':
        B.solid(cap(0.05, 0.26, 1.08), lo, hi, 0.04, paint);
        B.solid(cut(0.03, brim(0.63, 0.64, 0.33, 0.13), ellipsoid(0, 0.1, -0.04, 0.42, 0.42, 0.42)), lo, hi, 0.034, { color: t, rough: 0.85 });
        break;
      case 'straw':
        B.solid(cap(0.05, 0.25, 1.06), lo, hi, 0.04, { color: (p) => (p[1] < 0.37 ? t : c), rough: 0.85, pattern: 'rib' });
        B.solid(cut(0.03, brim(0.86, 0.72, 0.36, 0.17, 0.045), ellipsoid(0, 0.1, -0.04, 0.42, 0.42, 0.42)), lo, hi, 0.036, { ...paint, pattern: 'rib' });
        break;
      case 'knit': case 'beanie': {
        const knit = L.hat.style === 'knit';
        B.solid(cap(0.06, 0.2, knit ? 1.1 : 1.16), lo, hi, 0.04, { ...paint, pattern: 'rib' });
        B.solid((x, y, z) => { const e = Math.hypot(x / 0.5, (z + 0.03) / 0.51); return Math.hypot((e - 1) * 0.5, (y - 0.27 + 0.12 * z) * 0.75) - 0.068; }, lo, hi, 0.036, { color: t, pattern: 'rib', rough: 0.85 });
        break;
      }
      case 'band':
        B.solid((x, y, z) => { const e = Math.hypot(x / 0.5, (y - 0.08) / 0.52); return smax(Math.abs(e - 1) * 0.5 - 0.035, Math.abs(z - 0.13 + (y - 0.3) * 0.2) - 0.065, 0.02) + (y < 0.3 ? 1 : 0); }, [-0.62, 0.24, -0.1], [0.62, 0.72, 0.35], 0.032, { color: c, rough: 0.5 });
    }
  }

  // ---- body -------------------------------------------------------------
  const nr = L.neck ?? (L.lips ? 0.135 : 0.165);
  const row = (y: number, w: number, d: number, z = 0): V4 => [Y(y), w, d, z];
  const torsoRows = (g: number, bottom: number): V4[] => {
    const all = [row(-0.66, nr + 0.03 + g, nr + 0.03 + g, -0.03), row(-0.76, sw * 0.62 + g, 0.21 + g, -0.02), row(-0.92, sw * 0.93 + g, 0.27 + g), row(-1.2, sw * 0.9 + g, (L.lips ? 0.34 : 0.31) + g, 0.02), row(-1.62, waist + g, 0.27 + g, 0.01), row(-2.05, hip * 0.97 + g, 0.31 + g), row(-2.75, hip + g, 0.32 + g)];
    const keep = all.filter((r) => r[0] > Y(bottom) + 0.05), next = all[keep.length] ?? all.at(-1)!;
    return [...keep, [Y(bottom), next[1], next[2], next[3]]];
  };
  const limb = (a: (typeof sides)[number], g: number, to: number): Sdf => {
    const E = a.at(UP), end = Math.min(1, to), W = a.at(UP + FORE * end);
    return join(0.05, cone(a.S, E, 0.155 + g, 0.12 + g), cone(E, W, 0.12 + g, lerp(0.12, 0.088, end) + g));
  };
  const folds = (amp: number): Sdf => (x, y, z) => amp * (noise(x * 4.5 + y * 2 + seed * 9, y * 6 - x * 3, z * 4) + 0.5 * noise(x * 9, y * 11, z * 8 + seed * 5));
  const dress = L.bottom.kind === 'skirt';
  const hem = L.top.hem ?? (dress || L.bottom.kind === 'trousers' ? -2.28 : -2.35);
  const BIG: [V3, V3] = [[-2.6, Y(-5), -1.1], [2.6, 1.6, 1.1]];

  // Skin: a bare middle under short tops, the neck, and arms with hands.
  if (hem > -1.9 && !dress) B.solid(loft([row(-1.5, waist, 0.25), row(-2.0, hip * 0.93, 0.28), row(-2.4, hip * 0.96, 0.28)]), [-1, Y(-2.5), -0.5], [1, Y(-1.4), 0.5], 0.05, { color: skin, rough: 0.55, skin: 1, weights: bodyWeights });
  B.solid(join(0.08, cone([0, -0.3, -0.06], [0, Y(-0.86), -0.04], nr, nr * 1.15), ellipsoid(0, Y(-0.92), 0.02, sw * 0.62, 0.17, 0.2)), [-0.7, -1.3, -0.4], [0.7, -0.2, 0.4], 0.05, { color: shade(skin, 0.95), rough: 0.55, skin: 1, weights: bodyWeights });
  const sleeveOf = L.jacket ? 'long' : L.top.sleeve;
  const covered = sleeveOf === 'long' ? 0.88 : -1;
  for (const a of sides) {
    const W = (l: number, u: number, z = 0) => a.at(a.wrist + l * HAND, u * HAND * a.thumb, z * HAND);
    const fingers: Sdf[] = [[0.078, 0.21, 0.16, 0.037], [0.026, 0.225, 0.19, 0.038], [-0.028, 0.215, 0.17, 0.036], [-0.078, 0.19, 0.13, 0.032]].map(([u, b, l, r], i) => cone(W(b! - 0.03, u!), W(b! + l!, u! * 1.5 + (i - 1.5) * -0.006, 0.012), r! * HAND, r! * HAND * 0.86));
    const palm = join(0.05, cone(W(0.06, 0.035), W(0.18, 0.05), 0.062 * HAND, 0.058 * HAND), cone(W(0.06, -0.03), W(0.17, -0.055), 0.06 * HAND, 0.052 * HAND));
    const thumb = cone(W(0.055, 0.07, 0.02), W(0.2, 0.195, 0.04), 0.046 * HAND, 0.036 * HAND);
    const handF: Sdf = (x, y, z) => { let d = fingers[0]!(x, y, z); for (let i = 1; i < 4; i++) d = smin(d, fingers[i]!(x, y, z), 0.008); return smin(smin(d, palm(x, y, z), 0.045), thumb(x, y, z), 0.04); };
    const fore = covered > 0 ? cone(a.at(UP + FORE * covered), a.at(a.wrist + 0.03), 0.092, 0.075) : join(0.05, cone(a.S, a.at(UP), 0.145, 0.11), cone(a.at(UP), a.at(a.wrist + 0.03), 0.112, 0.076));
    const arm = join(0.06, fore, handF);
    const pts = [a.at(covered > 0 ? UP + FORE * covered : -0.05), a.at(a.wrist + 0.58)];
    const lo2 = [0, 1, 2].map((i) => Math.min(pts[0]![i]!, pts[1]![i]!) - 0.28) as V3, hi2 = [0, 1, 2].map((i) => Math.max(pts[0]![i]!, pts[1]![i]!) + 0.28) as V3;
    const tip = mix(skin, [0.95, 0.42, 0.32], 0.2);
    B.solid(arm, lo2, hi2, 0.0205, { color: (p) => mix(skin, tip, smooth(0.15, 0.4, (p[0] - a.S[0]) * a.d[0] + (p[1] - a.S[1]) * a.d[1] - a.wrist)), rough: 0.55, skin: 1, weights: armWeights });
  }

  // Top.
  const topC = hex(L.top.color), slv = L.top.sleeve, neckHole = ellipsoid(0, Y(-0.7), 0.13, nr + 0.05, 0.13, 0.22);
  const sleeves = (g: number, to: number) => sides.map((a) => limb(a, g, to));
  const shortArm = (g: number, len: number) => sides.map((a) => both(0.02, cone(a.S, a.at(UP), 0.17 + g, 0.15 + g), (x, y) => (x - a.S[0]) * a.d[0] + (y - a.S[1]) * a.d[1] - len));
  const f1 = folds(0.008);
  const topParts = [loft(torsoRows(0.03, hem)), ...(slv === 'long' ? sleeves(0.04, 0.93) : slv === 'short' ? shortArm(0.03, 0.52 * armK) : [])];
  const topF = cut(0.03, join(Math.min(...L.bind) < 0 ? 0.07 : 0.13, ...topParts), neckHole);
  const slC = L.top.sleeveColor ? hex(L.top.sleeveColor) : topC;
  B.solid((x, y, z) => topF(x, y, z) - f1(x, y, z), ...BIG, 0.058, {
    pattern: L.top.pattern, rough: 0.82, weights: armWeights,
    color: (p) => {
      if (L.top.sleeveColor && slv === 'short') return mix(topC, slC, smooth(sw * 0.72, sw * 0.8, Math.abs(p[0])));
      return topC;
    },
  });
  if (slv === 'puff') for (const a of sides) {
    B.solid((x, y, z) => ellipsoid(...a.at(0.17), 0.3, 0.29, 0.28)(x, y, z) - 0.02 * Math.sin(Math.atan2(z, (x - a.S[0]) * a.x[0] + (y - a.S[1]) * a.x[1]) * 9), [-1.3, -1.6, -0.5], [1.3, 0.1, 0.5], 0.042, { color: slC, rough: 0.8, weights: armWeights });
  }
  if (L.top.collar) {
    const ring: Sdf = (x, y, z) => { const e = Math.hypot(x / (nr + 0.09), (z + 0.01) / (nr + 0.13)); return smax(Math.abs(e - 1) * 0.2 - 0.022, Math.abs(y - Y(-0.75) + z * 0.42 + 0.02) - 0.045, 0.03); };
    B.solid(ring, [-0.5, Y(-1.1), -0.5], [0.5, -0.45, 0.5], 0.03, { color: hex(L.top.collar), rough: 0.8, weights: bodyWeights });
  }
  if (L.jacket) {
    const f2 = folds(0.01), hemJ = L.jacket.hem ?? -2.35;
    const shell = join(0.13, loft(torsoRows(0.075, hemJ)), ...sleeves(0.055, 0.95));
    const open: Sdf = (x, y, z) => (z < 0 ? 0.4 : Math.abs(x) - 0.15 - 0.1 * smooth(Y(-1.3), Y(-2.3), y) - 0.04 * smooth(Y(-1.2), Y(-0.7), y));
    B.solid((x, y, z) => cut(0.04, shell, join(0.05, open, neckHole))(x, y, z) - f2(x, y, z), ...BIG, 0.058, { color: hex(L.jacket.color), pattern: L.jacket.pattern, rough: 0.85, weights: armWeights });
  }
  if (L.bib) {
    const shell = grow(loft(torsoRows(0.03, -2.3)), 0.04);
    const shape: Sdf = (x, y, z) => { const front = z > 0 ? 0 : 0.2; return Math.min(Math.max(Math.abs(x) - 0.3 - 0.3 * smooth(Y(-1.5), Y(-1.8), y), y - Y(-1.12)) + front, Math.max(Math.abs(Math.abs(x) - 0.24) - 0.05, y - Y(-0.6)), y - Y(-1.72)); };
    B.solid(both(0.02, shell, shape), ...BIG, 0.04, { color: hex(L.bib), pattern: 'denim', rough: 0.85, weights: bodyWeights });
  }

  // Bottom.
  const bo = L.bottom, bc = hex(bo.color), wy = bo.waist ?? -2.1;
  if (bo.kind === 'skirt') {
    const len = bo.length ?? -3.6, fl = bo.flare ?? 0.6, w0 = wy > -1.8 ? waist + 0.045 : hip + 0.05;
    const f = loft([row(wy + 0.06, w0, 0.32), row(-2.2, lerp(hip + 0.06, fl, 0.22), 0.36), row(-2.9, lerp(hip + 0.07, fl, 0.6), 0.42), [Y(len), fl, 0.52, 0]], (a, y) => 0.055 * smooth(Y(-2.0), Y(len), y) * Math.sin(a * 11 + seed * 5 + Math.sin(a * 3)));
    B.solid(f, ...BIG, 0.058, { color: bc, pattern: bo.pattern, rough: 0.8, weights: bodyWeights });
  }
  const legTo = bo.kind === 'shorts' ? -3.35 : -5;
  const f3 = folds(0.008);
  const legs = (r: number, k: number, to: number) => [-1, 1].map((s) => join(0.05, cone([s * hip * 0.5, Y(-2.35), 0], [s * hip * 0.56, Y(-3.6), 0.02], r, k), cone([s * hip * 0.56, Y(-3.6), 0.02], [s * hip * 0.56, Y(to), -0.02], k, k * 0.86)));
  if (bo.kind !== 'trousers') B.solid(join(0.01, ...legs(0.17, 0.115, -5)), [-0.8, Y(-4.95), -0.5], [0.8, Y(-2.3), 0.5], 0.06, { color: skin, rough: 0.55, skin: 1, weights: () => [[0, 1]] });
  if (bo.kind !== 'skirt') {
    const f = join(0.04, both(0.02, loft(torsoRows(0.015, -2.6)), (_x, y) => y - Y(-2.12)), ...legs(0.235, 0.18, legTo));
    B.solid((x, y, z) => f(x, y, z) - f3(x, y, z), [-1, Y(-4.95), -0.6], [1, Y(-1.9), 0.6], 0.05, { color: bc, pattern: bo.pattern, rough: 0.85, weights: bodyWeights });
  }
  if (L.id === 'bluehat') B.solid(join(0.02, box([0.56, -2.3, 0.12], [0.2, 0.42, 0.1], 0.06), cone([0.56, -1.9, 0.12], [0.42, -0.95, 0.2], 0.03)), [0.2, -2.9, -0.2], [1, -0.8, 0.5], 0.05, { color: hex('#a9623a'), rough: 0.6, weights: () => [[0, 1]] });
  return B.finish();
}

/** The dog in the front row. Same bones as a person, with unused arms. */
export function buildDog(): Built {
  const joints: V3[] = Array.from({ length: BONES }, () => [0, -0.6, 0]);
  joints[2] = [0, -0.4, -0.05]; joints[3] = [0, 0.06, 0.3]; joints[4] = [0, -0.1, 0.1];
  const B = new Builder('dog', 0.72, joints);
  const fur = hex('#e9d9c6'), dark = hex('#8d7462');
  const curl: Sdf = (x, y, z) => 0.03 * Math.sin(x * 17 + noise(y * 4, z * 4, 1) * 4) * Math.sin(y * 17 + noise(x * 4, z * 4, 2) * 4) * Math.sin(z * 15) + 0.02 * noise(x * 9, y * 9, z * 9);
  const paint = (w: Weights): Paint => ({ color: (p) => shade(fur, 0.95 + 0.25 * noise(p[0] * 7, p[1] * 7, p[2] * 7)), rough: 0.9, weights: () => w });
  const head = join(0.12, ellipsoid(0, 0.05, 0, 0.42, 0.4, 0.38), ellipsoid(0, -0.14, 0.32, 0.2, 0.16, 0.2), ellipsoid(0, 0.42, 0.02, 0.24, 0.16, 0.22));
  B.solid((x, y, z) => head(x, y, z) - curl(x, y, z), [-0.6, -0.6, -0.6], [0.6, 0.8, 0.7], 0.036, paint([[2, 1]]));
  for (const s of [-1, 1]) {
    const ear = cone([s * 0.38, 0.22, -0.02], [s * 0.52, -0.22, 0.02], 0.13, 0.17);
    B.solid((x, y, z) => ear(x, y, z) - curl(x, y, z), [-0.8, -0.6, -0.4], [0.8, 0.5, 0.4], 0.04, { ...paint([[2, 1]]), color: shade(fur, 0.86) });
    B.mesh(dome([s * 0.15, 0.09, 0.345], 0.058, [0, 0, 1], 0, 1.8, 6, 16), { color: [0.05, 0.03, 0.03], rough: 0.1 });
    B.mesh(dome([s * 0.15 - 0.016, 0.112, 0.398], 0.013, [0, 0, 1], 0, 1.5, 3, 8), { color: [2, 2, 2], rough: 0 });
    const paw = cone([s * 0.2, -0.75, 0.25], [s * 0.24, -1.25, 0.42], 0.13, 0.12);
    B.solid((x, y, z) => paw(x, y, z) - curl(x, y, z) * 0.6, [-0.5, -1.5, 0], [0.5, -0.5, 0.7], 0.04, paint([[0, 1]]));
  }
  B.mesh(dome([0, -0.08, 0.5], 0.062, [0, 0.2, 1], 0, 2, 6, 14), { color: [0.09, 0.06, 0.06], rough: 0.25 });
  const grin = Array.from({ length: 13 }, (_, i): V3 => { const t = i / 6 - 1; return [t * 0.11, -0.2 + 0.035 * Math.abs(t) ** 1.5, 0.505 - 0.09 * t * t]; });
  B.mesh(tube(grin, () => 0.013), { color: shade(dark, 0.45), rough: 0.6 });
  const body = ellipsoid(0, -0.78, 0, 0.4, 0.6, 0.34);
  B.solid((x, y, z) => body(x, y, z) - curl(x, y, z), [-0.6, -1.7, -0.5], [0.6, -0.2, 0.5], 0.045, paint([[0, 1]]));
  return B.finish();
}

function smoothLine(p: V3[], n: number): V3[] {
  const at = (i: number) => p[clamp(i, 0, p.length - 1)]!;
  return Array.from({ length: n }, (_, j) => {
    const t = (j / (n - 1)) * (p.length - 1), i = Math.min(p.length - 2, Math.floor(t)), u = t - i;
    return [0, 1, 2].map((c) => {
      const [a, b, d, e] = [at(i - 1)[c]!, at(i)[c]!, at(i + 1)[c]!, at(i + 2)[c]!];
      return 0.5 * (2 * b + (d - a) * u + (2 * a - 5 * b + 4 * d - e) * u * u + (3 * b - a - 3 * d + e) * u ** 3);
    }) as V3;
  });
}

