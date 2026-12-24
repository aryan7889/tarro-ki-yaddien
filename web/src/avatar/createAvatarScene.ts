import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { AssistantState } from '../state/types.ts';
import { createBackdrop } from './backdrop';
import { createCharacter, type Pose } from './character';
import { token } from '../styles/token';

export interface AvatarScene {
  setState(state: AssistantState): void;
  resize(width: number, height: number): void;
  dispose(): void;
}

interface Target {
  pose: Omit<Pose, 'breath' | 'mouth'>;
  energy: number; flow: number; think: number; ring: number;
}

// yaw < 0 turns towards the transcript, which sits to the host's right on screen left.
const TARGETS: Record<AssistantState, Target> = {
  idle: {
    pose: { yaw: -0.08, pitch: 0.02, roll: 0.0, gazeX: 0, gazeY: 0, lids: 0.86, browL: 0, browR: 0, smile: 0.75 },
    energy: 0.35, flow: 0, think: 0, ring: 0.42,
  },
  listening: {
    pose: { yaw: -0.3, pitch: 0.05, roll: 0.075, gazeX: -0.16, gazeY: -0.03, lids: 1.05, browL: 0.55, browR: 0.55, smile: 0.7 },
    energy: 0.68, flow: 1, think: 0, ring: 0.8,
  },
  processing: {
    pose: { yaw: 0.14, pitch: -0.09, roll: -0.07, gazeX: 0.26, gazeY: 0.26, lids: 1.0, browL: 0.95, browR: 0.1, smile: 0.25 },
    energy: 0.5, flow: 0, think: 1, ring: 1,
  },
  speaking: {
    pose: { yaw: -0.1, pitch: 0.0, roll: -0.02, gazeX: -0.02, gazeY: 0, lids: 1.0, browL: 0.35, browR: 0.35, smile: 0.9 },
    energy: 1, flow: -1, think: 0, ring: 1,
  },
};

export function createAvatarScene(canvas: HTMLCanvasElement, getLevel: () => number, reducedMotion: boolean): AvatarScene {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04);
  scene.environment = env.texture;
  scene.environmentIntensity = 0.28;

  const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 40);

  const key = new THREE.DirectionalLight('#ffe6d0', 2.5);
  key.position.set(-1.9, 2.5, 4.8);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -2.2, right: 2.2, top: 2.2, bottom: -2.8, near: 1, far: 12 });
  key.shadow.radius = 9;
  key.shadow.intensity = 0.62;
  key.shadow.normalBias = 0.025;
  const rimR = new THREE.DirectionalLight(token('--amber'), 4.2);
  rimR.position.set(3.4, 1.4, -2.2);
  const rimL = new THREE.DirectionalLight(token('--mist'), 3);
  rimL.position.set(-3.6, 1.8, -2.4);
  const fill = new THREE.HemisphereLight(token('--ivory'), token('--slate'), 1.0);
  scene.add(key, rimR, rimL, fill);

  const character = createCharacter();
  const backdrop = createBackdrop();
  scene.add(backdrop.disc, backdrop.dust, character.root);

  let target = TARGETS.idle;
  let state: AssistantState = 'idle';
  const now = structuredClone(TARGETS.idle);
  let level = 0;
  let mouth = 0;
  let nextBlink = 3.5;
  let blink = 0;
  let last = 0;
  let t = 0;
  let frame = 0;
  let visible = true;
  let slow = 0;

  const poseKeys = Object.keys(now.pose) as (keyof Target['pose'])[];

  function tick(ms: number) {
    frame = requestAnimationFrame(tick);
    if (!visible) { last = ms; return; }
    const dt = Math.min(0.05, (ms - last) / 1000 || 0.016);
    // On a struggling GPU, trade sharpness for smooth motion.
    slow = dt > 0.034 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 45 && renderer.getPixelRatio() > 0.8) {
      renderer.setPixelRatio(Math.max(0.8, renderer.getPixelRatio() * 0.75));
      slow = 0;
    }
    last = ms;
    t += dt;
    const ease = 1 - Math.exp(-dt * 4.2);
    for (const k of poseKeys) now.pose[k] += (target.pose[k] - now.pose[k]) * ease;
    for (const k of ['energy', 'flow', 'think', 'ring'] as const) now[k] += (target[k] - now[k]) * ease;
    const heard = getLevel();
    level += (heard - level) * (1 - Math.exp(-dt * 14));
    const wantMouth = state === 'speaking' ? Math.min(1, heard * 1.05) : 0;
    mouth += (wantMouth - mouth) * (1 - Math.exp(-dt * 20));

    const live = reducedMotion ? 0 : 1;
    if (live && t > nextBlink) { blink = 1; nextBlink = t + 2.6 + ((Math.sin(t * 91.7) + 1) / 2) * 3.4; }
    blink = Math.max(0, blink - dt * 6.5);
    const shut = Math.sin(Math.PI * blink);
    const p = now.pose;
    const nod = state === 'listening' ? level * 0.05 : state === 'speaking' ? level * 0.06 : 0;
    character.apply({
      ...p,
      yaw: p.yaw + live * (Math.sin(t * 0.43) * 0.035 + Math.sin(t * 1.7) * 0.012 * now.energy),
      pitch: p.pitch + live * (Math.sin(t * 0.61 + 1) * 0.016 + nod),
      roll: p.roll + live * Math.sin(t * 0.37 + 2) * 0.014,
      gazeX: p.gazeX + live * Math.sin(Math.floor(t * 0.7) * 12.9) * 0.035,
      lids: p.lids * (1 - shut),
      mouth,
      breath: live * Math.sin(t * 1.5),
    });

    const clock = reducedMotion ? 0 : t;
    const b = backdrop.uniforms;
    b.uTime.value = clock;
    b.uLevel.value = live * level;
    b.uEnergy.value = now.energy;
    b.uFlow.value = live * now.flow;
    b.uThink.value = now.think;
    backdrop.dustUniforms.uGlow.value = 0.35 + 0.4 * now.energy;
    backdrop.updateDust(clock, now.think * live);
    character.ring.uniforms.uTime!.value = clock;
    character.ring.uniforms.uGlow!.value = now.ring * (0.8 + 0.35 * level);
    character.ring.uniforms.uChase!.value = now.think;
    renderer.render(scene, camera);
  }

  const observer = new IntersectionObserver((entries) => { visible = entries.at(-1)!.isIntersecting; });
  observer.observe(canvas);
  frame = requestAnimationFrame(tick);

  return {
    setState(next) { state = next; target = TARGETS[next]; },
    resize(width, height) {
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      // Fit by height, but never let the disc spill out of a narrow frame.
      const tall = 3.95, wide = 3.75;
      const dist = Math.max(tall, wide / camera.aspect) / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      camera.position.set(0, -0.18, dist);
      camera.lookAt(0, -0.18, 0);
      camera.updateProjectionMatrix();
      backdrop.dustUniforms.uScale.value = height * renderer.getPixelRatio() * 0.085;
      renderer.render(scene, camera); // resizing clears the canvas
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
          o.geometry.dispose();
          for (const m of [o.material].flat() as THREE.Material[]) {
            if ('bumpMap' in m) (m.bumpMap as THREE.Texture | null)?.dispose();
            m.dispose();
          }
        }
      });
      room.dispose();
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}
