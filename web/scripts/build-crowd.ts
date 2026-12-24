/** Sculpts the landing-page crowd and writes src/landing/crowd/crowd.bin. Run: npm run crowd */
import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { CAST } from './crowd/cast.ts';
import { buildDog, buildPerson, type Built } from './crowd/person.ts';

if (!isMainThread) {
  const i = workerData as number;
  parentPort!.postMessage(i < CAST.length ? buildPerson(CAST[i]!) : buildDog());
} else {
  const jobs = [...CAST.keys(), CAST.length];
  const done: Built[] = [];
  const run = async () => {
    for (let i = jobs.shift(); i !== undefined; i = jobs.shift()) {
      const n = i;
      done[n] = await new Promise<Built>((res, rej) => { const w = new Worker(new URL(import.meta.url), { workerData: n }); w.once('message', res); w.once('error', rej); });
    }
  };
  await Promise.all(Array.from({ length: Math.max(2, Math.floor(availableParallelism() / 2)) }, run));
  const head: object[] = [];
  const chunks: Buffer[] = [];
  let offset = 0;
  /** One channel after another, each value as the step from the last: packs far smaller. */
  const steps = <T extends Int16Array | Int8Array | Uint8Array | Uint16Array>(a: T, channels: number): T => {
    const out = a.slice() as T, n = a.length / channels;
    for (let c = 0, o = 0; c < channels; c++) for (let i = 0; i < n; i++) out[o++] = a[i * channels + c]! - (i ? a[(i - 1) * channels + c]! : 0);
    return out;
  };
  const add = (a: ArrayBufferView) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength), pad = (4 - (b.length % 4)) % 4, at = offset; chunks.push(b, Buffer.alloc(pad)); offset += b.length + pad; return at; };
  for (const p of done) {
    const n = p.pos.length / 3;
    if (n > 65535) throw new Error(`${p.id} has too many points: ${n}`);
    const range = p.pos.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    head.push({
      id: p.id, k: p.k, n, tris: p.idx.length, range, joints: p.joints.flat().map((v) => +v.toFixed(4)),
      pos: add(steps(Int16Array.from(p.pos, (v) => Math.round((v / range) * 8191)), 3)),
      nor: add(steps(Int8Array.from({ length: n * 4 }, (_, i) => (i % 4 === 3 ? 0 : Math.round(p.nor[Math.floor(i / 4) * 3 + (i % 4)]! * 63) * 2)), 4)),
      col: add(steps(Uint8Array.from(p.col), 4)), mat: add(steps(Uint8Array.from(p.mat), 4)), bone: add(steps(Uint8Array.from(p.bone), 4)), weight: add(steps(Uint8Array.from(p.weight), 4)), idx: add(steps(Uint16Array.from(p.idx), 3)),
    });
  }
  const json = Buffer.from(JSON.stringify(head).padEnd(Math.ceil(JSON.stringify(head).length / 4) * 4));
  const size = Buffer.alloc(4); size.writeUInt32LE(json.length);
  const file = gzipSync(Buffer.concat([size, json, ...chunks]), { level: 9 });
  writeFileSync(new URL('../src/landing/crowd/crowd.bin', import.meta.url), file);
  for (const p of done) console.log(p.id.padEnd(12), p.pos.length / 3, 'points');
  console.log('total', done.reduce((s, p) => s + p.pos.length / 3, 0), 'points,', done.reduce((s, p) => s + p.idx.length / 3, 0), 'triangles,', (file.length / 1e6).toFixed(2), 'MB');
}
