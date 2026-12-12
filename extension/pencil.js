// Coloured-pencil stroke geometry for the on-page chat's draw-on animation.
// Generated from frontend/lib/pencil.ts (itself a 1:1 port of backend/annotation/pencil.py) —
// keep all three in sync. Loaded before content.js; exposes globalThis.vvaPencil.
(() => {
  function seedFor(x1, y1, x2, y2, index = 0) {
      const r = Math.round;
      return (((r(x1) * 73856093) ^
          (r(y1) * 19349663) ^
          (r(x2) * 83492791) ^
          (r(y2) * 2654435761) ^
          (index * 97)) >>>
          0);
  }
  function mulberry32(seed) {
      let a = seed >>> 0;
      return () => {
          a = (a + 0x6d2b79f5) | 0;
          let t = Math.imul(a ^ (a >>> 15), a | 1);
          t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
  }
  function taper(t, head = 0.07, tail = 0.12) {
      const p = Math.min(1, head ? t / head : 1, tail ? (1 - t) / tail : 1);
      return Math.max(0, p) ** 0.6;
  }
  /** Same stroke width the renderer uses for an image of this size. */
  function strokeFor(width, height) {
      const unit = Math.max(1, Math.min(width, height) / 900);
      return Math.max(3, Math.round(3 * unit));
  }
  function loopStroke(b, stroke, seed) {
      const rnd = mulberry32(seed);
      const cx = (b.x1 + b.x2) / 2;
      const cy = (b.y1 + b.y2) / 2;
      let rx = ((b.x2 - b.x1) / 2) * 1.3 + stroke * 2;
      let ry = ((b.y2 - b.y1) / 2) * 1.3 + stroke * 2;
      if (rx > ry)
          ry = Math.max(ry, rx * 0.35);
      if (ry > rx)
          rx = Math.max(rx, ry * 0.35);
      const tilt = (rnd() - 0.5) * 0.12;
      const start = -Math.PI * 0.62 + (rnd() - 0.5) * 0.5;
      const sweep = 2 * Math.PI + 0.35 + rnd() * 0.3;
      const ph1 = rnd() * 2 * Math.PI;
      const ph2 = rnd() * 2 * Math.PI;
      const wob1 = 0.035 + rnd() * 0.025;
      const wob2 = 0.014 + rnd() * 0.012;
      const spread = Math.min(0.22, (stroke * 4.0) / Math.max(1, (rx + ry) / 2));
      const n = Math.trunc(Math.min(420, Math.max(56, (sweep * Math.max(rx, ry)) / 4)));
      const ct = Math.cos(tilt);
      const st = Math.sin(tilt);
      const pts = [];
      for (let i = 0; i <= n; i++) {
          const t = i / n;
          const a = start + sweep * t;
          const k = 1 +
              wob1 * Math.sin(a + ph1) +
              wob2 * Math.sin(2 * a + ph2) +
              spread * (t - 0.5);
          const ex = rx * k * Math.cos(a);
          const ey = ry * k * Math.sin(a);
          pts.push([cx + ex * ct - ey * st, cy + ex * st + ey * ct, taper(t)]);
      }
      return pts;
  }
  function side(ax, ay, bx, by, bow, n) {
      const mx = (ax + bx) / 2;
      const my = (ay + by) / 2;
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const qx = mx + (-(by - ay) / len) * bow;
      const qy = my + ((bx - ax) / len) * bow;
      const pts = [];
      for (let i = 0; i <= n; i++) {
          const t = i / n;
          const u = 1 - t;
          pts.push([
              u * u * ax + 2 * u * t * qx + t * t * bx,
              u * u * ay + 2 * u * t * qy + t * t * by,
              taper(t, 0.05, 0.08),
          ]);
      }
      return pts;
  }
  function boxStrokes(b, stroke, seed) {
      const rnd = mulberry32(seed);
      const pad = stroke * 1.5;
      const x1 = b.x1 - pad, y1 = b.y1 - pad, x2 = b.x2 + pad, y2 = b.y2 + pad;
      const w = x2 - x1, h = y2 - y1;
      const jit = stroke * 0.9;
      const j = () => (rnd() - 0.5) * 2 * jit;
      const over = (len) => stroke * 1.5 + len * (0.02 + rnd() * 0.03);
      // argument evaluation order matches the Python tuple order exactly
      const sides = [];
      {
          const ax = x1 - over(w) * 0.4, ay = y1 + j(), bx = x2 + over(w), by = y1 + j();
          sides.push([ax, ay, bx, by, w]);
      }
      {
          const ax = x2 + j(), ay = y1 - over(h) * 0.4, bx = x2 + j(), by = y2 + over(h);
          sides.push([ax, ay, bx, by, h]);
      }
      {
          const ax = x2 + over(w) * 0.4, ay = y2 + j(), bx = x1 - over(w), by = y2 + j();
          sides.push([ax, ay, bx, by, w]);
      }
      {
          const ax = x1 + j(), ay = y2 + over(h) * 0.4, bx = x1 + j(), by = y1 - over(h);
          sides.push([ax, ay, bx, by, h]);
      }
      return sides.map(([ax, ay, bx, by, len]) => {
          const bow = (rnd() - 0.5) * Math.min(0.04 * len, stroke * 4);
          return side(ax, ay, bx, by, bow, Math.trunc(Math.min(160, Math.max(16, len / 6))));
      });
  }
  /** The pencil strokes for one annotation, in drawing order. */
  function pencilStrokesFor(a, index1, imgW, imgH) {
      const stroke = strokeFor(imgW, imgH);
      const box = {
          x1: Math.round(a.x1),
          y1: Math.round(a.y1),
          x2: Math.round(a.x2),
          y2: Math.round(a.y2),
      };
      const seed = seedFor(box.x1, box.y1, box.x2, box.y2, index1);
      if (a.annotation_type === "circle")
          return [loopStroke(box, stroke, seed)];
      if (a.annotation_type === "rectangle" || a.annotation_type === "callout")
          return boxStrokes(box, stroke, seed);
      if (a.annotation_type === "highlight")
          return boxStrokes(box, Math.max(2, stroke - 1), seed);
      const cx = (box.x1 + box.x2) / 2;
      const cy = (box.y1 + box.y2) / 2;
      if (a.annotation_type === "marker") {
          const r = Math.max(8, stroke * 2);
          return [loopStroke({ x1: cx - r, y1: cy - r, x2: cx + r, y2: cy + r }, stroke, seed)];
      }
      if (a.annotation_type === "arrow") {
          const side = cx < imgW / 2 ? 1 : -1;
          const edge = side === 1 ? box.x2 : box.x1;
          const head = Math.max(8, stroke * 3);
          const tail = Math.min(imgW, Math.max(0, edge + side * head * 4));
          const tip = [edge, cy, 1];
          return [
              [[tail, cy, 1], tip],
              [[edge + side * head, cy - head / 2, 1], tip, [edge + side * head, cy + head / 2, 1]],
          ];
      }
      return [];
  }
  function strokeToPath(s) {
      return s
          .map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`)
          .join("");
  }
  globalThis.vvaPencil = { seedFor, mulberry32, strokeFor, loopStroke, boxStrokes, pencilStrokesFor, strokeToPath };
})();
