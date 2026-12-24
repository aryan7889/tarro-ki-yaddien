import * as THREE from 'three';
import { headGeometry, loft, scalpGeometry, sweep } from './shapes';
import { token } from '../styles/token';

/** Values the animation layer drives. All are eased before they get here. */
export interface Pose {
  yaw: number; pitch: number; roll: number;
  gazeX: number; gazeY: number;
  /** 0 closed, 1 relaxed, above 1 wide. */
  lids: number;
  browL: number; browR: number;
  smile: number;
  /** 0 closed, 1 fully open. */
  mouth: number;
  breath: number;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Fine woven bump, drawn once. */
function fabricBump() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const img = g.createImageData(128, 128);
  let seed = 7;
  for (let i = 0; i < 128 * 128; i++) {
    seed = (seed * 16807) % 2147483647;
    const x = i % 128, y = Math.floor(i / 128);
    const weave = 110 + 50 * Math.sin((x * Math.PI) / 4) * Math.sin((y * Math.PI) / 4);
    img.data.set([weave + (seed % 50), 0, 0, 255], i * 4);
    img.data[i * 4 + 1] = img.data[i * 4 + 2] = img.data[i * 4]!;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(4, 4);
  return t;
}

/** Light ring on the headphones. Its look is the AI state at a glance. */
function ringMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uGlow: { value: 0.4 }, uChase: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `
      varying vec2 vUv; uniform float uTime,uGlow,uChase;
      void main(){
        float head = fract(vUv.x - uTime*.55);
        float k = mix(1., pow(head,3.)*1.5+.08, uChase) * uGlow;
        vec3 c = mix(vec3(.30,.06,.02), vec3(1.,.40,.13), clamp(k,0.,1.));
        gl_FragColor = vec4(c + vec3(.35,.28,.18)*max(0.,k-.75), 1.);
      }`,
  });
}

