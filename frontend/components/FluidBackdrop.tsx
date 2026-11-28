"use client";

import { useEffect, useRef } from "react";
import { darkQuery, gpuTier, reducedMotionQuery, startLoop, webglAvailable } from "@/lib/gpu";

/**
 * The water under the glass: a full-screen Three.js shader of slow, domain-warped gradient blobs
 * (peach, coral, indigo, lilac, a touch of lime), light caustics, and ripples that spread from the
 * pointer. It sits behind everything (z-index -1, pointer-events none) and only ever shows through
 * frosted glass, so it renders at a fraction of screen resolution and is upscaled — cheap and soft.
 */

const MAX_RIPPLES = 6;

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const FRAG = /* glsl */ `
precision highp float;
varying vec2 vUv;
uniform float uTime;
uniform vec2 uRes;
uniform vec2 uMouse;
uniform float uDark;
uniform vec4 uRipples[${MAX_RIPPLES}]; // xy: centre (uv), z: start time, w: strength

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; }
  return v;
}
// light caustics: the bright net of lines you see on the floor of a pool
float caustic(vec2 p, float t) {
  vec2 i = p;
  float c = 1.0;
  for (int n = 0; n < 4; n++) {
    float tt = t * (1.0 - 3.5 / float(n + 1));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    // guarded: sin/cos near zero would divide by zero and leave NaN specks on some GPUs
    vec2 q = vec2(p.x * 0.006 / max(abs(sin(i.x + tt)), 1e-3), p.y * 0.006 / max(abs(cos(i.y + tt)), 1e-3));
    c += 1.0 / max(length(q), 1e-3);
  }
  c = clamp(c / 4.0, 0.0, 40.0);
  c = 1.17 - pow(c, 1.4);
  return clamp(pow(abs(c), 8.0), 0.0, 1.0);
}
float blob(vec2 p, vec2 c, float r) { vec2 d = p - c; return exp(-dot(d, d) / (r * r)); }

void main() {
  float aspect = uRes.x / uRes.y;
  vec2 p = vec2(vUv.x * aspect, vUv.y);

  // water: expanding ripple rings refract (displace) what's underneath and catch the light
  vec2 disp = vec2(0.0);
  float sheen = 0.0;
  for (int i = 0; i < ${MAX_RIPPLES}; i++) {
    vec4 r = uRipples[i];
    float age = uTime - r.z;
    if (r.w <= 0.0 || age < 0.0 || age > 3.2) continue;
    vec2 d = p - vec2(r.x * aspect, r.y);
    float dist = max(length(d), 1e-4);
    float front = age * 0.32;
    float k = (dist - front) * 22.0;
    float ring = sin(k) * exp(-k * k * 0.08) * (1.0 - age / 3.2) * r.w;
    disp += (d / dist) * ring * 0.018;
    sheen += max(ring, 0.0);
  }
  // the pointer is a soft lens resting on the surface
  vec2 m = vec2(uMouse.x * aspect, uMouse.y);
  vec2 dm = p - m;
  disp -= dm * exp(-dot(dm, dm) * 9.0) * 0.05;
  p += disp;

  float t = uTime * 0.035;
  vec2 q = vec2(fbm(p * 1.1 + t), fbm(p * 1.1 - t + 5.2));
  // gentle warp: strong enough to look liquid, weak enough never to fold into hard creases
  vec2 w = p + 0.38 * (vec2(fbm(p * 1.1 + q * 1.1 + vec2(1.7, 9.2) + t * 1.4), fbm(p * 1.1 + q * 1.1 + vec2(8.3, 2.8) - t)) - 0.5);

  // drifting colour bodies (positions in aspect space)
  float T = uTime * 0.06;
  float bPeach  = blob(w, vec2(0.15 * aspect + 0.12 * sin(T), 0.88 + 0.06 * cos(T * 1.3)), 0.42);
  float bCoral  = blob(w, vec2(0.38 * aspect + 0.1 * cos(T * 0.8), 0.62 + 0.08 * sin(T)), 0.30);
  float bIndigo = blob(w, vec2(0.86 * aspect + 0.1 * sin(T * 0.7), 0.72 + 0.1 * cos(T * 0.9)), 0.44);
  float bLilac  = blob(w, vec2(0.68 * aspect + 0.12 * cos(T * 1.1), 0.08 + 0.08 * sin(T * 0.6)), 0.46);
  float bLime   = blob(w, vec2(0.04 * aspect + 0.06 * sin(T * 1.2), 0.12 + 0.06 * cos(T)), 0.26);

  vec3 base = mix(vec3(0.910, 0.910, 0.925), vec3(0.043, 0.047, 0.07), uDark);
  vec3 col = base;
  float s = mix(0.85, 0.55, uDark); // dark mode: deeper, quieter colour
  col = mix(col, mix(vec3(1.0, 0.74, 0.52), vec3(0.85, 0.42, 0.25), uDark), bPeach * 0.85 * s);
  col = mix(col, mix(vec3(1.0, 0.52, 0.55), vec3(0.75, 0.22, 0.35), uDark), bCoral * 0.75 * s);
  col = mix(col, mix(vec3(0.40, 0.42, 1.0), vec3(0.22, 0.2, 0.75), uDark), bIndigo * 0.9 * s);
  col = mix(col, mix(vec3(0.74, 0.62, 1.0), vec3(0.4, 0.25, 0.7), uDark), bLilac * 0.8 * s);
  col = mix(col, mix(vec3(0.84, 0.95, 0.45), vec3(0.35, 0.5, 0.15), uDark), bLime * 0.55 * s);

  // caustics ride on the coloured water only, so the empty canvas stays calm
  float colourMask = clamp(bPeach + bCoral + bIndigo + bLilac + bLime * 0.5, 0.0, 1.0);
  float c = caustic(p * 5.5 + q * 2.0, uTime * 0.3);
  col += c * colourMask * mix(0.16, 0.08, uDark);
  col += sheen * mix(0.10, 0.06, uDark);

  // fine grain hides banding in the soft gradients
  col += (hash(gl_FragCoord.xy + fract(uTime)) - 0.5) * 0.018;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

export default function FluidBackdrop() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el || !webglAvailable()) return; // body keeps its static CSS gradient
    let disposed = false;
    let cleanup = () => {};

    void import("three").then((THREE) => {
      if (disposed) return;
      const tier = gpuTier();
      let scale = tier === "high" ? 0.5 : 0.33; // fraction of CSS pixels; it's under blur anyway
      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, powerPreference: "low-power", depth: false, stencil: false });
      } catch {
        return;
      }
      renderer.setPixelRatio(scale);
      el.appendChild(renderer.domElement);
      renderer.domElement.setAttribute("aria-hidden", "true");

      const ripples = Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4(0, 0, -99, 0));
      const uniforms = {
        uTime: { value: 0 },
        uRes: { value: new THREE.Vector2(1, 1) },
        uMouse: { value: new THREE.Vector2(0.5, 0.5) },
        uDark: { value: darkQuery()?.matches ? 1 : 0 },
        uRipples: { value: ripples },
      };
      const scene = new THREE.Scene();
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const material = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, depthTest: false, depthWrite: false });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
      scene.add(mesh);

      const resize = () => {
        const w = window.innerWidth;
        const h = window.innerHeight;
        renderer.setSize(w, h, false);
        uniforms.uRes.value.set(w, h);
      };
      resize();

      // pointer: a lerped lens + a ripple every so often as you move, and one on every press.
      // `clock` is the shader's time (starts at a pleasant offset), so ripple start times compare directly.
      const target = new THREE.Vector2(0.5, 0.5);
      let rippleIdx = 0;
      let lastDrop = 0;
      let clock = 40;
      const drop = (x: number, y: number, strength: number) => {
        ripples[rippleIdx].set(x, y, clock, strength);
        rippleIdx = (rippleIdx + 1) % MAX_RIPPLES;
      };
      const toUv = (e: PointerEvent) => [e.clientX / window.innerWidth, 1 - e.clientY / window.innerHeight] as const;
      const onMove = (e: PointerEvent) => {
        const [x, y] = toUv(e);
        target.set(x, y);
        if (clock - lastDrop > 0.9) {
          lastDrop = clock;
          drop(x, y, 0.45);
        }
      };
      const onDown = (e: PointerEvent) => {
        const [x, y] = toUv(e);
        drop(x, y, 1);
      };

      const rm = reducedMotionQuery();
      const dq = darkQuery();
      let stopLoop: (() => void) | null = null;

      const renderStill = () => {
        uniforms.uTime.value = 40; // a pleasant fixed moment
        renderer.render(scene, camera);
      };
      const play = () => {
        stopLoop?.();
        let ambient = 0;
        stopLoop = startLoop(
          (_t, dt) => {
            clock += dt;
            uniforms.uTime.value = clock;
            // ambient rain: a gentle drop somewhere every few seconds so the water never looks frozen
            ambient += dt;
            if (ambient > 4.5) {
              ambient = 0;
              drop(0.1 + Math.random() * 0.8, 0.1 + Math.random() * 0.8, 0.35);
            }
            uniforms.uMouse.value.lerp(target, 1 - Math.exp(-dt * 3));
            renderer.render(scene, camera);
          },
          {
            fps: tier === "low" ? 30 : undefined,
            onSlow: () => {
              scale = Math.max(0.25, scale * 0.66);
              renderer.setPixelRatio(scale);
              resize();
            },
          },
        );
      };
      const applyMotion = () => {
        if (rm?.matches) {
          stopLoop?.();
          stopLoop = null;
          window.removeEventListener("pointermove", onMove);
          window.removeEventListener("pointerdown", onDown);
          renderStill();
        } else {
          window.addEventListener("pointermove", onMove, { passive: true });
          window.addEventListener("pointerdown", onDown, { passive: true });
          play();
        }
      };
      const onDark = () => {
        uniforms.uDark.value = dq?.matches ? 1 : 0;
        if (rm?.matches) renderStill();
      };
      const onResize = () => {
        resize();
        if (rm?.matches) renderStill();
      };
      const onLost = (e: Event) => {
        e.preventDefault();
        stopLoop?.();
        el.dataset.ready = "0"; // fall back to the CSS gradient
      };

      applyMotion();
      el.dataset.ready = "1";
      window.addEventListener("resize", onResize);
      rm?.addEventListener("change", applyMotion);
      dq?.addEventListener("change", onDark);
      renderer.domElement.addEventListener("webglcontextlost", onLost);

      cleanup = () => {
        stopLoop?.();
        window.removeEventListener("resize", onResize);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerdown", onDown);
        rm?.removeEventListener("change", applyMotion);
        dq?.removeEventListener("change", onDark);
        renderer.domElement.removeEventListener("webglcontextlost", onLost);
        mesh.geometry.dispose();
        material.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    });

    return () => {
      disposed = true;
      cleanup();
    };
  }, []);

  return <div ref={host} className="fluid-layer" aria-hidden="true" />;
}
