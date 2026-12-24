/**
 * The crowd's movement, read off the reference clip.
 *
 * Every point is [x, y] in reference units: the 5 second clip's frame is 1728 x 1080, with the
 * origin at its top left. `start` is the clip's first frame, `mid` is 1.45 s in, `end` is its last.
 * Everything here is a pure function of time.
 */
export type P = [x: number, y: number];
type Keys = [start: P, mid: P, end: P];

export const FRAME = { width: 1728, height: 1080 };
/** Seconds the crowd takes to come up from below before the clip's own movement starts. */
export const RISE = 1.15;
export const CLIP = 5;
export const TOTAL = RISE + CLIP;
const MID = 1.45;

export interface ArmMove {
  hand: Keys;
  /** How far the hand sits in front of the body, in head heights: start, then raised. */
  front?: [number, number];
  /** Hand shape at the start. Hands open as they go up. */
  shape?: 'open' | 'point' | 'fist';
  /** Hand shape once raised, open by default. */
  then?: 'open' | 'fist';
  /** Bends the elbow downwards, for a hand held up beside the chest. */
  low?: boolean;
  /** Seconds after the clip starts that the arm begins to move. */
  at?: number;
  /** How wide the hand swings out on its way up. */
  arc?: number;
  /** 0 keeps the arm still once raised. */
  wave?: number;
}
export interface Move {
  id: string;
  /** Rows from the back (negative) to the front. */
  depth: number;
  face: Keys;
  tilt?: [number, number];
  turn?: [number, number];
  arms: [ArmMove, ArmMove];
}

// The three stills were read at three crops of the frame; these put them on one scale.
const s = (x: number, y: number): P => [x, y + 540];
const m = (x: number, y: number): P => [x, y + 360];
const k = (a: P, b: P, c: P): Keys => [s(...a), m(...b), m(...c)];
/** An arm that hangs, or stays behind a neighbour, moving with its owner. */
const rest = (face: Keys, dx: number, dy: number, front = 0): ArmMove => ({
  hand: face.map(([x, y], i) => [x + dx * GROW[i]!, y + dy * GROW[i]!]) as Keys, front: [front, front], shape: 'open', wave: 0,
});
/** How large the group is at each still, against its first frame. */
export const GROW = [1, 1.045, 1.187] as const;

const F = {
  plaid: k([290, 180], [212, 275], [75, 205]), afro: k([362, 235], [300, 320], [180, 255]), dungarees: k([462, 205], [405, 310], [325, 255]),
  bluehat: k([572, 235], [525, 345], [450, 290]), turban: k([700, 205], [650, 305], [595, 250]), greycap: k([767, 208], [728, 315], [695, 270]),
  curls: k([880, 230], [848, 335], [825, 280]), tall: k([1002, 180], [978, 285], [970, 225]), auburn: k([1112, 255], [1087, 365], [1087, 312]),
  red: k([1183, 180], [1152, 285], [1170, 232]), cardigan: k([1275, 215], [1257, 325], [1293, 270]), greenplaid: k([1375, 175], [1350, 280], [1395, 215]),
  bluedress: k([1500, 225], [1475, 335], [1523, 285]), kidpink: k([465, 445], [412, 545], [298, 520]), kidteal: k([755, 370], [718, 475], [672, 435]),
  kidyellow: k([862, 395], [838, 500], [815, 460]), greybeard: k([1192, 355], [1175, 455], [1205, 405]), strawhat: k([1318, 470], [1312, 565], [1385, 530]),
  dog: k([805, 480], [768, 575], [712, 535]),
};

