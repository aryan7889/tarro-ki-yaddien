import * as THREE from 'three';
import url from './crowd.bin?url';

interface Entry { id: string; k: number; n: number; tris: number; range: number; joints: number[]; pos: number; nor: number; col: number; mat: number; bone: number; weight: number; idx: number }
export interface Person { id: string; k: number; joints: THREE.Vector3[]; geometry: THREE.BufferGeometry }

/** Undoes `steps` in the build script: running totals, channels interleaved again. */
function whole<T extends Int16Array | Int8Array | Uint8Array | Uint16Array>(a: T, channels: number): T {
  const out = a.slice() as T, n = a.length / channels;
  for (let c = 0, o = 0; c < channels; c++) for (let i = 0; i < n; i++, o++) out[i * channels + c] = a[o]! + (i ? out[(i - 1) * channels + c]! : 0);
  return out;
}

/** Reads the file written by scripts/build-crowd.ts. */
export async function loadCrowd(signal: AbortSignal): Promise<Person[]> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`crowd: ${res.status}`);
  // The file is gzip on disk. Some servers unpack it on the way, so look at the first bytes.
  let buf = await res.arrayBuffer();
  const magic = new Uint8Array(buf, 0, 2);
  if (magic[0] === 0x1f && magic[1] === 0x8b) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const headLength = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, headLength))) as Entry[];
  const base = 4 + headLength;
  return head.map((e) => {
    const g = new THREE.BufferGeometry();
    const raw = whole(new Int16Array(buf, base + e.pos, e.n * 3), 3);
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(raw, (v) => (v / 8191) * e.range), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(whole(new Int8Array(buf, base + e.nor, e.n * 4), 4), 4, true));
    g.setAttribute('paint', new THREE.BufferAttribute(whole(new Uint8Array(buf, base + e.col, e.n * 4), 4), 4, true));
    g.setAttribute('stuff', new THREE.BufferAttribute(whole(new Uint8Array(buf, base + e.mat, e.n * 4), 4), 4));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(whole(new Uint8Array(buf, base + e.bone, e.n * 4), 4), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(whole(new Uint8Array(buf, base + e.weight, e.n * 4), 4), 4, true));
    g.setIndex(new THREE.BufferAttribute(whole(new Uint16Array(buf, base + e.idx, e.tris), 3), 1));
    const joints = Array.from({ length: e.joints.length / 3 }, (_, i) => new THREE.Vector3().fromArray(e.joints, i * 3));
    return { id: e.id, k: e.k, joints, geometry: g };
  });
}
