// Every picture the AI can ask for. Colours are var(--m) main, var(--s) second and var(--g) ground.
// Objects are drawn on a 100 x 100 sheet. Fields are drawn to fit the exact shape of their area.
const M = "var(--m)", S = "var(--s)", G = "var(--g)";
const P = (d, fill = M, key) => <path key={key ?? d} d={d} fill={fill} />;
const C = (cx, cy, r, fill = M) => <circle key={`${cx},${cy},${r}`} cx={cx} cy={cy} r={r} fill={fill} />;
const R = (x, y, w, h, fill = M, rx = 0) => <rect key={`${x},${y},${w},${h}`} x={x} y={y} width={w} height={h} rx={rx} fill={fill} />;
const L = (d, stroke = M, w = 2) => <path key={d + w} d={d} className="stroke" style={{ stroke, strokeWidth: w }} />;
const turn = (n, make) => Array.from({ length: n }, (_, i) => <g key={i} transform={`rotate(${(360 / n) * i} 50 50)`}>{make(i)}</g>);

const OBJECT = {
  "oil lamp": () => [P("M50 8C60 24 65 33 62 43C60 51 55 55 50 55C45 55 40 51 38 43C35 33 42 24 50 8Z", S), P("M50 28C54 36 56 41 54 46C53 50 47 50 46 46C44 41 47 36 50 28Z", G),
    P("M10 56C22 60 38 58 50 56C62 58 78 60 90 56C86 77 71 88 50 88C29 88 14 77 10 56Z"), P("M20 66C38 71 62 71 80 66L78 70C62 75 38 75 22 70Z", G), R(38, 90, 24, 4)],
  sweets: () => [C(50, 34, 17), C(32, 60, 17), C(68, 60, 17), ...[[45, 29], [55, 37], [50, 26], [27, 55], [36, 64], [30, 66], [63, 55], [72, 63], [66, 67]].map(([x, y]) => C(x, y, 2, G)),
    P("M6 74H94C88 88 72 92 50 92S12 88 6 74Z", S), R(6, 72, 88, 4)],
  moon: () => [P("M64 8A43 43 0 1 0 92 66A36 36 0 0 1 64 8Z"), C(77, 30, 2.4, S), C(88, 46, 1.6, S), C(68, 48, 1.6, S)],
  house: () => [P("M8 46L50 12L92 46Z"), R(16, 48, 68, 42, S), R(43, 62, 14, 28, G), R(23, 57, 13, 13, G), R(64, 57, 13, 13, G), R(68, 14, 9, 20)],
  window: () => [P("M20 94V40A30 30 0 0 1 80 40V94Z"), P("M26 88V41A24 24 0 0 1 48 17V88Z", S), P("M52 88V17A24 24 0 0 1 74 41V88Z", S), R(26, 54, 48, 3.5), R(12, 91, 76, 5)],
  stairs: () => [P("M6 92V78H24V64H42V50H60V36H78V22H94V92Z"), ...[78, 64, 50, 36, 22].map((y, i) => R(6 + i * 18, y, i === 4 ? 16 : 18, 3.5, S))],
  kite: () => [P("M58 6L86 34L46 62L30 22Z"), P("M58 6L46 62L30 22Z", S), L("M46 62C38 72 54 78 42 86C34 92 24 88 16 95"), P("M46 74L54 70L53 79Z"), P("M34 88L36 95L27 92Z", S), L("M30 22L86 34", G, 1.4)],
  tree: () => [C(50, 32, 24), C(30, 46, 17), C(70, 46, 17), C(42, 28, 9, S), C(66, 44, 8, S), P("M46 46H54L57 92H43Z", S), R(20, 91, 60, 3)],
  leaf: () => [P("M16 86C10 40 40 10 90 10C92 60 62 92 16 86Z"), L("M8 94L78 24", S, 2.6), ...[[34, 68, 34, 44], [34, 68, 58, 68], [50, 52, 50, 28], [50, 52, 74, 52]].map(([a, b, c, d]) => L(`M${a} ${b}L${c} ${d}`, S, 1.8))],
  flower: () => [...turn(8, () => P("M50 50C38 34 40 12 50 6C60 12 62 34 50 50Z")), ...turn(8, () => L("M50 40V20", S, 1.4)), C(50, 50, 10, S), C(50, 50, 4, G)],
  river: () => [P("M58 6C24 24 88 38 48 56C16 70 28 84 14 96H86C92 80 52 74 74 58C104 36 52 26 66 6Z"), L("M56 34C66 42 60 50 50 58", S), L("M40 74C36 82 38 86 34 92", S), L("M56 76C60 84 58 88 60 93", S), C(82, 18, 8, S)],
  boat: () => [P("M8 66H92C86 84 74 90 50 90S14 84 8 66Z"), P("M48 10V60H16C28 46 40 30 48 10Z", S), P("M53 20V60H80C74 44 64 30 53 20Z"), L("M4 95C14 91 20 99 30 95S46 99 56 95S74 99 84 95S92 93 97 95")],
  train: () => [R(20, 10, 60, 68, M, 12), R(28, 24, 44, 22, S, 4), R(42, 15, 16, 4, G, 2), C(34, 60, 5, S), C(66, 60, 5, S), R(46, 52, 8, 26, G), P("M30 80L16 95H24L36 80Z"), P("M70 80L84 95H76L64 80Z"), R(26, 86, 48, 3, S)],
  bicycle: () => [...[[26, 66], [74, 66]].flatMap(([x, y]) => [<circle key={x} cx={x} cy={y} r="19" className="stroke" style={{ stroke: M, strokeWidth: 4 }} />, C(x, y, 3, S)]), L("M26 66L42 40H66L74 66M42 40L50 66H26M50 66L66 40M66 40L63 28H74M42 40L39 31", S, 4), R(31, 28, 16, 4, M, 2)],
  bird: () => [P("M8 40C28 34 42 40 52 54C60 36 76 28 92 30L82 40C80 66 62 82 36 78C48 72 50 66 46 60C36 46 22 42 8 40Z"), P("M34 46C38 26 52 14 70 10C68 28 62 42 52 54C48 48 42 46 34 46Z", S), C(82, 35, 1.8, G)],
  book: () => [P("M50 26C36 14 20 14 6 20V82C20 76 36 76 50 88Z"), P("M50 26C64 14 80 14 94 20V82C80 76 64 76 50 88Z", S), ...[34, 46, 58].map((y) => L(`M14 ${y - 2}C24 ${y - 5} 34 ${y - 4} 43 ${y + 2}`, G, 1.8))],
  letter: () => [R(8, 24, 84, 56, M, 2), P("M8 26L50 58L92 26L92 24H8Z", S), L("M8 80L38 50M92 80L62 50", G, 1.6), C(50, 56, 6, G)],
  cup: () => [P("M14 38H74C74 66 66 84 44 84S14 66 14 38Z"), P("M73 44C90 42 92 66 67 68L69 62C82 60 80 49 73 51Z"), R(8, 88, 72, 4, S), L("M32 30C26 22 38 18 32 8M48 30C42 22 54 18 48 8M62 30C56 22 68 18 62 8", S, 2.4), P("M14 38H74L73 45H15Z", S)],
  "cooking pot": () => [P("M12 44H88V62C88 80 76 90 50 90S12 80 12 62Z"), R(6, 38, 88, 7, S, 3), P("M22 36C28 24 72 24 78 36Z"), C(50, 21, 4.5, S), R(0, 50, 12, 6), R(88, 50, 12, 6), L("M24 60C26 74 34 80 44 82", G)],
  hands: () => [P("M48 92C28 88 12 72 8 52C12 48 17 50 20 56L28 66C20 48 18 32 22 22C27 20 30 24 31 30L36 50C34 36 35 22 39 14C44 14 46 18 46 26L48 60Z"), P("M52 92C72 88 88 72 92 52C88 48 83 50 80 56L72 66C80 48 82 32 78 22C73 20 70 24 69 30L64 50C66 36 65 22 61 14C56 14 54 18 54 26L52 60Z", S)],
  umbrella: () => [P("M6 52C8 26 26 10 50 10S92 26 94 52C86 44 74 44 67 52C62 44 56 44 50 52C44 44 38 44 33 52C26 44 14 44 6 52Z"), P("M50 10C38 20 34 34 33 52C38 44 44 44 50 52C56 44 62 44 67 52C66 34 62 20 50 10Z", S), L("M50 50V82C50 94 34 94 34 83", M, 3.4)],
  cloud: () => [P("M24 62C6 62 4 38 22 36C24 16 52 10 60 28C78 20 94 36 86 50C84 58 78 62 72 62Z"), ...[24, 40, 56, 72].map((x, i) => L(`M${x} ${70 + (i % 2) * 5}L${x - 6} ${84 + (i % 2) * 7}`, S, 3.4))],
  firework: () => [...turn(12, (i) => L(`M50 ${i % 2 ? 38 : 40}V${i % 2 ? 16 : 7}`, i % 2 ? S : M, 2.8)), ...turn(12, (i) => C(50, i % 2 ? 11 : 3.5, i % 2 ? 1.6 : 2.4, i % 2 ? M : S)), ...turn(8, () => C(50, 41, 1.7, S)), C(50, 50, 4.5)],
  drum: () => [P("M14 26V74C14 84 30 92 50 92S86 84 86 74V26Z"), <ellipse key="t" cx="50" cy="26" rx="36" ry="13" fill={S} />, L("M14 40L26 86L38 41L50 91L62 41L74 86L86 40", G, 2.2)],
  chair: () => [R(24, 8, 7, 86), R(24, 8, 40, 7), R(57, 8, 7, 46), R(31, 21, 26, 5, S), R(31, 32, 26, 5, S), P("M24 50H72L80 60H24Z", S), R(73, 58, 7, 36)],
  key: () => [<path key="k" fillRule="evenodd" d="M30 8A24 24 0 1 1 30 56A24 24 0 1 1 30 8ZM30 20A12 12 0 1 0 30 44A12 12 0 1 0 30 20Z" fill={M} transform="rotate(-8 30 32)" />, P("M42 46L50 40L94 84L88 92L80 84L74 90L66 82L72 76L66 70L60 76L54 70L58 63Z", S)],
  clock: () => [C(50, 50, 43), C(50, 50, 35, S), ...turn(12, (i) => R(49, 17, 2, i % 3 ? 4 : 8, G)), L("M50 50V27M50 50L66 60", M, 3.6), C(50, 50, 3.6)],
  bangles: () => [[38, 40, 28, M, 6], [58, 52, 28, S, 5], [46, 64, 28, M, 3]].map(([x, y, r, c, w]) => <circle key={y} cx={x} cy={y} r={r} className="stroke" style={{ stroke: c, strokeWidth: w }} />),
  swing: () => [R(6, 8, 88, 5), L("M30 13L40 72M70 13L80 72", S, 2.4), P("M34 70L86 70L86 77L34 77Z"), P("M8 13H14L10 94H2Z"), P("M86 13H92L98 94H90Z")],
  star: () => [P("M50 4L61 37L96 38L68 59L78 93L50 73L22 93L32 59L4 38L39 37Z"), P("M50 4L61 37L50 50Z", S), P("M96 38L68 59L50 50Z", S), P("M78 93L50 73L50 50Z", S), P("M22 93L32 59L50 50Z", S), P("M4 38L39 37L50 50Z", S)],
};