export function createCharacter() {
  const root = new THREE.Group();
  const head = new THREE.Group();
  const NECK_Y = -0.72;
  head.position.y = NECK_Y;
  const skull = new THREE.Group();
  skull.position.y = -NECK_Y;
  head.add(skull);
  root.add(head);

  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, shadow = true) => {
    const o = new THREE.Mesh(g, m);
    o.castShadow = o.receiveShadow = shadow;
    parent.add(o);
    return o;
  };

  const skin = new THREE.MeshPhysicalMaterial({
    color: '#c98360', roughness: 0.52, sheen: 0.55, sheenColor: new THREE.Color('#ff7a4a'), sheenRoughness: 0.45,
    clearcoat: 0.08, clearcoatRoughness: 0.5,
  });
  const lid = skin.clone();
  lid.color.set('#bd7656');
  const hair = new THREE.MeshPhysicalMaterial({
    color: '#2c1810', roughness: 0.52, sheen: 0.6, sheenColor: new THREE.Color('#a4502c'), sheenRoughness: 0.35, side: THREE.DoubleSide,
  });
  const knit = new THREE.MeshPhysicalMaterial({
    color: '#e9ddcf', roughness: 0.92, bumpMap: fabricBump(), bumpScale: 1.2,
    sheen: 0.5, sheenColor: new THREE.Color('#ffe2c8'), sheenRoughness: 0.8, side: THREE.DoubleSide,
  });
  const shell = new THREE.MeshPhysicalMaterial({ color: '#1d1817', roughness: 0.34, clearcoat: 0.7, clearcoatRoughness: 0.25 });
  const pad = new THREE.MeshStandardMaterial({ color: '#110d0c', roughness: 0.85 });
  const ember = new THREE.MeshStandardMaterial({ color: token('--ember'), roughness: 0.5 });
  const ring = ringMaterial();

  // ---- head ------------------------------------------------------------
  mesh(headGeometry(), skin, skull);
  // A coarse copy, never drawn, keeps the hundreds of depth lookups quick.
  const probe = new THREE.Mesh(headGeometry(56, 42));
  const caster = new THREE.Raycaster();
  /** Depth of the skin at (x, y), for laying features on the face. */
  const faceZ = (x: number, y: number) => {
    caster.set(V(x, y, 3), V(0, 0, -1));
    return caster.intersectObject(probe)[0]?.point.z ?? 0.6;
  };

  // ---- eyes ------------------------------------------------------------
  const R = 0.2;
  const white = new THREE.MeshPhysicalMaterial({ color: '#fbf3ec', roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.06 });
  const irisMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05 });
  const black = new THREE.MeshPhysicalMaterial({ color: '#0a0505', roughness: 0.1, clearcoat: 1 });
  const glint = new THREE.MeshBasicMaterial({ color: '#fff6ea' });
  const lash = new THREE.MeshStandardMaterial({ color: '#1b0e0a', roughness: 0.7 });
  const irisGeo = new THREE.SphereGeometry(R * 1.012, 40, 14, 0, Math.PI * 2, 0, 0.64).rotateX(Math.PI / 2);
  {
    const p = irisGeo.attributes.position!;
    const col: number[] = [];
    const c = new THREE.Color();
    const inner = new THREE.Color('#c06a2c'), outer = new THREE.Color('#3a1608');
    for (let i = 0; i < p.count; i++) {
      const r = Math.hypot(p.getX(i), p.getY(i)) / (R * Math.sin(0.64));
      const lower = THREE.MathUtils.clamp(-p.getY(i) / R, 0, 1) * 0.7;
      c.copy(inner).multiplyScalar(0.75 + lower).lerp(outer, THREE.MathUtils.smoothstep(r, 0.55, 1));
      col.push(c.r, c.g, c.b);
    }
    irisGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  }
  const pupilGeo = new THREE.SphereGeometry(R * 1.022, 32, 8, 0, Math.PI * 2, 0, 0.33).rotateX(Math.PI / 2);
  const eyes = [-1, 1].map((s) => {
    const socket = new THREE.Group();
    socket.position.set(s * 0.305, 0.045, faceZ(s * 0.305, 0.045) - 0.135);
    socket.rotation.y = s * 0.14;
    skull.add(socket);
    const ball = new THREE.Group();
    socket.add(ball);
    mesh(new THREE.SphereGeometry(R, 40, 28), white, ball).castShadow = false;
    mesh(irisGeo, irisMat, ball, false);
    mesh(pupilGeo, black, ball, false);
    const g1 = mesh(new THREE.SphereGeometry(0.026, 14, 10), glint, socket, false);
    g1.position.set(-0.058, 0.072, R * 0.95);
    const g2 = mesh(new THREE.SphereGeometry(0.011, 10, 8), glint, socket, false);
    g2.position.set(0.05, -0.052, R * 0.985);
    const upper = new THREE.Group();
    socket.add(upper);
    mesh(new THREE.SphereGeometry(R * 1.075, 40, 18, 0, Math.PI * 2, 0, Math.PI / 2), lid, upper);
    const edge = mesh(
      sweep(
        Array.from({ length: 15 }, (_, i) => {
          const a = THREE.MathUtils.lerp(-1.25, 1.25, i / 14);
          const flick = Math.max(0, a * s - 0.8) * 0.06;
          return V(Math.sin(a) * R * 1.09, flick, Math.cos(a) * R * 1.09);
        }),
        { width: 0.013, depth: 0.016, taper: (t) => 0.35 + 0.65 * Math.sin(Math.PI * t) },
      ),
      lash, upper, false,
    );
    edge.renderOrder = 1;
    const lower = mesh(
      new THREE.SphereGeometry(R * 1.055, 40, 14, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), lid, socket, false,
    );
    return { ball, upper, lower, glints: [g1, g2], side: s };
  });

  // ---- brows -----------------------------------------------------------
  const brows = [-1, 1].map((s) => {
    const pts = [[0.13, 0.35], [0.25, 0.405], [0.38, 0.4], [0.5, 0.335]].map(([x, y]) =>
      V(s * x!, y!, faceZ(s * x!, y!) + 0.012),
    );
    const g = new THREE.Group();
    skull.add(g);
    mesh(sweep(pts, { width: 0.042, depth: 0.022, taper: (t) => (t < 0.15 ? 0.6 + t * 2.6 : 1 - 0.75 * ((t - 0.15) / 0.85) ** 1.6) }), hair, g, false);
    return g;
  });

  // ---- mouth: a small surface laid on the face and reshaped every frame ----
  const MU = 28, MV = 10;
  const mouthGeo = new THREE.PlaneGeometry(1, 1, MU, MV);
  const mouthMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uOpen: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `
      varying vec2 vUv; uniform float uOpen;
      void main(){
        float u = vUv.x*2.-1., v = 1.-vUv.y, k = max(0.,1.-u*u);
        float tall = .024*pow(k,.6) + uOpen*(.028*k + .17*pow(k,.62));
        float d = v*tall;
        float shown = smoothstep(.1,.22,uOpen);
        float w = fwidth(d)+.0008;
        float edge = (.010 + uOpen*.05)*(1.-.35*u*u);
        float teeth = shown * smoothstep(.005,.005+w,d) * (1.-smoothstep(edge-w,edge+w,d)) * (1.-smoothstep(.8,.86,abs(u)));
        vec2 q = vec2(u*1.35, (v-1.05)*1.9);
        float tongue = smoothstep(.2,.5,uOpen) * (1.-smoothstep(.72,.8,length(q)));
        vec3 c = mix(vec3(.17,.035,.03), vec3(.80,.33,.27), tongue);
        gl_FragColor = vec4(mix(c, vec3(1.,.95,.90)*(1.-.12*abs(u)), teeth), 1.);
      }`,
  });
  mesh(mouthGeo, mouthMat, skull, false).frustumCulled = false;
  const zs: number[][] = [];
  const GX = 24, GY = 18;
  for (let j = 0; j <= GY; j++) {
    zs.push(Array.from({ length: GX + 1 }, (_, i) => faceZ(-0.36 + (0.72 * i) / GX, -0.72 + (0.5 * j) / GY)));
  }
  const mouthZ = (x: number, y: number) => {
    const u = THREE.MathUtils.clamp(((x + 0.36) / 0.72) * GX, 0, GX - 0.001);
    const v = THREE.MathUtils.clamp(((y + 0.72) / 0.5) * GY, 0, GY - 0.001);
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    return (zs[j]![i]! * (1 - a) + zs[j]![i + 1]! * a) * (1 - b) + (zs[j + 1]![i]! * (1 - a) + zs[j + 1]![i + 1]! * a) * b;
  };
  function shapeMouth(open: number, smile: number) {
    const p = mouthGeo.attributes.position!;
    const half = 0.165 + 0.055 * smile - 0.035 * open;
    const cy = -0.43;
    for (let j = 0; j <= MV; j++) {
      const v = j / MV; // 0 upper lip, 1 lower lip
      for (let i = 0; i <= MU; i++) {
        const u = (i / MU) * 2 - 1;
        const k = 1 - u * u;
        const curve = cy + smile * 0.075 * u * u - 0.02 * smile;
        const top = curve + 0.012 * k ** 0.6 + open * 0.028 * k;
        const bottom = curve - 0.012 * k ** 0.6 - open * 0.17 * k ** 0.62;
        const x = u * half, y = THREE.MathUtils.lerp(top, bottom, v);
        const n = j * (MU + 1) + i;
        p.setXYZ(n, x, y, mouthZ(x, y) + 0.006);
      }
    }
    p.needsUpdate = true;
    mouthMat.uniforms.uOpen!.value = open;
  }

  // ---- hair ------------------------------------------------------------
  mesh(scalpGeometry(), hair, skull);
  const lockTaper = (t: number) => Math.min(1, 0.45 + t * 2.6) * (1 - t ** 2.6) ** 0.8;
  const lock = (pts: THREE.Vector3[], width: number, depth = width * 0.62) =>
    mesh(sweep(pts, { width, depth, taper: lockTaper, centre: V(0, 0.1, -0.1) }), hair, skull);
  // Front sweep: rooted at the hairline, lifted, thrown over to one side.
  // Broad locks underneath, thinner ones over them, so it never looks combed.
  const sweepLock = (x: number, size: number, lift: number, lean: number) => {
    const y = 0.56 - 0.24 * x * x;
    const z = Math.sqrt(Math.max(0.08, 0.66 - x * x * 0.95));
    const rise = Math.sin(Math.PI * (0.18 + 0.72 * ((x + 0.6) / 1.22))) * 0.25 + lift;
    lock([
      V(x - lean * 0.2, y - 0.01, z), V(x + lean * 0.15, y + 0.17 + rise * 0.45, z + 0.13),
      V(x + lean * 0.8, y + 0.35 + rise, z - 0.06), V(x + lean * 1.5, y + 0.36 + rise * 0.9, z - 0.42),
      V(x + lean * 1.8, y + 0.2 + rise * 0.5, z - 0.85),
    ], size, size * 0.62);
  };
  for (const [x, size] of [[-0.56, 0.19], [-0.34, 0.23], [-0.1, 0.24], [0.16, 0.23], [0.4, 0.21], [0.6, 0.17]] as const) sweepLock(x, size, 0, 0.2);
  for (const [x, size, lift, lean] of [
    [-0.47, 0.11, 0.05, 0.3], [-0.24, 0.13, 0.075, 0.36], [-0.03, 0.1, 0.06, 0.24], [0.12, 0.14, 0.085, 0.4], [0.33, 0.1, 0.06, 0.26], [0.5, 0.11, 0.05, 0.22],
  ] as const) sweepLock(x, size, lift, lean);
  // Crown fill behind the sweep.
  for (let i = 0; i < 8; i++) {
    const x = THREE.MathUtils.lerp(-0.55, 0.6, i / 7);
    const h = Math.sqrt(1.12 - x * x * 1.25);
    lock([V(x * 0.8 - 0.05, h * 0.92, 0.3), V(x, h * 1.07, 0.02), V(x * 1.15 + 0.04, h * 0.98, -0.4), V(x * 1.2, h * 0.55, -0.78)], 0.17, 0.11);
  }
  // Loose strands over the forehead: they break the hairline.
  lock([V(0.1, 0.64, 0.72), V(0.0, 0.66, 0.86), V(-0.13, 0.53, 0.875), V(-0.2, 0.4, 0.845)], 0.062, 0.036);
  lock([V(0.02, 0.66, 0.72), V(-0.12, 0.69, 0.83), V(-0.27, 0.57, 0.815), V(-0.36, 0.45, 0.785)], 0.075, 0.04);
  lock([V(0.22, 0.62, 0.7), V(0.3, 0.64, 0.8), V(0.4, 0.55, 0.77), V(0.47, 0.44, 0.725)], 0.066, 0.038);
  // Temples: short sideburns that fall in front of the headphones.
  for (const s of [-1, 1]) {
    lock([V(s * 0.6, 0.6, 0.56), V(s * 0.75, 0.42, 0.44), V(s * 0.815, 0.2, 0.32), V(s * 0.8, -0.04, 0.27)], 0.13, 0.06);
    lock([V(s * 0.68, 0.62, 0.38), V(s * 0.85, 0.42, 0.24), V(s * 0.9, 0.18, 0.12), V(s * 0.86, -0.1, 0.08)], 0.17, 0.07);
    lock([V(s * 0.66, 0.7, 0.1), V(s * 0.88, 0.44, -0.06), V(s * 0.92, 0.1, -0.16), V(s * 0.84, -0.25, -0.2)], 0.2, 0.08);
  }

  // ---- headphones --------------------------------------------------------
  for (const s of [-1, 1]) {
    const cup = new THREE.Group();
    cup.position.set(s * 0.93, -0.03, 0.02);
    cup.rotation.set(0, s * 1.02, 0); // local +z points outwards and a little forwards
    skull.add(cup);
    const profile = [[0, -0.05], [0.25, -0.05], [0.285, 0], [0.285, 0.07], [0.25, 0.135], [0.17, 0.165], [0, 0.17]]
      .map(([r, y]) => new THREE.Vector2(r, y));
    mesh(new THREE.LatheGeometry(new THREE.SplineCurve(profile).getPoints(40), 56).rotateX(Math.PI / 2), shell, cup);
    const cushion = mesh(new THREE.TorusGeometry(0.215, 0.085, 18, 48), pad, cup);
    cushion.position.z = -0.09;
    const light = mesh(new THREE.TorusGeometry(0.2, 0.0135, 12, 72), ring, cup, false);
    light.position.z = 0.155;
    const arm = mesh(new THREE.CapsuleGeometry(0.045, 0.3, 8, 16), shell, skull);
    arm.position.set(s * 0.985, 0.3, -0.03);
    arm.rotation.z = s * 0.07;
  }
  const arc = (r: number, a0: number, a1: number) =>
    Array.from({ length: 25 }, (_, i) => {
      const a = THREE.MathUtils.lerp(a0, a1, i / 24);
      return V(Math.cos(a) * r, 0.42 + Math.sin(a) * r * 0.92, -0.05);
    });
  mesh(sweep(arc(1.0, -0.02, Math.PI + 0.02), { width: 0.14, depth: 0.05, segments: 64, centre: V(0, 0.42, -0.05) }), shell, skull);
  mesh(sweep(arc(0.965, 0.7, Math.PI - 0.7), { width: 0.15, depth: 0.06, segments: 48, centre: V(0, 0.42, -0.05) }), pad, skull);

  // ---- body --------------------------------------------------------------
  const body = new THREE.Group();
  root.add(body);
  const neck = mesh(new THREE.CylinderGeometry(0.27, 0.34, 0.85, 40, 1), skin, body);
  neck.position.set(0, -1.02, -0.1);
  mesh(loft([
    [-1.08, 0.36, 0.34, -0.1], [-1.2, 0.56, 0.42, -0.1], [-1.33, 0.86, 0.48, -0.1], [-1.5, 1.13, 0.53, -0.09],
    [-1.75, 1.29, 0.58, -0.07], [-2.1, 1.36, 0.62, -0.05], [-2.6, 1.38, 0.64, -0.04], [-3.3, 1.38, 0.64, -0.04],
  ]), knit, body);
  for (const s of [-1, 1]) {
    const seam = mesh(sweep(
      [V(s * 0.86, -1.36, 0.3), V(s * 0.97, -1.62, 0.44), V(s * 0.93, -2.0, 0.52), V(s * 0.92, -2.6, 0.54)],
      { width: 0.016, depth: 0.016, centre: V(0, -1.9, -1) }), knit, body);
    seam.scale.z = 1.02;
  }
  // Hood: a soft roll around the neck, fuller at the back, open at the throat.
  const hood = Array.from({ length: 33 }, (_, i) => {
    const a = THREE.MathUtils.lerp(-Math.PI * 0.42, Math.PI * 1.42, i / 32); // starts and ends at the throat
    const back = (1 - Math.sin(a + Math.PI)) / 2;
    return V(Math.cos(a) * (0.47 + 0.1 * back), -1.3 + 0.24 * back, -Math.sin(a) * 0.44 - 0.1 + 0.05 * back);
  });
  mesh(sweep(hood, { width: 0.2, depth: 0.135, segments: 90, centre: V(0, -1.9, -0.1), taper: (t) => 0.62 + 0.55 * Math.sin(Math.PI * t) ** 0.8 }), knit, body);
  for (const s of [-1, 1]) {
    const pts = [V(s * 0.17, -1.36, 0.4), V(s * 0.21, -1.5, 0.5), V(s * 0.225, -1.72, 0.545), V(s * 0.215, -1.96 - (s > 0 ? 0.1 : 0), 0.575)];
    mesh(sweep(pts, { width: 0.02, depth: 0.02, centre: V(0, -1.8, -1) }), knit, body);
    const tip = mesh(new THREE.CapsuleGeometry(0.026, 0.085, 6, 12), ember, body);
    tip.position.copy(pts[3]!).add(V(0, -0.05, 0.005));
  }

  shapeMouth(0, 0.6);
  probe.geometry.dispose();

  return {
    root,
    ring,
    apply(p: Pose) {
      head.rotation.set(p.pitch, p.yaw, p.roll, 'YXZ');
      body.rotation.y = p.yaw * 0.22;
      body.position.y = p.breath * 0.012;
      head.position.y = NECK_Y + p.breath * 0.016;
      body.scale.z = 1 + p.breath * 0.014;
      for (const e of eyes) {
        e.ball.rotation.set(-p.gazeY, p.gazeX - e.side * 0.07, 0);
        e.upper.rotation.x = THREE.MathUtils.lerp(0.34, -0.62, p.lids) - p.gazeY * 0.35;
        for (const g of e.glints) g.visible = p.lids > 0.55;
        e.upper.rotation.z = -e.side * 0.09;
        e.lower.rotation.x = THREE.MathUtils.lerp(0.3, 0.68, Math.min(1, p.lids)) - 0.1 * p.smile;
      }
      brows[0]!.position.y = p.browL * 0.07;
      brows[1]!.position.y = p.browR * 0.07;
      brows[0]!.rotation.z = p.browL * 0.05;
      brows[1]!.rotation.z = -p.browR * 0.05;
      shapeMouth(p.mouth, p.smile);
    },
  };
}
