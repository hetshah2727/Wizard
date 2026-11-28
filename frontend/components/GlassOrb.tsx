"use client";

import { useEffect, useRef, useState } from "react";
import { darkQuery, gpuTier, reducedMotionQuery, startLoop, webglAvailable } from "@/lib/gpu";

/**
 * A droplet of glass resting on water: a Three.js sphere with physical transmission, iridescence and
 * clearcoat, refracting a soft gradient glow behind it. Its surface wobbles like liquid, it leans
 * toward the pointer, and a click sends a splash through it. Purely decorative (aria-hidden).
 *
 * Fallbacks: no WebGL → a CSS gradient drop; reduced motion → one still frame; off-screen or hidden
 * tab → no frames.
 */

const GLOW_FRAG = /* glsl */ `
varying vec2 vUv;
uniform float uTime;
uniform float uDark;
void main() {
  vec2 p = vUv - 0.5;
  float t = uTime * 0.25;
  vec3 peach = vec3(1.0, 0.70, 0.48), coral = vec3(1.0, 0.48, 0.52), indigo = vec3(0.36, 0.36, 0.96), lilac = vec3(0.68, 0.55, 1.0);
  float a1 = exp(-dot(p - vec2(-0.16 + 0.05 * sin(t), 0.14), p - vec2(-0.16 + 0.05 * sin(t), 0.14)) * 18.0);
  float a2 = exp(-dot(p - vec2(0.14, -0.12 + 0.05 * cos(t)), p - vec2(0.14, -0.12 + 0.05 * cos(t))) * 16.0);
  float a3 = exp(-dot(p - vec2(0.18 * cos(t * 0.7), 0.18 * sin(t * 0.7)), p - vec2(0.18 * cos(t * 0.7), 0.18 * sin(t * 0.7))) * 22.0);
  vec3 col = peach * a1 + indigo * a2 + mix(coral, lilac, 0.5 + 0.5 * sin(t)) * a3;
  float alpha = clamp(a1 + a2 + a3, 0.0, 1.0) * mix(0.95, 0.8, uDark) * smoothstep(0.5, 0.28, length(p));
  gl_FragColor = vec4(col * alpha, alpha); // premultiplied, to match the canvas
}
`;
const GLOW_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

