import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { along, below, ease, FRAME, growth, handAt, MOVES, raise, RISE, TOTAL, type ArmMove, type Move } from './choreography';
import type { Person } from './loadCrowd';
import { crowdMaterial } from './material';

/** Reference units per head height. */
const HEAD = 90;
const DISTANCE = 46;
const UP = new THREE.Vector3(0, 1, 0);
const FRONT = new THREE.Vector3(0, 0, 1);

export interface Layout { width: number; height: number; /** Size of the reference frame on screen, in px of height. */ unit: number }
export interface CrowdScene {
  resize(layout: Layout): void;
  /** Draws the moment `now` seconds after the entrance began. */
  renderAt(now: number): void;
  /** Lowers the resolution one step, for a GPU that cannot keep up. */
  soften(): void;
  dispose(): void;
}

interface Limb { move: ArmMove; side: -1 | 1; shoulder: THREE.Vector3; dir: THREE.Vector3; across: THREE.Vector3; upper: number; fore: number; bones: THREE.Bone[] }
interface Actor { index: number; move: Move; person: Person; root: THREE.Group; bones: THREE.Bone[]; arms: Limb[]; phase: number }

export function createCrowdScene(canvas: HTMLCanvasElement, people: Person[], still: boolean): CrowdScene {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setClearAlpha(0);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04);
  scene.environment = env.texture;
  scene.environmentIntensity = 0.3;
  const key = new THREE.DirectionalLight('#ffeed6', 2.5);
  key.position.set(-7, 17, 20);
  key.target.position.set(0, 5, 0);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 1536);
  Object.assign(key.shadow.camera, { left: -13, right: 13, top: 8.5, bottom: -7, near: 4, far: 46 });
  key.shadow.radius = 5;
  key.shadow.intensity = 0.72;
  key.shadow.normalBias = 0.03;
  const rimL = new THREE.DirectionalLight('#d9ffc9', 1.5), rimR = new THREE.DirectionalLight('#ffe2b0', 1.7);
  rimL.position.set(-10, 7, -7); rimR.position.set(11, 8, -7);
  scene.add(key, key.target, rimL, rimR, new THREE.HemisphereLight('#f4ffe9', '#4c5f38', 0.75));
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 6, DISTANCE);

  const material = crowdMaterial();
  const actors: Actor[] = people.map((person) => {
    const index = MOVES.findIndex((m) => m.id === person.id), move = MOVES[index]!;
    const J = person.joints, root = new THREE.Group(), bones = J.map(() => new THREE.Bone());
    // Bones sit flat under the root so poses can be set directly; only fingers follow their hand.
    bones.forEach((b, i) => {
      const f = i >= 5 ? (i - 5) % 7 : -1;
      const parent = f === 3 || f === 5 ? i - (f - 2) : f === 4 || f === 6 ? i - 1 : i === 3 || i === 4 ? 2 : -1;
      b.position.copy(J[i]!);
      if (parent >= 0) { b.position.sub(J[parent]!); bones[parent]!.add(b); } else root.add(b);
    });
    const mesh = new THREE.SkinnedMesh(person.geometry, material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    root.add(mesh);
    root.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(bones), new THREE.Matrix4());
    scene.add(root);
    const arms = person.id === 'dog' ? [] : ([-1, 1] as const).map((side, i): Limb => {
      const b = 5 + i * 7, dir = J[b + 1]!.clone().sub(J[b]!);
      return { move: move.arms[i]!, side, shoulder: J[b]!, upper: dir.length(), fore: J[b + 2]!.distanceTo(J[b + 1]!), dir: dir.normalize(), across: dir.clone().cross(FRONT), bones: bones.slice(b, b + 7) };
    });
    return { index, move, person, root, bones, arms, phase: index * 2.399 };
  });

  const T = new THREE.Vector3(), S = new THREE.Vector3(), W = new THREE.Vector3(), E = new THREE.Vector3(), D = new THREE.Vector3(), H = new THREE.Vector3(), P = new THREE.Vector3();
  const q = new THREE.Quaternion();

  function poseArm(a: Actor, arm: Limb, clip: number, now: number, size: number, alive: number) {
    const { move, side, bones } = arm;
    const [fx, fy] = along(a.move.face, clip), [hx, hy] = handAt(move, a.move.face, clip);
    const up = raise(move, clip), sway = alive * (move.wave ?? 1) * up, ph = a.phase + side;
    T.set((hx - fx) / size + sway * 0.06 * Math.sin(now * 2.6 + ph), -(hy - fy) / size + sway * 0.045 * Math.sin(now * 5.2 + ph * 1.7), THREE.MathUtils.lerp(move.front?.[0] ?? 0.05, move.front?.[1] ?? 0.05, up));
    // Hands travel in an arc, out and around, not straight through the face.
    const arc = Math.sin(Math.PI * THREE.MathUtils.clamp(up, 0, 1)) * Math.min(1, Math.abs(up - 1) * 9);
    T.x += side * (move.arc ?? 0.5) * arc; T.z += 0.28 * arc;
    S.copy(arm.shoulder);
    const high = THREE.MathUtils.smoothstep(T.y, S.y, S.y + 1.2);
    S.y += 0.13 * high; S.x -= side * 0.03 * high;
    D.copy(T).sub(S).normalize();
    H.copy(D).addScaledVector(UP, 0.55 * high).normalize();
    W.copy(T).addScaledVector(H, -0.2);
    D.copy(W).sub(S);
    const reach = arm.upper + arm.fore, far = D.length(), stretch = THREE.MathUtils.clamp(far / (reach * 0.985), 1, 1.13);
    const l1 = arm.upper * stretch, l2 = arm.fore * stretch, d = THREE.MathUtils.clamp(far, Math.abs(l1 - l2) + 0.12, (l1 + l2) * 0.9985);
    D.normalize();
    W.copy(S).addScaledVector(D, d);
    const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    P.set(side * (move.low ? 0.25 : 1), move.low ? -1 : -0.35 + 0.25 * high, -0.25 * (1 - high));
    P.addScaledVector(D, -P.dot(D)).normalize();
    E.copy(S).addScaledVector(D, x).addScaledVector(P, h);
    bones[0]!.position.copy(S); bones[0]!.quaternion.setFromUnitVectors(arm.dir, D.copy(E).sub(S).normalize());
    bones[1]!.position.copy(E); bones[1]!.quaternion.setFromUnitVectors(arm.dir, D.copy(W).sub(E).normalize());
    bones[2]!.position.copy(W);
    H.lerp(D, 0.5).normalize();
    bones[2]!.quaternion.setFromUnitVectors(arm.dir, H);
    q.setFromAxisAngle(FRONT, sway * 0.2 * Math.sin(now * 5.2 + ph));
    bones[2]!.quaternion.premultiply(q);
    const curl = (shape: string | undefined, finger: 'index' | 'rest') => (shape === 'fist' || (shape === 'point' && finger === 'rest') ? 1 : 0.06);
    const o = ease((up - 0.25) / 0.5);
    for (const [n, finger] of [[3, 'index'], [5, 'rest']] as const) {
      const c = THREE.MathUtils.lerp(curl(move.shape, finger), curl(move.then, finger), o);
      bones[n]!.quaternion.setFromAxisAngle(arm.across, c * 1.45);
      bones[n + 1]!.quaternion.setFromAxisAngle(arm.across, c * 1.75);
    }
  }

  let sharp = Math.min(devicePixelRatio, 1.75), frames = 0;
  let layout: Layout = { width: 1, height: 1, unit: 1 };
  function renderAt(now: number) {
    const clip = Math.max(0, now - RISE), g = growth(clip), alive = still ? 0 : 1;
    for (const a of actors) {
      const { move, bones, person, phase } = a, J = person.joints;
      const [x, y] = along(move.face, clip), z = move.depth;
      const near = (DISTANCE - z) / DISTANCE; // keeps everyone where the clip has them, whatever their row
      const hop = alive * 7 * Math.sin(Math.PI * THREE.MathUtils.clamp((clip - 0.25 - 0.02 * (a.index % 7)) / 0.7, 0, 1));
      const drop = below(a.index, move.depth, now) - hop;
      const px = (x - FRAME.width / 2) / HEAD, py = (FRAME.height - y - drop) / HEAD;
      a.root.position.set(px * near, camera.position.y + (py - camera.position.y) * near, z);
      a.root.scale.setScalar(person.k * g * near);
      const size = person.k * g * HEAD, u = ease(clip / 1.3);
      const breath = alive * Math.sin(now * 1.7 + phase), lean = alive * 0.02 * Math.sin(now * 0.9 + phase);
      bones[1]!.position.set(J[1]!.x, J[1]!.y + 0.008 * breath, J[1]!.z);
      bones[1]!.scale.set(1, 1, 1 + 0.02 * breath);
      bones[2]!.rotation.set(
        -0.05 * u + alive * (0.03 * Math.sin(now * 1.3 + phase) - 0.03 * Math.sin(now * 5.2 + phase) * u * 0.4),
        THREE.MathUtils.lerp(move.turn?.[0] ?? 0, move.turn?.[1] ?? 0, u) + alive * 0.09 * Math.sin(now * 0.55 + phase),
        -THREE.MathUtils.lerp(move.tilt?.[0] ?? 0, move.tilt?.[1] ?? 0, u) + lean * 1.5, 'YXZ');
      const beat = (now + phase * 1.31) % (3.1 + (a.index % 5) * 0.5);
      if (person.id !== 'dog') {
        bones[3]!.rotation.x = alive * 1.02 * Math.sin(Math.PI * THREE.MathUtils.clamp(beat / 0.17, 0, 1));
        bones[4]!.rotation.x = 0.02 + alive * 0.05 * Math.sin(now * 3.1 + phase * 2) * Math.sin(now * 0.8 + phase);
      }
      for (const arm of a.arms) poseArm(a, arm, clip, now, size, alive);
    }
    // Once people only sway, their shadows can lag a little.
    renderer.shadowMap.autoUpdate = still || now < TOTAL || frames++ % 3 === 0;
    renderer.render(scene, camera);
  }

  const scene3d: CrowdScene = {
    renderAt,
    soften() {
      if (sharp <= 0.8) return;
      sharp = Math.max(0.8, sharp * 0.8);
      scene3d.resize(layout);
    },
    resize(next) {
      layout = next;
      renderer.setPixelRatio(sharp);
      renderer.setSize(layout.width, layout.height, false);
      // The frame's bottom edge stays on the canvas's bottom edge at any shape.
      const n = 1, perPx = (FRAME.height / HEAD / layout.unit) * (n / DISTANCE), halfW = (layout.width / 2) * perPx, low = -camera.position.y * (n / DISTANCE);
      camera.projectionMatrix.makePerspective(-halfW, halfW, low + layout.height * perPx, low, n, 80);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    },
    dispose() {
      for (const a of actors) a.person.geometry.dispose();
      scene.traverse((o) => { if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose(); });
      key.shadow.map?.dispose();
      material.dispose(); env.dispose(); room.dispose(); pmrem.dispose(); renderer.dispose(); renderer.forceContextLoss();
    },
  };
  return scene3d;
}
