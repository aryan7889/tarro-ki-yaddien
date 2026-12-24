import * as THREE from 'three';

/** One material for everyone. Colour, cloth pattern, gloss and skin glow come from the points themselves. */
export function crowdMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 paint; attribute vec4 stuff; varying vec4 vPaint; varying vec4 vStuff; varying vec3 vRest; varying float vHigh;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = paint; vStuff = stuff; vRest = position;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvHigh = (modelMatrix * vec4(transformed, 1.)).y;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vPaint; varying vec4 vStuff; varying vec3 vRest; varying float vHigh;
        float line(float v, float at, float w){ float d = abs(fract(v) - at); return 1. - smoothstep(w, w + max(fwidth(v), .02), d); }
        vec3 cloth(vec3 c, vec3 p, float id){
          if (id < .5) return c;
          if (id < 1.5) {
            vec2 q = vec2(p.x, p.y + p.z * .3) * 3.4;
            float a = line(q.x, .5, .2), b = line(q.y, .5, .2);
            c *= 1. - .38 * a; c *= 1. - .38 * b;
            return c + vec3(.30, .26, .20) * (line(q.x, .06, .035) + line(q.y, .06, .035)) * .55;
          }
          if (id < 2.5) return mix(c, vec3(.78, .76, .76), smoothstep(-.12, .12, sin(p.y * 34.6)));
          if (id < 3.5) return c * (.93 + .13 * sin((p.x + p.y) * 95.) * sin((p.x - p.y) * 40.)) * (1. + .16 * smoothstep(.1, .3, p.z));
          if (id < 4.5) return c * (.86 + .2 * abs(sin(atan(p.x, p.z) * 26.)));
          if (id < 5.5) return c + vec3(.17, .21, .06) * max(line(p.x * 4.2, .5, .05), line(p.y * 3.6, .5, .05));
          return mix(c, vec3(.86, .67, .10), smoothstep(.13, .17, p.x + .1 * smoothstep(-1.5, -3.5, p.y)));
        }`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb = cloth(pow(vPaint.rgb, vec3(2.2)), vRest, vStuff.x); diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.3, .59, .11))), diffuseColor.rgb, .9);')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = max(.08, vStuff.y / 255.);')
      .replace('#include <opaque_fragment>', `
        float skin = vStuff.z / 255., facing = saturate(dot(normal, normalize(vViewPosition)));
        outgoingLight *= mix(mix(vec3(.16, .13, .15), vec3(.42, .17, .13), skin), vec3(1.), vPaint.a);
        outgoingLight += diffuseColor.rgb * (skin * vec3(.26, .10, .06) + .07) * pow(1. - facing, 2.);
        outgoingLight *= mix(.5, 1., smoothstep(-.6, 3.6, vHigh)); // the light falls off towards the floor
        #include <opaque_fragment>`);
  };
  return m;
}
