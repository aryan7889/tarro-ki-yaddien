import * as THREE from 'three';

const gauss = (d2: number, w: number) => Math.exp(-d2 / (w * w));
const smooth = THREE.MathUtils.smoothstep;

/** Moves a point on the unit sphere onto the sculpted head. +z is the face. */
export function sculptHead(v: THREE.Vector3): THREE.Vector3 {
  const { x, y, z } = v;
  const front = smooth(z, -0.1, 0.6);
  const low = smooth(-y, 0.05, 1);
  const out = new THREE.Vector3(x * 0.84, y * 0.97, z * 0.86);
  out.x *= 1 - 0.13 * low;                             // jaw narrows, stays round
  out.y *= 1 - 0.07 * low;
  out.z *= 1 - 0.1 * low;
  out.z += 0.045 * front * gauss(x * x + (y + 0.8) ** 2, 0.34); // chin
  for (const s of [-1, 1]) {
    const cheek = gauss((x - s * 0.52) ** 2 + (y + 0.34) ** 2, 0.3) * front;
    out.x += s * 0.045 * cheek;
    out.z += 0.05 * cheek;
    out.z -= 0.07 * front * gauss((x - s * 0.36) ** 2 + (y - 0.05) ** 2, 0.2);
    out.z += 0.035 * front * gauss(((x - s * 0.075) / 1.1) ** 2 + (y + 0.2) ** 2, 0.06); // nostrils
  }
  out.z += 0.05 * front * gauss((x * 1.8) ** 2 + (y - 0.02) ** 2, 0.2);  // bridge
  out.z += 0.15 * front * gauss((x * 1.1) ** 2 + (y + 0.17) ** 2, 0.105); // nose tip
  out.z += 0.025 * front * gauss((x * 0.8) ** 2 + (y + 0.44) ** 2, 0.16); // muzzle
  return out;
}

function mapSphere(w: number, h: number, fn: (v: THREE.Vector3) => THREE.Vector3) {
  const g = new THREE.SphereGeometry(1, w, h);
  const p = g.attributes.position!;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const q = fn(v.fromBufferAttribute(p, i));
    p.setXYZ(i, q.x, q.y, q.z);
  }
  g.computeVertexNormals();
  return g;
}

export const headGeometry = (w = 150, h = 110) => mapSphere(w, h, sculptHead);

/** Scalp volume. Sinks under the skin below the hairline. */
export const scalpGeometry = () =>
  mapSphere(90, 64, (v) => {
    const hairline = THREE.MathUtils.lerp(-0.5, 0.56, smooth(v.z, -0.25, 0.55)) + 0.08 * Math.abs(v.x);
    const k = smooth(v.y, hairline - 0.06, hairline + 0.1);
    const s = THREE.MathUtils.lerp(0.9, 1.1, k);
    return sculptHead(v).multiplyScalar(s);
  });

export interface SweepOptions {
  width: number;
  depth: number;
  /** Radius multiplier along the length, t in 0..1. */
  taper?: (t: number) => number;
  segments?: number;
  /** The wide side of the section faces away from this point. */
  centre?: THREE.Vector3;
}

/** Elliptical tube along a curve: hair locks, brows, cords. */
export function sweep(points: THREE.Vector3[], o: SweepOptions): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const n = o.segments ?? 28;
  const m = 12;
  const taper = o.taper ?? (() => 1);
  const centre = o.centre ?? new THREE.Vector3();
  const pos: number[] = [];
  const idx: number[] = [];
  const side = new THREE.Vector3();
  const up = new THREE.Vector3();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const c = curve.getPoint(t);
    const tan = curve.getTangent(t);
    up.copy(c).sub(centre).normalize();
    side.crossVectors(tan, up).normalize();
    up.crossVectors(side, tan).normalize();
    const k = Math.max(0.001, taper(t));
    for (let j = 0; j < m; j++) {
      const a = (j / m) * Math.PI * 2;
      const p = c.clone()
        .addScaledVector(side, Math.cos(a) * o.width * k)
        .addScaledVector(up, Math.sin(a) * o.depth * k);
      pos.push(p.x, p.y, p.z);
      if (i < n) {
        const a0 = i * m + j, a1 = i * m + ((j + 1) % m);
        idx.push(a0, a1, a0 + m, a1, a1 + m, a0 + m);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Closed body from horizontal sections: [y, halfWidth, halfDepth, zOffset]. */
export function loft(sections: [number, number, number, number][]): THREE.BufferGeometry {
  const m = 72;
  const rows = 56;
  const curves = [1, 2, 3].map(
    (k) => new THREE.CatmullRomCurve3(sections.map((s, i) => new THREE.Vector3(i, s[k]!, 0)), false, 'catmullrom', 0.4),
  );
  const ys = new THREE.CatmullRomCurve3(sections.map((s, i) => new THREE.Vector3(i, s[0], 0)), false, 'catmullrom', 0.4);
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const [w, d, z] = curves.map((c) => c.getPoint(t).y) as [number, number, number];
    const y = ys.getPoint(t).y;
    for (let j = 0; j <= m; j++) {
      const a = (j / m) * Math.PI * 2;
      const c = Math.cos(a), s = Math.sin(a);
      const e = 0.86; // slightly squared section
      pos.push(Math.sign(c) * Math.abs(c) ** e * w, y, Math.sign(s) * Math.abs(s) ** e * d + z);
      uv.push((j / m) * 6, y * 1.6);
      if (i < rows && j < m) {
        const a0 = i * (m + 1) + j, b0 = a0 + m + 1;
        idx.push(a0, a0 + 1, b0, a0 + 1, b0 + 1, b0);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
