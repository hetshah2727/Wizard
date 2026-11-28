// Wizard pen: draws Wizard's marks with a real coloured pencil, right on the tab you share.
//
// When Wizard finishes a bug report, its marks (circle, oval, box) are drawn by an animated pencil
// on a transparent, click-through layer over the live page, at the exact spot of the element Wizard
// found, with your comment beside each mark. The page itself is never modified, and nothing here
// captures audio or reads the page. Everything else (the agent ball, the conversation, the marked
// screenshot) lives in Wizard's floating ball.
(() => {
  if (window.top !== window) return;
  // a re-injected copy (extension reloaded, or injected into an open tab) replaces the old one
  if (window.__wizardPen) window.__wizardPen.dispose();

  const SVG_NS = "http://www.w3.org/2000/svg";
  // same timeline as the app (frontend/lib/capturePlan.ts), so the ball's chat receives the marked
  // screenshot as the pencil finishes here
  const LEAD_MS = 350, STROKE_MS = 1500, CALLOUT_MS = 650;
  const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------------------------------------------------------------- tell the Wizard app we're here
  // (drives the "Wizard pen: installed" step and lets the app skip its own in-ball pencil)
  let announceTimer = 0;
  let onPing = null;
  if (document.querySelector('meta[name="vva-app"]')) {
    const announce = () => {
      if (!chrome.runtime?.id) return clearInterval(announceTimer); // extension reloaded: go quiet
      try {
        chrome.runtime.sendMessage({ type: "vva.status" }, (r) => {
          void chrome.runtime.lastError;
          window.postMessage(
            { source: "vva-extension", version: chrome.runtime.getManifest().version, connected: !!(r && r.connected) },
            location.origin,
          );
        });
      } catch {
        clearInterval(announceTimer);
      }
    };
    onPing = (e) => {
      if (e.source === window && e.data && e.data.source === "vva-page" && e.data.type === "ping") announce();
    };
    announceTimer = setInterval(announce, 3000);
    window.addEventListener("message", onPing);
    announce();
  }

  // ---------------------------------------------------------------- the drawing layer
  // A host pinned to the page (document coordinates), so marks stay on their element when you
  // scroll. Shadow DOM keeps the page's CSS out and ours in.
  const host = document.createElement("div");
  host.id = "wizard-pen-host";
  host.style.cssText = "all:initial;position:absolute;left:0;top:0;width:0;height:0;z-index:2147483646;pointer-events:none;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
<style>
  :host{all:initial}
  *{box-sizing:border-box;margin:0}
  .layer{position:absolute;inset:0;pointer-events:none;transition:opacity .45s cubic-bezier(.2,.8,.2,1)}
  .layer.out{opacity:0}
  .layer > svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
  .co{position:absolute;max-width:260px;display:flex;gap:7px;align-items:flex-start;padding:7px 10px;border-radius:12px;
      font:500 12.5px/1.35 Inter,"Segoe UI",system-ui,-apple-system,sans-serif;color:#fff;background:rgba(17,17,23,.88);
      box-shadow:0 10px 28px -10px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.12);
      backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
      opacity:0;transform:translateY(-50%) scale(.85);transition:opacity .3s,transform .45s cubic-bezier(.34,1.56,.64,1)}
  .co.in{opacity:1;transform:translateY(-50%) scale(1)}
  .co.r{transform-origin:left center}.co.l{transform-origin:right center}
  .co .n{flex:none;display:grid;place-items:center;min-width:18px;height:18px;padding:0 4px;border-radius:9px;
         background:var(--c);font-weight:700;font-size:11px;color:#fff}
  .chip{position:fixed;top:14px;left:50%;transform:translate(-50%,-160%);display:flex;align-items:center;gap:8px;
        padding:6px 6px 6px 12px;border-radius:999px;pointer-events:auto;
        font:600 12.5px/1 Inter,"Segoe UI",system-ui,-apple-system,sans-serif;color:#15161c;
        background:rgba(255,255,255,.9);border:1px solid rgba(20,20,40,.08);
        box-shadow:0 12px 30px -12px rgba(40,40,90,.45),inset 0 1px 0 #fff;
        backdrop-filter:blur(16px) saturate(1.5);-webkit-backdrop-filter:blur(16px) saturate(1.5);
        transition:transform .5s cubic-bezier(.34,1.56,.64,1),opacity .3s}
  .chip.in{transform:translate(-50%,0)}
  .chip.out{opacity:0}
  .chip .dot{width:20px;height:20px;border-radius:50%;flex:none;display:grid;place-items:center;
             background:radial-gradient(70% 60% at 30% 22%,rgba(255,255,255,.55),transparent 45%),
                        radial-gradient(90% 90% at 20% 10%,#ffb37a,transparent 60%),linear-gradient(160deg,#ff7a7a,#5b5bf6 70%)}
  .chip small{font-weight:500;color:#5f626d}
  .chip button{all:unset;cursor:pointer;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;color:#4a4c57}
  .chip button:hover{background:rgba(20,22,40,.07);color:#15161c}
  .chip button:focus-visible{outline:2px solid #5b5bf6;outline-offset:1px}
  @media (prefers-color-scheme:dark){
    .chip{color:#f1f1f6;background:rgba(26,27,40,.9);border-color:rgba(255,255,255,.08);box-shadow:0 12px 30px -12px rgba(0,0,0,.7)}
    .chip small{color:#9a9db0}.chip button{color:#c4c6d4}.chip button:hover{background:rgba(255,255,255,.08);color:#fff}
  }
</style>
<div class="chip" role="status" aria-live="polite"><span class="dot" aria-hidden="true"></span><span class="txt"></span>
  <button type="button" aria-label="Clear Wizard's marks" title="Clear marks (Esc)">
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
  </button>
</div>`;
  const chip = root.querySelector(".chip");
  const chipText = root.querySelector(".txt");
  chip.querySelector("button").addEventListener("click", () => clearMarks(true));
  (document.documentElement || document.body).appendChild(host);

  let running = false;
  let sharing = false;
  /** the viewport at the moment Wizard grabbed the frame: marks are placed relative to it */
  let captureView = null;
  let layer = null; // { el, svg, timers[], reportId, drawn, W, H }
  let chipTimer = 0;

  const viewNow = () => ({ sx: scrollX, sy: scrollY, w: innerWidth, h: innerHeight });

  function showChip(text, autoHideMs) {
    chipText.innerHTML = text;
    chip.classList.remove("out");
    chip.classList.add("in");
    clearTimeout(chipTimer);
    if (autoHideMs) chipTimer = setTimeout(hideChip, autoHideMs);
  }
  function hideChip() {
    chip.classList.remove("in");
  }

  function clearMarks(fade) {
    if (!layer) return hideChip();
    const l = layer;
    layer = null;
    l.timers.forEach(clearTimeout);
    hideChip();
    if (fade && !reduceMotion()) {
      l.el.classList.add("out");
      setTimeout(() => l.el.remove(), 480);
    } else l.el.remove();
  }

  /** A fresh layer the size of the captured viewport, pinned where the page was scrolled then. */
  function newLayer(reportId, W, H, view) {
    clearMarks(false);
    const el = document.createElement("div");
    el.className = "layer";
    Object.assign(el.style, { left: view.sx + "px", top: view.sy + "px", width: view.w + "px", height: view.h + "px", inset: "auto" });
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("preserveAspectRatio", "none"); // the frame is exactly this viewport
    svg.setAttribute("aria-hidden", "true");
    el.appendChild(svg);
    root.appendChild(el);
    layer = { el, svg, timers: [], reportId, drawn: 0, W, H, defs: false };
    return layer;
  }

  /** The pencil: a coloured stylus that traces each mark with real hand-drawn strokes. */
  function drawMarks(l, marks, firstIndex, instruction) {
    const P = globalThis.vvaPencil;
    if (!P) return 0;
    const { W, H, svg, timers, el } = l;
    const sw = P.strokeFor(W, H) * 1.25;
    const L = Math.max(W, H) / 15; // stylus length in image pixels
    const w = L * 0.13;
    if (!l.defs) {
      l.defs = true;
      svg.insertAdjacentHTML("afterbegin", `<defs>
        <filter id="pc" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="${sw * 0.6}" result="d"/><feComposite in="d" in2="n" operator="arithmetic" k1="0" k2="1" k3="-0.25" k4="0"/></filter>
        <filter id="psh" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="${L * 0.05}" dy="${L * 0.08}" stdDeviation="${L * 0.05}" flood-opacity=".35"/></filter></defs>`);
    }
    const stylus = document.createElementNS(SVG_NS, "g");
    stylus.setAttribute("filter", "url(#psh)");
    stylus.style.opacity = "0";
    stylus.style.transition = "opacity .18s";
    const pencil = (color) => `<polygon points="0,0 ${L * .07},${-w * .16} ${L * .07},${w * .16}" fill="${color}"/>
      <polygon points="${L * .07},${-w * .16} ${L * .22},${-w / 2} ${L * .22},${w / 2} ${L * .07},${w * .16}" fill="#e8c9a0"/>
      <rect x="${L * .22}" y="${-w / 2}" width="${L * .64}" height="${w}" fill="${color}"/>
      <rect x="${L * .22}" y="${-w / 2}" width="${L * .64}" height="${w * .3}" fill="#fff" opacity=".28"/>
      <rect x="${L * .86}" y="${-w / 2}" width="${L * .06}" height="${w}" fill="#c9ccd1"/>
      <rect x="${L * .92}" y="${-w / 2}" width="${L * .08}" height="${w}" rx="${w * .25}" fill="#f3a9b8"/>`;
    const instant = reduceMotion();

    let t = instant ? 0 : LEAD_MS;
    marks.forEach((a, i) => {
      const color = /^#[0-9a-f]{3,8}$/i.test(a.color || "") ? a.color : "#EF4444";
      const strokes = P.pencilStrokesFor(a, firstIndex + i, W, H);
      const paths = strokes.map((s) => {
        const p = document.createElementNS(SVG_NS, "path");
        p.setAttribute("d", P.strokeToPath(s));
        p.setAttribute("pathLength", "1");
        p.setAttribute("fill", "none");
        p.setAttribute("stroke", color);
        p.setAttribute("stroke-width", String(sw));
        p.setAttribute("stroke-linecap", "round");
        p.setAttribute("stroke-linejoin", "round");
        p.setAttribute("stroke-dasharray", "1");
        p.setAttribute("filter", "url(#pc)");
        p.style.strokeDashoffset = instant ? "0" : "1";
        p.style.opacity = ".93";
        svg.appendChild(p);
        return p;
      });
      const drawMs = paths.length && !instant ? STROKE_MS : 0;
      const per = drawMs / Math.max(1, paths.length);
      if (!instant) {
        paths.forEach((p, pi) => {
          timers.push(setTimeout(() => {
            stylus.innerHTML = pencil(color);
            stylus.style.opacity = "1";
            const len = p.getTotalLength();
            const t0 = performance.now();
            const step = (now) => {
              const k = Math.min(1, (now - t0) / per);
              const v = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; // ease in-out
              p.style.strokeDashoffset = String(1 - v);
              const pt = p.getPointAtLength(v * len);
              const lift = (1 - Math.sin(Math.PI * v)) * sw * 0.8; // the pen lifts a little at the ends
              stylus.setAttribute("transform", `translate(${pt.x} ${pt.y - lift}) rotate(${-52 + Math.sin(v * 9) * 3})`);
              if (k < 1 && el.isConnected) requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          }, t + pi * per));
          // animation frames pause when the browser is busy or the tab isn't visible: make sure each
          // stroke is complete by its scheduled end, so a mark is never left half-drawn
          timers.push(setTimeout(() => { p.style.strokeDashoffset = "0"; }, t + (pi + 1) * per + 40));
        });
        if (paths.length) timers.push(setTimeout(() => { stylus.style.opacity = "0"; }, t + drawMs + 60));
      }
      // the comment, beside the mark
      const text = (a.comment && String(a.comment).trim()) || (a.element_name && String(a.element_name).trim()) || instruction;
      if (text) {
        const co = document.createElement("div");
        const grow = a.annotation_type === "circle" ? (a.x2 - a.x1) * 0.18 : 0;
        const right = a.x2 / W < 0.62;
        const cy = Math.min(92, Math.max(6, ((a.y1 + a.y2) / 2 / H) * 100));
        co.className = "co " + (right ? "r" : "l");
        co.style.top = cy + "%";
        if (right) co.style.left = `calc(${((a.x2 + grow) / W) * 100}% + 14px)`;
        else co.style.right = `calc(${((W - a.x1 + grow) / W) * 100}% + 14px)`;
        co.style.setProperty("--c", color);
        const n = document.createElement("span");
        n.className = "n";
        n.textContent = String(firstIndex + i);
        const tx = document.createElement("span");
        tx.textContent = text;
        co.append(n, tx);
        el.appendChild(co);
        timers.push(setTimeout(() => co.classList.add("in"), t + drawMs));
      }
      t += instant ? 0 : drawMs + CALLOUT_MS;
    });
    svg.appendChild(stylus);
    return t;
  }

  function onDraft(m) {
    if (!running || !sharing || document.visibilityState !== "visible") return; // only the tab on screen
    const marks = Array.isArray(m.marks) ? m.marks : [];
    const W = Number(m.width) || 0, H = Number(m.height) || 0;
    if (!marks.length || !W || !H) return;
    const view = captureView || viewNow();
    // only when the screenshot is this tab's viewport (same shape), so marks land on the real elements
    if (Math.abs(W / H - view.w / view.h) > 0.04) return;
    const same = layer && layer.reportId === m.report_id && m.appended;
    const l = same ? layer : newLayer(m.report_id, W, H, view);
    const fresh = marks.slice(l.drawn);
    if (!fresh.length) return;
    const total = drawMarks(l, fresh, l.drawn + 1, m.transcription || "");
    l.drawn = marks.length;
    const n = marks.length;
    showChip(`Marking ${n === 1 ? "the bug" : n + " marks"}…`);
    l.timers.push(setTimeout(() => {
      if (layer === l) showChip(`<b>Wizard marked ${n} ${n === 1 ? "element" : "elements"}</b>&nbsp;<small>· shown in the ball</small>`);
    }, total + 200));
  }

  // a new frame is about to be grabbed: clear old marks so they never end up in the next screenshot
  function beforeCapture() {
    captureView = viewNow();
    clearMarks(false);
  }

  function onEvent(m) {
    if (!m || !m.type || !host.isConnected) return;
    switch (m.type) {
      case "agent.stopped":
        running = false;
        sharing = false;
        clearMarks(true);
        break;
      case "agent.state":
        running = true;
        if (typeof m.screen_sharing === "boolean") {
          if (sharing && !m.screen_sharing) clearMarks(true);
          sharing = m.screen_sharing;
        }
        if (m.state === "CAPTURING_SCREEN") beforeCapture();
        break;
      case "recording.ended":
      case "screenshot.request":
        // the frame for a spoken instruction is grabbed right after you stop speaking
        if (document.visibilityState === "visible") beforeCapture();
        break;
      case "draft.ready":
        onDraft(m);
        break;
      case "report.status":
        if (layer && m.report_id === layer.reportId) {
          if (m.status === "saved") {
            showChip("<b>Report saved</b>", 1800);
            const l = layer;
            l.timers.push(setTimeout(() => layer === l && clearMarks(true), 2200));
          } else if (m.status === "discarded" || m.status === "deleted") clearMarks(true);
        }
        break;
    }
  }

  const onKey = (e) => {
    if (e.key === "Escape" && layer) clearMarks(true);
  };
  addEventListener("keydown", onKey, true);
  const onMsg = (m) => onEvent(m);
  chrome.runtime.onMessage.addListener(onMsg);
  try {
    chrome.runtime.sendMessage({ type: "vva.hello" }, (last) => {
      void chrome.runtime.lastError;
      if (last) onEvent(last);
    });
  } catch {
    /* extension reloaded */
  }

  window.__wizardPen = {
    dispose() {
      clearMarks(false);
      clearInterval(announceTimer);
      if (onPing) window.removeEventListener("message", onPing);
      removeEventListener("keydown", onKey, true);
      try {
        chrome.runtime.onMessage.removeListener(onMsg);
      } catch {
        /* context gone */
      }
      host.remove();
    },
  };
})();