export const MOVES: Move[] = [
  { id: 'plaid', depth: -0.5, face: F.plaid, tilt: [-0.12, -0.08], turn: [0.25, 0.2], arms: [{ hand: k([160, 95], [80, 160], [-62, 80]), wave: 1 }, rest(F.plaid, 82, 255)] },
  { id: 'afro', depth: 0.35, face: F.afro, tilt: [0.1, 0.02], turn: [0.1, 0.05], arms: [
    { hand: k([400, 345], [225, 205], [138, 108]), front: [0.5, 0.1], shape: 'fist', at: 0.2 }, { hand: k([325, 362], [325, 190], [255, 112]), front: [0.42, 0.1], shape: 'fist', at: 0.12 }] },
  { id: 'dungarees', depth: -0.55, face: F.dungarees, tilt: [0.08, 0.05], turn: [0.1, 0], arms: [{ hand: k([385, 120], [290, 200], [210, 104]), shape: 'point', at: 0.3 }, rest(F.dungarees, 62, 262)] },
  { id: 'bluehat', depth: -0.15, face: F.bluehat, tilt: [0.06, 0.04], turn: [0.15, 0.05], arms: [{ hand: k([510, 112], [440, 188], [380, 110]) }, { hand: k([612, 435], [586, 215], [527, 135]), at: 0.45 }] },
  { id: 'turban', depth: 0.2, face: F.turban, tilt: [-0.05, 0.03], turn: [-0.05, 0], arms: [
    { hand: k([628, 440], [590, 184], [568, 95]), at: 0.4 }, { hand: k([690, 312], [650, 184], [628, 100]), front: [0.5, 0.1], shape: 'point', at: 0.25 }] },
  { id: 'greycap', depth: -0.5, face: F.greycap, tilt: [0.03, 0.05], turn: [0, 0.05], arms: [rest(F.greycap, -66, 245), { hand: k([835, 262], [785, 215], [740, 158]), at: 0.5 }] },
  { id: 'curls', depth: 0, face: F.curls, tilt: [-0.22, -0.14], turn: [-0.15, 0.05], arms: [{ hand: k([818, 335], [788, 440], [752, 405]), front: [0.1, 0.1], shape: 'fist', then: 'fist', wave: 0 }, { hand: k([870, 145], [880, 210], [862, 130]), shape: 'fist', at: 0.35 }] },
  { id: 'tall', depth: 0.25, face: F.tall, turn: [0, 0], arms: [{ hand: k([910, 100], [895, 202], [890, 96]), shape: 'point', at: 0.7 }, { hand: k([1110, 82], [1055, 158], [1088, 100]), shape: 'point', at: 0.5 }] },
  { id: 'auburn', depth: 0.3, face: F.auburn, tilt: [0.1, 0.05], turn: [-0.1, 0], arms: [rest(F.auburn, -58, 222), rest(F.auburn, 58, 222)] },
  { id: 'red', depth: -0.45, face: F.red, tilt: [-0.03, 0], arms: [{ hand: k([1160, 330], [1088, 190], [1113, 135]), at: 0.35, arc: 0.1 }, { hand: k([1240, 105], [1210, 184], [1237, 116]), shape: 'point', at: 0.35 }] },
  { id: 'cardigan', depth: 0, face: F.cardigan, tilt: [-0.14, 0.06], turn: [-0.1, 0], arms: [rest(F.cardigan, -55, 245), { hand: k([1335, 340], [1315, 178], [1385, 108]), front: [0.1, 0.1], shape: 'fist', at: 0.3 }] },
  { id: 'greenplaid', depth: -0.5, face: F.greenplaid, tilt: [0.06, 0.08], turn: [-0.05, -0.1], arms: [{ hand: k([1295, 130], [1285, 216], [1322, 152]), shape: 'point', then: 'fist' }, { hand: k([1490, 95], [1440, 200], [1462, 140]) }] },
  { id: 'bluedress', depth: 0.1, face: F.bluedress, tilt: [-0.05, -0.02], turn: [-0.2, -0.05], arms: [{ hand: k([1452, 400], [1425, 184], [1475, 118]), at: 0.4 }, { hand: k([1530, 352], [1520, 218], [1583, 168]), front: [0.15, 0.1], shape: 'fist', at: 0.35 }] },
  { id: 'kidpink', depth: 1, face: F.kidpink, tilt: [0.05, 0], arms: [{ hand: k([440, 600], [335, 582], [208, 520]), at: 0.5 }, { hand: k([505, 600], [492, 582], [403, 520]), at: 0.5 }] },
  { id: 'kidteal', depth: 0.8, face: F.kidteal, tilt: [0.08, 0.05], turn: [0.15, 0.05], arms: [{ hand: k([752, 540], [705, 572], [630, 548]), front: [0.6, 0.35], at: 0.6, low: true }, { hand: k([842, 545], [798, 640], [748, 615]), front: [0.75, 0.75], shape: 'fist', then: 'fist', wave: 0 }] },
  { id: 'kidyellow', depth: 0.75, face: F.kidyellow, arms: [{ hand: k([806, 388], [787, 448], [750, 398]), shape: 'fist' }, { hand: k([938, 396], [912, 446], [918, 384]), shape: 'fist' }] },
  { id: 'greybeard', depth: 0.85, face: F.greybeard, arms: [{ hand: k([1222, 418], [1108, 442], [1130, 380]), front: [0.42, 0.25], shape: 'fist', at: 0.4 }, { hand: k([1162, 428], [1243, 442], [1284, 396]), front: [0.5, 0.25], shape: 'fist', at: 0.4 }] },
  { id: 'strawhat', depth: 1, face: F.strawhat, tilt: [-0.06, 0.05], arms: [{ hand: k([1280, 445], [1272, 538], [1333, 488]), front: [0.1, 0.1], shape: 'open', wave: 0 }, { hand: k([1354, 442], [1350, 532], [1443, 490]), front: [0.1, 0.1], shape: 'open', wave: 0 }] },
  { id: 'dog', depth: 1.25, face: F.dog, tilt: [0.06, -0.05], arms: [rest(F.dog, 0, 90), rest(F.dog, 0, 90)] },
];

