/** Signed distance shapes and a surface-nets mesher. Runs in Node only, to build the crowd file. */
export type V3 = [number, number, number];
export type Sdf = (x: number, y: number, z: number) => number;

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

export const ellipsoid = (cx: number, cy: number, cz: number, rx: number, ry: number, rz: number): Sdf => (x, y, z) => {
  const a = (x - cx) / rx, b = (y - cy) / ry, c = (z - cz) / rz;
  const k0 = Math.hypot(a, b, c);
  if (k0 < 1e-6) return -Math.min(rx, ry, rz);
  return (k0 * (k0 - 1)) / Math.hypot(a / rx, b / ry, c / rz);
};
export const cone = (a: V3, b: V3, ra: number, rb = ra): Sdf => {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as V3;
  const l2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2;
  return (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z - a[2];
    const t = clamp((px * d[0] + py * d[1] + pz * d[2]) / l2);
    return Math.hypot(px - d[0] * t, py - d[1] * t, pz - d[2] * t) - lerp(ra, rb, t);
  };
};
export const box = (c: V3, h: V3, r: number): Sdf => (x, y, z) => {
  const a = Math.abs(x - c[0]) - h[0] + r, b = Math.abs(y - c[1]) - h[1] + r, e = Math.abs(z - c[2]) - h[2] + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(e, 0)) + Math.min(Math.max(a, b, e), 0) - r;
};
export const smin = (a: number, b: number, k: number) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a: number, b: number, k: number) => -smin(-a, -b, k);
export const join = (k: number, ...s: Sdf[]): Sdf => (x, y, z) => { let d = s[0]!(x, y, z); for (let i = 1; i < s.length; i++) d = smin(d, s[i]!(x, y, z), k); return d; };
export const cut = (k: number, a: Sdf, b: Sdf): Sdf => (x, y, z) => smax(a(x, y, z), -b(x, y, z), k);
export const both = (k: number, a: Sdf, b: Sdf): Sdf => (x, y, z) => smax(a(x, y, z), b(x, y, z), k);
export const grow = (a: Sdf, r: number): Sdf => (x, y, z) => a(x, y, z) - r;

/** Body of varying oval section. rows: [y, half width, half depth, z offset], top to bottom. */
export const loft = (rows: V4[], ripple?: (angle: number, y: number) => number): Sdf => {
  const top = rows[0]![0], bottom = rows.at(-1)![0];
  return (x, y, z) => {
    const yy = clamp(y, bottom, top);
    let i = 0;
    while (i < rows.length - 2 && yy < rows[i + 1]![0]) i++;
    const a = rows[i]!, b = rows[i + 1]!;
    const t = smooth(0, 1, (a[0] - yy) / (a[0] - b[0])) * 0.5 + 0.5 * ((a[0] - yy) / (a[0] - b[0]));
    const w = lerp(a[1], b[1], t), d = lerp(a[2], b[2], t), zz = z - lerp(a[3], b[3], t);
    const k = Math.hypot(x / w, zz / d);
    let side = (k - 1) * Math.min(w, d);
    if (ripple) side -= ripple(Math.atan2(zz / d, x / w), y);
    return smax(side * 0.8, Math.max(y - top, bottom - y), 0.06);
  };
};
export type V4 = [number, number, number, number];

export const hash = (x: number, y: number, z: number) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
export function noise(x: number, y: number, z: number) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
  const u = smooth(0, 1, x - X), v = smooth(0, 1, y - Y), w = smooth(0, 1, z - Z);
  const h = (i: number, j: number, k: number) => hash(X + i, Y + j, Z + k);
  return lerp(lerp(lerp(h(0, 0, 0), h(1, 0, 0), u), lerp(h(0, 1, 0), h(1, 1, 0), u), v), lerp(lerp(h(0, 0, 1), h(1, 0, 1), u), lerp(h(0, 1, 1), h(1, 1, 1), u), v), w) * 2 - 1;
}

export function gradient(f: Sdf, x: number, y: number, z: number, e = 0.006): V3 {
  return [
    (f(x + e, y, z) - f(x - e, y, z)) / (2 * e), (f(x, y + e, z) - f(x, y - e, z)) / (2 * e), (f(x, y, z + e) - f(x, y, z - e)) / (2 * e),
  ];
}

export interface Mesh { pos: V3[]; nor: V3[]; idx: number[] }