export function ObjectArt({ kind, drawing, crop, w, h }) {
  // "close" lets the object run off the edges, but never so far that nobody can tell what it is.
  const size = { whole: 108, close: 86, "very close": 70 }[crop] ?? 108, ratio = Math.max(w / h, h / w);
  const side = ratio > 1.7 ? Math.min(size, 84) : size, start = 50 - side / 2;
  const shapes = OBJECT[kind]();
  return (
    <svg className="art" viewBox={`${start} ${start} ${side} ${side}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      {drawing === "print" && <g className="flat" transform="translate(3 2.4)">{shapes}</g>}
      <g className={drawing === "solid" ? undefined : "line"}>{shapes}</g>
    </svg>
  );
}

// The same words always give the same picture, and different words a different one.
function dice(text) {
  let n = [...text].reduce((a, c) => Math.imul(a ^ c.codePointAt(0), 16777619), 2166136261) >>> 0;
  return () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296);
}
const range = (n) => Array.from({ length: Math.max(0, Math.round(n)) }, (_, i) => i);
const wave = (y, w, size, up) => { let d = `M${-size} ${y}`; for (let x = -size; x < w + size; x += size) d += `q${size / 4} ${-up} ${size / 2} 0t${size / 2} 0`; return d; };

const FIELD = {
  rays: (w, h, n) => { const x = w * 0.5, y = h, r = w + h, k = 6 + n * 2;
    return range(k).map((i) => { const a = Math.PI * (1 + i / k), b = Math.PI * (1 + (i + 0.5) / k); return P(`M${x} ${y}L${x + r * Math.cos(a)} ${y + r * Math.sin(a)}L${x + r * Math.cos(b)} ${y + r * Math.sin(b)}Z`, i % 4 === 2 ? S : M, i); }); },
  rings: (w, h, n, r) => { const x = w * (0.25 + r() * 0.5), y = h * (0.3 + r() * 0.4), most = Math.hypot(w, h) * 0.8, k = 4 + n;
    return range(k).map((i) => <circle key={i} cx={x} cy={y} r={(most * (i + 0.4)) / k} className="stroke" style={{ stroke: i % 3 === 1 ? S : M, strokeWidth: most / k / 3.2 }} />); },
  rain: (w, h, n, r) => range(n * 9 * Math.max(1, (w * h) / 9000)).map((i) => { const x = r() * w * 1.2, y = r() * h, l = 5 + r() * 12; return <path key={i} d={`M${x} ${y}l${-l * 0.32} ${l}`} className="stroke" style={{ stroke: r() < 0.2 ? S : M, strokeWidth: 0.7 + r() * 0.9 }} />; }),
  waves: (w, h, n) => { const k = 3 + n; return range(k).map((i) => <path key={i} d={wave(((i + 0.7) * h) / k, w, 26, (h / k) * 0.6)} className="stroke" style={{ stroke: i % 4 === 1 ? S : M, strokeWidth: Math.min(4, h / k / 3) }} />); },
  dots: (w, h, n, r) => { const g = 26 - n * 1.7, odd = Math.floor(r() * 40) + 6; let i = 0; const out = [];
    for (let y = g / 2; y < h + g; y += g) for (let x = g / 2; x < w + g; x += g) out.push(C(x, y, g * (0.12 + 0.26 * (y / h)), ++i % odd === 0 ? S : M)); return out; },
  scatter: (w, h, n, r) => range(n * 10 * Math.max(1, (w * h) / 9000)).map((i) => C(r() * w, h * (1 - r() ** 1.7), 0.7 + r() ** 3 * 5.5, r() < 0.25 ? S : M)),
  stripes: (w, h, n, r) => { let x = 0, i = 0; const out = []; while (x < w) { const s = (3 + r() * 14) * (1.5 - n / 10); out.push(R(x, 0, s, h, i++ % 4 === 2 ? S : M)); x += s + (3 + r() * 9) * (1.5 - n / 10); } return out; },
  steps: (w, h, n) => { const k = 3 + n; return range(k).map((i) => R((i * w) / k, h - ((i + 1) * h * 0.92) / k, w / k + 0.3, h, i % 3 === 1 ? S : M)); },
  arches: (w, h, n) => { const k = Math.max(1, Math.round(w / (64 - n * 3))), s = w / k; return range(k).flatMap((i) => [0.46, 0.34, 0.22, 0.1].map((q, j) => { const x = s * (i + 0.5), a = s * q; return P(`M${x - a} ${h}V${Math.max(a, h * 0.12) + (0.46 - q) * s}A${a} ${a} 0 0 1 ${x + a} ${Math.max(a, h * 0.12) + (0.46 - q) * s}V${h}Z`, [M, G, S, G][j], `${i}${j}`); })); },
  grid: (w, h, n, r) => { const g = 30 - n * 1.8, out = []; for (let y = 0; y < h; y += g) for (let x = 0; x < w; x += g) { const v = r(); if (v < 0.62) out.push(R(x + 1, y + 1, g - 2, g - 2, v < 0.14 ? S : M)); } return out; },
  sun: (w, h, n) => { const s = Math.min(w, h), x = w / 2, y = h * 0.52, a = s * 0.33; return [C(x, y, a), ...range(3 + n * 0.6).map((i) => R(0, y + a * (0.1 + i * 0.17), w, a * (0.02 + i * 0.012), G)), R(0, y + a * 1.12, w, h, S)]; },
  hills: (w, h, n, r) => range(2 + n / 3).map((i, _, all) => { const y = h * (0.32 + (0.6 * i) / all.length), a = h * (0.1 + r() * 0.16), c = w * (0.2 + r() * 0.5); return P(`M0 ${y + a * 0.4}Q${c} ${y - a * 1.6} ${w * 0.72} ${y + a * 0.3}T${w} ${y}V${h}H0Z`, [M, S, G][i % 3] === G ? M : [M, S][i % 2], i); }),
  windows: (w, h, n, r) => { const k = Math.max(2, Math.round((w / 100) * (2 + n / 2))), s = w / k, out = []; for (let y = s * 0.2; y < h; y += s * 1.3) for (let i = 0; i < k; i++) out.push(R(i * s + s * 0.2, y, s * 0.6, s * 0.9, r() < 0.22 ? S : M)); return out; },
  petals: (w, h, n) => { const g = 44 - n * 2.4, out = []; let j = 0; for (let y = 0; y < h + g; y += g, j++) for (let x = 0, i = 0; x < w + g; x += g, i++) out.push(P(`M${x} ${y}Q${x + g * 0.7} ${y + g * 0.3} ${x + g} ${y + g}Q${x + g * 0.3} ${y + g * 0.7} ${x} ${y}Z`, (i + j) % 3 ? M : S, `${i}a${j}`), P(`M${x + g} ${y}Q${x + g * 0.7} ${y + g * 0.7} ${x} ${y + g}Q${x + g * 0.3} ${y + g * 0.3} ${x + g} ${y}Z`, (i + j) % 3 ? M : S, `${i}b${j}`)); return out; },
  threads: (w, h, n, r) => range(4 + n * 2).map((i) => { const y = r() * h; return <path key={i} d={`M-5 ${h * 0.5}C${w * 0.3} ${y} ${w * 0.6} ${h - y} ${w + 5} ${r() * h}`} className="stroke" style={{ stroke: i % 4 === 0 ? S : M, strokeWidth: 0.9 }} />; }),
  confetti: (w, h, n, r) => range(n * 7 * Math.max(1, (w * h) / 9000)).map((i) => { const x = r() * w, y = r() * h; return <rect key={i} x={x} y={y} width={2 + r() * 4} height={1.4 + r() * 5} fill={r() < 0.35 ? S : M} transform={`rotate(${r() * 180} ${x} ${y})`} />; }),
};

export function FieldArt({ kind, amount, seed, w, h, crop }) {
  const zoom = { whole: 1, close: 0.7, "very close": 0.45 }[crop] ?? 1, W = 100 * w * zoom * 1.4, H = 100 * h * zoom * 1.4;
  const n = Math.min(10, Math.max(1, Number(amount) || 5));
  return <svg className="art" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">{FIELD[kind](W, H, n, dice(seed + kind))}</svg>;
}