/** Speech-bubble labels that ride above the crowd, as in the clip. */
export const LABELS: { text: string; icon: number; at: Keys; tilt: number }[] = [
  { text: 'New perspectives', icon: 0, at: k([182, 138], [105, 205], [-30, 105]), tilt: -8 },
  { text: 'Shared ideas', icon: 1, at: k([644, 82], [588, 172], [508, 88]), tilt: 5 },
  { text: 'Meaningful moments', icon: 2, at: k([1330, 72], [1314, 165], [1356, 94]), tilt: -6 },
  { text: 'Memories', icon: 3, at: k([1500, 118], [1495, 210], [1550, 143]), tilt: 9 },
];

const clamp = (v: number) => Math.min(1, Math.max(0, v));
export const ease = (v: number) => { const t = clamp(v); return t * t * (3 - 2 * t); };

/** Share of the first stretch covered over time, tracked frame by frame: quick off the mark, then easing. */
const LIFT: P[] = [[0, 0], [0.27, 0.33], [0.6, 0.61], [0.93, 0.76], [1.2, 0.89], [MID, 1]];
export function progress(t: number): [first: number, second: number] {
  if (t >= MID) return [1, clamp((t - MID) / (CLIP - MID))];
  let i = 0;
  while (i < LIFT.length - 2 && t > LIFT[i + 1]![0]) i++;
  const [a, b] = [LIFT[i]!, LIFT[i + 1]!];
  return [a[1] + (b[1] - a[1]) * clamp((t - a[0]) / (b[0] - a[0])), 0];
}
/** Position on a path at clip time t. The slow push glides to rest instead of stopping dead. */
export function along(keys: Keys, t: number): P {
  const [u, raw] = progress(t), v = settle(raw);
  return [0, 1].map((i) => keys[0][i]! + (keys[1][i]! - keys[0][i]!) * u + (keys[2][i]! - keys[1][i]!) * v) as P;
}
const settle = (v: number) => (v < 0.8 ? v * 1.111 : 1 - ((1 - v) / 0.2) ** 2 * 0.111);
export const growth = (t: number) => { const [u, v] = progress(t); return 1 + (GROW[1] - 1) * u + (GROW[2] - GROW[1]) * settle(v); };

/** 0 to 1, how far an arm has gone from its first pose to raised. Lands with a little overshoot. */
export function raise(arm: ArmMove, t: number): number {
  const v = clamp((t - (arm.at ?? 0.15)) / 0.85);
  return v >= 1 ? 1 : ease(v) + 0.09 * Math.sin(Math.PI * clamp((v - 0.55) / 0.45));
}
export function handAt(arm: ArmMove, face: Keys, t: number): P {
  const f = along(face, t), g = growth(t), r = raise(arm, t), [, v] = progress(t), w = settle(v);
  const off = (i: 0 | 1 | 2) => [0, 1].map((c) => (arm.hand[i][c]! - face[i][c]!) / GROW[i]) as P;
  const [a, b, c] = [off(0), off(1), off(2)];
  return [0, 1].map((i) => f[i]! + g * (a[i]! + (b[i]! - a[i]!) * r + (c[i]! - b[i]!) * w)) as P;
}
/** How far below its place someone still is during the entrance, in reference units. */
export function below(index: number, depth: number, now: number): number {
  const wait = 0.3 * (((index * 7) % 19) / 19) + 0.08 * (1 - depth);
  const v = clamp((now - wait) / (RISE - wait + 0.12));
  return 640 * (1 - v) ** 3;
}