export function surface(f: Sdf, lo: V3, hi: V3, h: number): Mesh {
  const n = lo.map((v, i) => Math.ceil((hi[i]! - v) / h) + 2) as V3;
  const [nx, ny, nz] = n;
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const val = new Float32Array(nx * ny * nz).fill(1);
  const B = 4;
  // Skip blocks that are clearly away from the surface.
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const c = f(lo[0] + (i + B / 2) * h, lo[1] + (j + B / 2) * h, lo[2] + (k + B / 2) * h);
    const far = Math.abs(c) > B * h * 1.9;
    for (let c3 = k; c3 < Math.min(k + B, nz); c3++) for (let b = j; b < Math.min(j + B, ny); b++) for (let a = i; a < Math.min(i + B, nx); a++) {
      val[at(a, b, c3)] = far ? c : f(lo[0] + a * h, lo[1] + b * h, lo[2] + c3 * h);
    }
  }
  const id = new Int32Array(nx * ny * nz).fill(-1);
  const pos: V3[] = [], nor: V3[] = [], idx: number[] = [];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    const c = (e: number) => val[at(i + (e & 1), j + ((e >> 1) & 1), k + ((e >> 2) & 1))]!;
    for (let e = 0; e < 8; e++) for (const bit of [1, 2, 4]) {
      if (e & bit) continue;
      const a = c(e), b = c(e | bit);
      if (a < 0 === b < 0) continue;
      const t = a / (a - b);
      sx += (e & 1) + (bit === 1 ? t : 0); sy += ((e >> 1) & 1) + (bit === 2 ? t : 0); sz += ((e >> 2) & 1) + (bit === 4 ? t : 0);
      cnt++;
    }
    if (!cnt) continue;
    const p: V3 = [lo[0] + (i + sx / cnt) * h, lo[1] + (j + sy / cnt) * h, lo[2] + (k + sz / cnt) * h];
    for (let r = 0; r < 2; r++) {
      const g = gradient(f, ...p), m = Math.max(0.3, g[0] ** 2 + g[1] ** 2 + g[2] ** 2), d = clamp(f(...p) / m, -h * 0.4, h * 0.4);
      p[0] -= g[0] * d; p[1] -= g[1] * d; p[2] -= g[2] * d;
    }
    const g = gradient(f, ...p, h * 0.45), l = Math.hypot(...g) || 1;
    id[at(i, j, k)] = pos.length;
    pos.push(p); nor.push([g[0] / l, g[1] / l, g[2] / l]);
  }
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const a = val[at(i, j, k)]! < 0;
    if (a !== val[at(i + 1, j, k)]! < 0) quad(id[at(i, j - 1, k - 1)]!, id[at(i, j, k - 1)]!, id[at(i, j, k)]!, id[at(i, j - 1, k)]!, !a);
    if (a !== val[at(i, j + 1, k)]! < 0) quad(id[at(i - 1, j, k - 1)]!, id[at(i - 1, j, k)]!, id[at(i, j, k)]!, id[at(i, j, k - 1)]!, !a);
    if (a !== val[at(i, j, k + 1)]! < 0) quad(id[at(i - 1, j - 1, k)]!, id[at(i, j - 1, k)]!, id[at(i, j, k)]!, id[at(i - 1, j, k)]!, !a);
  }
  return { pos, nor, idx };
}

/** Round tube along points: spectacles, brows, straps. */
export function tube(pts: V3[], r: (t: number) => number, closed = false, m = 7): Mesh {
  const pos: V3[] = [], nor: V3[] = [], idx: number[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[closed ? (i + n - 1) % n : Math.max(0, i - 1)]!, b = pts[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
    const T = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    const S = norm(cross(T, [0, 0, 1])), U = cross(S, T);
    for (let j = 0; j < m; j++) {
      const q = (j / m) * Math.PI * 2, c = Math.cos(q), s = Math.sin(q), k = r(i / (n - 1));
      const d: V3 = [S[0] * c + U[0] * s, S[1] * c + U[1] * s, S[2] * c + U[2] * s];
      pos.push([pts[i]![0] + d[0] * k, pts[i]![1] + d[1] * k, pts[i]![2] + d[2] * k]); nor.push(d);
      if (i < n - 1 || closed) {
        const i2 = ((i + 1) % n) * m, j2 = (j + 1) % m;
        idx.push(i * m + j, i * m + j2, i2 + j, i * m + j2, i2 + j2, i2 + j);
      }
    }
  }
  return { pos, nor, idx };
}
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Part of a sphere around the axis `dir`, from polar angle a0 to a1. */
export function dome(c: V3, r: number, dir: V3, a0: number, a1: number, rings = 8, m = 20): Mesh {
  const Z = norm(dir), X = norm(cross(Math.abs(Z[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], Z)), Y = cross(Z, X);
  const pos: V3[] = [], nor: V3[] = [], idx: number[] = [];
  for (let i = 0; i <= rings; i++) for (let j = 0; j < m; j++) {
    const a = lerp(a0, a1, i / rings), q = (j / m) * Math.PI * 2, s = Math.sin(a);
    const d = [0, 1, 2].map((e) => X[e]! * Math.cos(q) * s + Y[e]! * Math.sin(q) * s + Z[e]! * Math.cos(a)) as V3;
    nor.push(d); pos.push([c[0] + d[0] * r, c[1] + d[1] * r, c[2] + d[2] * r]);
    if (i < rings) { const u = i * m + j, v = i * m + ((j + 1) % m); idx.push(u, u + m, v, v, u + m, v + m); }
  }
  return { pos, nor, idx };
}