export default function GlassOrb({ size = 168, className = "" }: { size?: number; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [fallback, setFallback] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    if (!webglAvailable()) {
      setFallback(true);
      return;
    }
    let disposed = false;
    let cleanup = () => {};

    void Promise.all([import("three"), import("three/examples/jsm/environments/RoomEnvironment.js")]).then(([THREE, { RoomEnvironment }]) => {
      if (disposed) return;
      const tier = gpuTier();
      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
      } catch {
        setFallback(true);
        return;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, tier === "high" ? 2 : 1.25));
      renderer.setSize(size, size, false);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      const isDark = () => !!darkQuery()?.matches;
      // white glass on white glass blows out: expose lower in light mode so the droplet keeps its edges
      renderer.toneMappingExposure = isDark() ? 1.05 : 0.82;
      renderer.setClearColor(0x000000, 0);
      renderer.domElement.setAttribute("aria-hidden", "true");
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      // the canvas edge must never read as a box on the glass: fade it out radially
      renderer.domElement.style.maskImage = "radial-gradient(circle at 50% 50%, #000 52%, transparent 70%)";
      renderer.domElement.style.setProperty("-webkit-mask-image", renderer.domElement.style.maskImage);
      el.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;

      const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
      camera.position.set(0, 0, 5.2);

      // the coloured light the glass bends
      const glowUniforms = { uTime: { value: 0 }, uDark: { value: darkQuery()?.matches ? 1 : 0 } };
      const glow = new THREE.Mesh(
        new THREE.PlaneGeometry(4.4, 4.4),
        new THREE.ShaderMaterial({
          vertexShader: GLOW_VERT,
          fragmentShader: GLOW_FRAG,
          uniforms: glowUniforms,
          transparent: true,
          premultipliedAlpha: true,
          depthWrite: false,
        }),
      );
      glow.position.z = -1.4;
      scene.add(glow);

      // the droplet
      const seg = tier === "high" ? 96 : 56;
      const geo = new THREE.SphereGeometry(1, seg, Math.round(seg * 0.66));
      const base = (geo.attributes.position.array as Float32Array).slice();
      const mat = new THREE.MeshPhysicalMaterial({
        color: 0xf1edff,
        metalness: 0,
        roughness: 0.04,
        transmission: 1,
        thickness: 1.4,
        ior: 1.33, // water
        iridescence: 1,
        iridescenceIOR: 1.3,
        iridescenceThicknessRange: [120, 480],
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        attenuationColor: new THREE.Color(0x8c7bff),
        attenuationDistance: 1.1,
        envMapIntensity: 0.75,
      });
      const orb = new THREE.Mesh(geo, mat);
      scene.add(orb);

      const key = new THREE.DirectionalLight(0xffffff, 1.6);
      key.position.set(-2, 3, 4);
      scene.add(key);

      // pointer tilt + click splash
      const tilt = { x: 0, y: 0, tx: 0, ty: 0 };
      let splash = 0;
      const onMove = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        const nx = ((e.clientX - (r.left + r.width / 2)) / window.innerWidth) * 2;
        const ny = ((e.clientY - (r.top + r.height / 2)) / window.innerHeight) * 2;
        tilt.tx = Math.max(-1, Math.min(1, nx));
        tilt.ty = Math.max(-1, Math.min(1, ny));
      };
      const onDown = () => {
        splash = 1;
      };

      // liquid surface: layered sine waves over the sphere, plus a decaying splash
      const pos = geo.attributes.position;
      const wobble = (t: number) => {
        const arr = pos.array as Float32Array;
        const amp = 0.045 + splash * 0.12;
        for (let i = 0; i < arr.length; i += 3) {
          const x = base[i], y = base[i + 1], z = base[i + 2];
          const d =
            Math.sin(x * 3.1 + t * 1.3) * Math.sin(y * 2.7 + t * 1.1) * 0.6 +
            Math.sin(z * 3.7 - t * 0.9 + x * 1.5) * 0.4 +
            splash * Math.sin(y * 9 - t * 14) * 0.5;
          const k = 1 + d * amp;
          arr[i] = x * k;
          arr[i + 1] = y * k * 0.97;
          arr[i + 2] = z * k;
        }
        pos.needsUpdate = true;
        geo.computeVertexNormals();
      };

      const render = (t: number) => {
        glowUniforms.uTime.value = t;
        tilt.x += (tilt.tx - tilt.x) * 0.06;
        tilt.y += (tilt.ty - tilt.y) * 0.06;
        orb.rotation.y = t * 0.15 + tilt.x * 0.5;
        orb.rotation.x = tilt.y * 0.4;
        orb.position.y = Math.sin(t * 0.9) * 0.06; // floats
        splash *= 0.965;
        renderer.render(scene, camera);
      };

      const rm = reducedMotionQuery();
      const dq = darkQuery();
      let stopLoop: (() => void) | null = null;
      let visible = true;
      let clock = 0;

      const still = () => {
        wobble(2);
        render(2);
      };
      const play = () => {
        stopLoop?.();
        stopLoop = startLoop(
          (_t, dt) => {
            clock += dt;
            wobble(clock);
            render(clock);
          },
          { fps: tier === "low" ? 30 : undefined },
        );
      };
      const sync = () => {
        if (rm?.matches || !visible) {
          stopLoop?.();
          stopLoop = null;
          if (rm?.matches) still();
        } else if (!stopLoop) play();
      };
      const io = new IntersectionObserver(([e]) => {
        visible = e.isIntersecting;
        sync();
      });
      io.observe(el);
      const onDark = () => {
        glowUniforms.uDark.value = dq?.matches ? 1 : 0;
        renderer.toneMappingExposure = isDark() ? 1.05 : 0.82;
        if (rm?.matches) still();
      };
      const onLost = (e: Event) => {
        e.preventDefault();
        stopLoop?.();
        setFallback(true);
      };

      window.addEventListener("pointermove", onMove, { passive: true });
      el.addEventListener("pointerdown", onDown, { passive: true });
      rm?.addEventListener("change", sync);
      dq?.addEventListener("change", onDark);
      renderer.domElement.addEventListener("webglcontextlost", onLost);
      still();
      sync();
      setReady(true);

      cleanup = () => {
        stopLoop?.();
        io.disconnect();
        window.removeEventListener("pointermove", onMove);
        el.removeEventListener("pointerdown", onDown);
        rm?.removeEventListener("change", sync);
        dq?.removeEventListener("change", onDark);
        renderer.domElement.removeEventListener("webglcontextlost", onLost);
        geo.dispose();
        mat.dispose();
        glow.geometry.dispose();
        (glow.material as InstanceType<typeof THREE.ShaderMaterial>).dispose();
        envTex.dispose();
        pmrem.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    });

    return () => {
      disposed = true;
      cleanup();
    };
  }, [size]);

  return (
    <div
      ref={host}
      className={`relative shrink-0 transition-[opacity,transform] duration-700 ease-[var(--ease-out)] ${
        ready || fallback ? "scale-100 opacity-100" : "scale-90 opacity-0"
      } ${className}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {fallback ? <span className="mark-drop float absolute inset-[22%] rounded-full" /> : null}
    </div>
  );
}
