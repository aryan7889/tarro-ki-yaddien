import * as THREE from 'three';
import { token } from '../styles/token';

/** Ember disc behind the host. Its rim carries the sound; rings travel with the state. */
export function createBackdrop() {
  // The shader writes screen colours directly, so the tokens go in unconverted.
  const tint = (name: `--${string}`) => ({ value: new THREE.Color().setStyle(token(name), THREE.LinearSRGBColorSpace) });
  const uniforms = {
    uDeep: tint('--midnight'), uMid: tint('--slate'), uHot: tint('--steel'), uAmber: tint('--amber'),
    uTime: { value: 0 }, uLevel: { value: 0 }, uEnergy: { value: 0.4 },
    /** +1 rings travel in (listening), -1 rings travel out (speaking). */
    uFlow: { value: 0 }, uThink: { value: 0 },
  };
  const disc = new THREE.Mesh(
    new THREE.PlaneGeometry(11, 11),
    new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 p; void main(){ p=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `
        varying vec2 p; uniform float uTime,uLevel,uEnergy,uFlow,uThink; uniform vec3 uDeep,uMid,uHot,uAmber;
        float hash(vec2 q){ return fract(sin(dot(q,vec2(12.9898,78.233)))*43758.5453); }
        void main(){
          float r = length(p), a = atan(p.y,p.x);
          float wave = sin(a*9.+uTime*2.1)*.5 + sin(a*17.-uTime*3.3)*.3 + sin(a*29.+uTime*4.)*.2;
          float R = 1.72 + uLevel*.018*wave + uLevel*.05;
          float inside = smoothstep(R+.012,R-.012,r);
          vec2 q = p - vec2(.35,.55);
          float lit = clamp(1.-length(q)/2.35,0.,1.);
          vec3 c = mix(uDeep, uMid, smoothstep(0.,.5,lit));
          c = mix(c, uHot, smoothstep(.35,1.,lit));
          c += uAmber*.16*smoothstep(.5,1.,lit);
          c *= .84 + .28*uEnergy;
          c = mix(c, uAmber, (.22+.6*uEnergy)*smoothstep(.075,.0,abs(r-R))); // the lit edge brightens with the host's energy
          float glow = exp(-max(0.,r-R)*1.55);
          float fade = smoothstep(4.6,1.8,r);
          float alpha = inside*.97 + (1.-inside)*glow*(.22+.24*uEnergy)*fade;
          vec3 outer = mix(uMid, mix(uHot, uAmber, .72), glow);
          vec3 col = mix(outer, c, inside);
          // rings
          float travel = (r-R)*2.3 + uTime*.75*uFlow;
          float ring = smoothstep(.055,.0,abs(fract(travel)-.5)) * step(R,r) * exp(-(r-R)*1.9) * abs(uFlow) * (.10+.55*uLevel);
          float orbit = smoothstep(.013,.0,abs(r-R-.17)) * pow(fract(a/6.28318-uTime*.32),4.) * uThink;
          col += uAmber*(ring+orbit);
          alpha = max(alpha, max(ring,orbit)*.9);
          col += (hash(gl_FragCoord.xy)-.5)*.022;
          gl_FragColor = vec4(col, alpha);
        }`,
    }),
  );
  disc.position.set(0.05, 0.02, -1.7);

  const COUNT = 70;
  const seeds = Array.from({ length: COUNT }, (_, i) => {
    const f = (k: number) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
    return { a: f(1) * 6.283, r: 1.75 + f(2) * 1.5, y: f(3) * 4.2 - 1.9, z: -1.4 + f(4) * 2, v: 0.05 + f(5) * 0.09, s: 0.4 + f(6) };
  });
  const pos = new Float32Array(COUNT * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('size', new THREE.Float32BufferAttribute(seeds.map((s) => s.s), 1));
  const dustUniforms = { uAmber: tint('--amber'), uScale: { value: 1 }, uGlow: { value: 0.5 } };
  const dust = new THREE.Points(geo, new THREE.ShaderMaterial({
    uniforms: dustUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'attribute float size; uniform float uScale; varying float s; void main(){ s=size; vec4 m=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*m; gl_PointSize=size*uScale/-m.z; }',
    fragmentShader: 'uniform float uGlow; uniform vec3 uAmber; varying float s; void main(){ float d=length(gl_PointCoord-.5); gl_FragColor=vec4(uAmber, smoothstep(.5,.0,d)*uGlow*(.4+.5*s)); }',
  }));
  dust.frustumCulled = false;

  return {
    disc, dust, uniforms, dustUniforms,
    /** think 0..1 pulls the drifting embers into an orbit around the head. */
    updateDust(t: number, think: number) {
      seeds.forEach((s, i) => {
        const driftY = ((s.y + 1.9 + t * s.v) % 4.2) - 1.9;
        const dx = Math.cos(s.a) * s.r + Math.sin(t * 0.3 + s.a * 5) * 0.12;
        const a = s.a + t * (0.5 + s.v * 4);
        const R = 1.5 + s.s * 0.3;
        pos[i * 3] = THREE.MathUtils.lerp(dx, Math.cos(a) * R, think);
        pos[i * 3 + 1] = THREE.MathUtils.lerp(driftY, 0.1 + Math.sin(a) * R + (s.s - 0.9) * 0.25, think);
        pos[i * 3 + 2] = THREE.MathUtils.lerp(s.z, -0.95, think);
      });
      geo.attributes.position!.needsUpdate = true;
    },
  };
}
