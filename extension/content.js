// Voice-to-Visual on-page assistant: a minimal voice button in the corner of the page being
// presented, with a chat panel for the back-and-forth conversation with the agent.
// Read-only: it only displays status from the local backend. It hides itself at the
// instant a screenshot is taken so it never appears in bug reports.
// After a capture it plays a Snipping-Tool-style animation on a separate overlay layer (the
// page itself is never modified) and shows the annotated copy of the screenshot in the chat.
(() => {
  if (window.top !== window) return;
  if (document.querySelector('meta[name="vva-app"]')) {
    // On the Jarvis app itself: don't dock, but tell the page that THIS browser has the extension,
    // which version, and whether it is connected to Jarvis (drives the "Get ready" checklist).
    const announce = () => {
      if (!chrome.runtime?.id) return clearInterval(timer); // extension reloaded/removed: old copy goes quiet
      try {
        chrome.runtime.sendMessage({ type: "vva.status" }, (r) => {
          void chrome.runtime.lastError;
          window.postMessage(
            { source: "vva-extension", version: chrome.runtime.getManifest().version, connected: !!(r && r.connected) },
            location.origin,
          );
        });
      } catch {
        clearInterval(timer);
      }
    };
    const timer = setInterval(announce, 3000);
    window.addEventListener("message", (e) => {
      if (e.source === window && e.data && e.data.source === "vva-page" && e.data.type === "ping") announce();
    });
    announce();
    return;
  }
  // Re-injection (extension reloaded / injected into an already-open tab): replace any old copy.
  document.getElementById("vva-assistant-host")?.remove();

  const host = document.createElement("div");
  host.id = "vva-assistant-host";
  // docked on the right edge, vertically centred
  host.style.cssText =
    "all:initial;position:fixed;z-index:2147483647;right:20px;top:50%;transform:translateY(-50%);display:none;";
  const root = host.attachShadow({ mode: "closed" });

  root.innerHTML = `
<style>
  :host{all:initial}
  *{box-sizing:border-box;margin:0}
  /* Open Eyes Technologies brand: Deep Blue #0A3D62, Sky Blue #4A90E2, neutrals, functional colours */
  .wrap{--bg:#fff;--fg:#1a1a1a;--muted:#666666;--line:#e8e8e8;--soft:#f5f5f5;--ink:#0a3d62;--ink-fg:#fff;
        --accent:#4a90e2;--ok:#27ae60;--warn:#e67e22;--bad:#e74c3c;--ease:cubic-bezier(.2,.8,.2,1);
        position:relative;color:var(--fg);-webkit-font-smoothing:antialiased;
        font:400 13px/1.5 Inter,"Segoe UI",system-ui,-apple-system,Roboto,sans-serif}
  @media (prefers-color-scheme:dark){
    .wrap{--bg:#102030;--fg:#f2f5f8;--muted:#93a3b3;--line:#1f3448;--soft:#16293b;--ink:#4a90e2;--ink-fg:#0b1622}
  }

  /* ---------------- the button ---------------- */
  .fab{position:relative;z-index:2;width:48px;height:48px;border-radius:50%;border:0;padding:0;outline:none;cursor:pointer;
       display:grid;place-items:center;color:#fff;background:#0a3d62;
       box-shadow:inset 0 0 0 1px rgba(255,255,255,.08),0 1px 2px rgba(0,0,0,.18),0 10px 24px -8px rgba(0,0,0,.4);
       transition:transform .3s var(--ease),background-color .3s ease,box-shadow .3s}
  .fab:hover{transform:translateY(-1px) scale(1.04)}
  .fab:active{transform:scale(.95)}
  .fab:focus-visible{box-shadow:0 0 0 2px #fff,0 0 0 5px var(--accent)}

  /* 4-bar voice glyph: breathes when idle, moves with your voice, ripples while thinking */
  .glyph{display:flex;align-items:center;gap:3px;height:20px}
  .glyph i{display:block;width:3px;height:4px;border-radius:2px;background:currentColor;opacity:.5;
           animation:idle 2.4s ease-in-out infinite}
  .glyph i:nth-child(1){--h:9px;animation-delay:0s}
  .glyph i:nth-child(2){--h:15px;animation-delay:.18s}
  .glyph i:nth-child(3){--h:12px;animation-delay:.36s}
  .glyph i:nth-child(4){--h:7px;animation-delay:.54s}

  .pulse{position:absolute;inset:0;border-radius:50%;background:var(--accent);opacity:0;pointer-events:none;z-index:0}
  .ring{position:absolute;inset:-4px;border-radius:50%;opacity:0;pointer-events:none;z-index:1;transition:opacity .3s;
        background:conic-gradient(from 0deg,transparent 0 62%,var(--accent));
        -webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 2px),#000 calc(100% - 2px));
                mask:radial-gradient(farthest-side,transparent calc(100% - 2px),#000 calc(100% - 2px))}
  .badge{position:absolute;top:1px;right:1px;z-index:3;width:11px;height:11px;border-radius:50%;
         border:2px solid #fff;background:var(--warn);transform:scale(0);transition:transform .25s var(--ease)}

  /* ---- states ---- */
  .listen .fab{background:var(--accent)}
  .listen .glyph i{opacity:1;animation:eq 1s ease-in-out infinite}
  .listen .pulse{animation:pulse 1.8s ease-out infinite}
  .listen.voice .glyph i{animation:eqLoud .55s ease-in-out infinite}
  .listen.voice .pulse{animation-duration:1s}
  .think .ring{opacity:1;animation:spin .9s linear infinite}
  .think .glyph i{opacity:1;animation:wave 1.1s ease-in-out infinite}
  .speak .glyph i{opacity:1;animation:eq .8s ease-in-out infinite}
  .confirm .badge{transform:scale(1)}
  .error .badge{transform:scale(1);background:var(--bad)}
  .wake .fab{animation:wake .6s var(--ease)}
  .wake .pulse{animation:pulse .9s ease-out 1}

  /* ---------------- the conversation panel ---------------- */
  .panel{position:absolute;right:64px;top:50%;width:340px;max-height:min(560px,calc(100vh - 40px));display:flex;flex-direction:column;
         background:var(--bg);border:1px solid var(--line);border-radius:12px;overflow:hidden;
         box-shadow:0 1px 2px rgba(0,0,0,.05),0 16px 40px -12px rgba(0,0,0,.22);
         transform-origin:right center;transform:translateY(-50%) translateX(8px) scale(.98);opacity:0;pointer-events:none;
         transition:transform .24s var(--ease),opacity .18s ease}
  .panel.open{transform:translateY(-50%);opacity:1;pointer-events:auto}

  .head{display:flex;align-items:center;gap:10px;padding:11px 10px 11px 14px;border-bottom:1px solid var(--line)}
  .state{flex:none;width:8px;height:8px;border-radius:50%;color:var(--ok);background:currentColor;
         box-shadow:0 0 0 3px color-mix(in srgb,currentColor 20%,transparent);transition:color .3s}
  .listen .state{color:var(--accent)}
  .think .state{color:var(--muted);animation:fade 1.1s ease-in-out infinite}
  .confirm .state{color:var(--warn)}
  .error .state{color:var(--bad)}
  .t{flex:1;min-width:0}
  .t b{display:block;font-weight:600;font-size:13px;letter-spacing:-.01em}
  .t small{display:block;font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .icon{flex:none;width:28px;height:28px;border:0;border-radius:8px;background:transparent;color:var(--muted);
        display:grid;place-items:center;cursor:pointer;transition:background-color .15s,color .15s}
  .icon:hover{background:var(--soft);color:var(--fg)}
  .icon:focus-visible{outline:3px solid var(--accent);outline-offset:2px}

  .msgs{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:6px;scrollbar-width:thin}
  .msg{max-width:85%;padding:7px 11px;border-radius:12px;white-space:pre-wrap;word-wrap:break-word;animation:in .22s var(--ease)}
  .msg.user{align-self:flex-end;background:var(--ink);color:var(--ink-fg);border-bottom-right-radius:4px}
  .msg.agent{align-self:flex-start;background:var(--soft);color:var(--fg);border-bottom-left-radius:4px}
  .msg.sys{align-self:center;color:var(--muted);font-size:11.5px;padding:2px 0}
  /* annotated screenshot message */
  .msg.shot{max-width:100%;width:100%;padding:0;overflow:hidden;background:var(--bg);border:1px solid var(--line);
            border-bottom-left-radius:4px;align-self:flex-start;white-space:normal;box-shadow:0 2px 6px -2px rgba(0,0,0,.15)}
  .frame{position:relative;width:100%;background:var(--soft);cursor:zoom-in;overflow:hidden}
  .frame canvas,.frame svg{position:absolute;inset:0;width:100%;height:100%;display:block}
  .frame .ann{opacity:0;transition:opacity .5s ease}
  .frame.done .ann{opacity:1}
  .frame svg{pointer-events:none;transition:opacity .4s ease}
  .frame.done svg{opacity:0}
  .frame .sk{position:absolute;inset:0;background:linear-gradient(90deg,transparent,rgba(255,255,255,.5),transparent);
             animation:sk 1.2s linear infinite;transform:translateX(-100%)}
  .frame .fl{position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none}
  .frame .fl.go{animation:flash .42s ease-out}
  .pd{fill:none;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:1;stroke-dashoffset:1;opacity:.92;
      animation:draw var(--d,.9s) cubic-bezier(.45,.05,.4,1) var(--delay,0s) forwards}
  .cap{padding:8px 11px 4px;font-size:12.5px;color:var(--fg)}
  .cap .said{display:flex;gap:6px;color:var(--muted);font-style:italic}
  .cap .said svg{flex:none;margin-top:3px}
  .cap .c{display:flex;gap:6px;margin-top:4px}
  .cap .n{flex:none;min-width:16px;height:16px;padding:0 4px;border-radius:8px;color:#fff;font:700 10px/16px inherit;text-align:center}
  .acts{display:flex;gap:6px;padding:6px 11px 10px}
  .btn{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 10px;border-radius:7px;border:1px solid var(--line);
       background:var(--soft);color:var(--fg);font:500 12px/1 inherit;cursor:pointer;transition:background-color .15s}
  .btn:hover{background:var(--line)}
  .btn:focus-visible{outline:3px solid var(--accent);outline-offset:1px}
  .empty{padding:18px 6px;text-align:center;color:var(--muted);font-size:12.5px}
  .kw{display:inline-block;padding:0 6px;border:1px solid var(--line);border-radius:6px;background:var(--soft);
      color:var(--fg);font-weight:500}
  .eg{display:block;margin-top:6px;font-style:italic}

  .foot{display:flex;align-items:center;gap:9px;padding:9px 14px;border-top:1px solid var(--line);font-size:12px;color:var(--muted)}
  .bars{flex:none;display:flex;align-items:center;gap:2px;height:12px}
  .bars i{display:block;width:2px;height:3px;border-radius:1px;background:currentColor;opacity:.6}
  .live .bars i{color:var(--accent);opacity:1;animation:eqSmall .8s ease-in-out infinite}
  .bars i:nth-child(2){animation-delay:.15s}.bars i:nth-child(3){animation-delay:.3s}.bars i:nth-child(4){animation-delay:.45s}
  .typing{display:inline-flex;gap:3px;padding:3px 0}
  .typing i{width:5px;height:5px;border-radius:50%;background:var(--muted);animation:fade 1.2s infinite}
  .typing i:nth-child(2){animation-delay:.2s}.typing i:nth-child(3){animation-delay:.4s}

  @keyframes idle{0%,100%{opacity:.4}50%{opacity:.9}}
  @keyframes eq{0%,100%{height:4px}50%{height:var(--h)}}
  @keyframes eqLoud{0%,100%{height:6px}50%{height:calc(var(--h) + 5px)}}
  @keyframes eqSmall{0%,100%{height:3px}50%{height:12px}}
  @keyframes wave{0%,100%{transform:translateY(0);opacity:.5}50%{transform:translateY(-3px);opacity:1}}
  @keyframes spin{to{transform:rotate(360deg)}}
  @keyframes pulse{0%{transform:scale(1);opacity:.35}100%{transform:scale(1.7);opacity:0}}
  @keyframes wake{0%{transform:scale(1)}40%{transform:scale(1.12)}100%{transform:scale(1)}}
  @keyframes fade{0%,100%{opacity:.35}50%{opacity:1}}
  @keyframes in{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
  @keyframes draw{to{stroke-dashoffset:0}}
  @keyframes flash{from{opacity:.85}to{opacity:0}}
  @keyframes sk{to{transform:translateX(100%)}}
  @media (prefers-reduced-motion:reduce){*{animation-duration:.01ms!important;animation-iteration-count:1!important;transition:none!important}}
</style>
<div class="wrap" id="wrap">
  <div class="panel" id="panel" role="dialog" aria-label="Visual Agent conversation">
    <div class="head">
      <span class="state" aria-hidden="true"></span>
      <div class="t"><b>Visual Agent</b><small id="sub">Say “Hey Visual” to start</small></div>
      <button class="icon" id="close" aria-label="Minimise">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>
      </button>
    </div>
    <div class="msgs" id="msgs"><div class="empty" id="empty">Say <span class="kw">Hey Visual</span>, then describe what to capture.<span class="eg">“Circle the login button — it should be green.”</span></div></div>
    <div class="foot" id="foot"><span class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span id="status">Listening for “Hey Visual”</span></div>
  </div>
  <span class="pulse"></span>
  <span class="ring"></span>
  <button class="fab" id="fab" aria-label="Visual Agent"><span class="glyph" aria-hidden="true"><i></i><i></i><i></i><i></i></span></button>
  <span class="badge" aria-hidden="true"></span>
</div>`;

  (document.body || document.documentElement).appendChild(host);
  const $ = (id) => root.getElementById(id);
  const wrap = $("wrap"), panel = $("panel"), msgs = $("msgs"), empty = $("empty");
  const statusEl = $("status"), sub = $("sub"), foot = $("foot");

  // ---------------------------------------------------------------- stage: full-viewport overlay layer
  // Holds the capture animation and the screenshot preview. It is a separate, click-through layer
  // above the page (never part of it) and hides with the assistant whenever a frame is grabbed.
  document.getElementById("vva-stage-host")?.remove();
  const stageHost = document.createElement("div");
  stageHost.id = "vva-stage-host";
  stageHost.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;display:block;";
  const stage = stageHost.attachShadow({ mode: "closed" });
  stage.innerHTML = `
<style>
  :host{all:initial}
  *{box-sizing:border-box;margin:0}
  .layer,.lb{position:fixed;inset:0;font:500 13px/1.4 Inter,"Segoe UI",system-ui,-apple-system,Roboto,sans-serif;color:#fff;
         -webkit-font-smoothing:antialiased}
  /* ---- Snipping-Tool capture ---- */
  .sel{position:absolute;outline:1.5px solid rgba(255,255,255,.95);box-shadow:0 0 0 200vmax rgba(10,18,28,.42);
       transition:box-shadow .35s ease,outline-color .2s ease,background-color .3s ease}
  .sel.out{box-shadow:0 0 0 200vmax rgba(10,18,28,0)}
  .sel.taken{outline:3px solid #fff;background:rgba(255,255,255,.12);border-radius:10px;
             box-shadow:0 0 0 200vmax rgba(10,18,28,0),0 18px 40px -10px rgba(0,0,0,.55)}
  .cross{position:absolute;right:-11px;bottom:-11px;width:22px;height:22px;filter:drop-shadow(0 0 1.5px rgba(0,0,0,.9))}
  .dims{position:absolute;right:6px;bottom:6px;padding:2px 7px;border-radius:5px;background:rgba(0,0,0,.72);
        font:600 11px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:.02em;white-space:nowrap}
  .bar{position:absolute;left:50%;top:14px;display:flex;align-items:center;gap:8px;padding:7px 12px 7px 10px;border-radius:10px;
       background:rgba(32,32,36,.94);border:1px solid rgba(255,255,255,.08);box-shadow:0 10px 30px -8px rgba(0,0,0,.6);
       transform:translateX(-50%);white-space:nowrap}
  .bar .mode{display:grid;place-items:center;width:26px;height:26px;border-radius:6px;background:#4a90e2}
  .bar small{color:rgba(255,255,255,.62);font-weight:400}
  .flash{position:absolute;inset:0;background:#fff;opacity:0}
  /* ---- preview ---- */
  .lb{position:fixed;inset:0;display:flex;flex-direction:column;gap:10px;padding:16px;background:rgba(6,12,20,.9);
      pointer-events:auto;animation:fade .2s ease}
  .lb .top{display:flex;align-items:center;gap:8px}
  .lb .ttl{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13.5px}
  .lb button{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border:0;border-radius:8px;cursor:pointer;
             background:rgba(255,255,255,.12);color:#fff;font:500 12.5px/1 inherit}
  .lb button:hover{background:rgba(255,255,255,.2)}
  .lb button.pri{background:#1557a6}
  .lb button.pri:hover{background:#0a3d62}
  .lb button:focus-visible{outline:3px solid #4a90e2;outline-offset:2px}
  .lb .body{flex:1;min-height:0;display:flex;align-items:center;justify-content:center}
  .lb canvas{max-width:100%;max-height:100%;border-radius:8px;box-shadow:0 20px 60px -10px rgba(0,0,0,.6);animation:pop .3s cubic-bezier(.34,1.56,.64,1)}
  @keyframes fade{from{opacity:0}}
  @keyframes pop{from{transform:scale(.94);opacity:0}}
  @media (prefers-reduced-motion:reduce){*{animation-duration:.01ms!important;transition:none!important}}
</style>`;
  (document.body || document.documentElement).appendChild(stageHost);

  const SVG_NS = "http://www.w3.org/2000/svg";
  const ICON_MIC = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3"/></svg>';
  const ICON_DL = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M5 21h14"/></svg>';
  const ICON_EYE = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------------------------------------------------------------- capture animation
  let snip = null; // { el, timers[] }
  function abortSnip() {
    if (!snip) return;
    snip.timers.forEach(clearTimeout);
    snip.el.remove();
    snip = null;
  }
  function playSnip(w, h) {
    // only on the tab people are looking at (the shared one), and only after the frame was grabbed
    if (document.visibilityState !== "visible" || !running || !sharing) return;
    abortSnip();
    const el = document.createElement("div");
    el.className = "layer";
    el.innerHTML = `
      <div class="bar"><span class="mode"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/></svg></span>Snip <small>· shared tab</small></div>
      <div class="sel"><span class="dims"></span><svg class="cross" viewBox="0 0 22 22" aria-hidden="true"><path d="M11 0v22M0 11h22" stroke="#fff" stroke-width="1.5"/></svg></div>
      <div class="flash"></div>`;
    stage.appendChild(el);
    const timers = [];
    snip = { el, timers };
    const sel = el.querySelector(".sel"), bar = el.querySelector(".bar"), flash = el.querySelector(".flash");
    const dims = el.querySelector(".dims");
    const W = innerWidth, H = innerHeight;
    const later = (ms, fn) => timers.push(setTimeout(fn, ms));

    if (reduceMotion()) {
      Object.assign(sel.style, { left: "0px", top: "0px", width: W + "px", height: H + "px" });
      dims.textContent = `${w || W} × ${h || H}`;
      later(500, abortSnip);
      return;
    }
    // 1. dim + toolbar, 2. rubber-band selection drags out to the full tab with live pixel size,
    // 3. shutter flash, 4. the snip shrinks into the assistant button.
    bar.animate([{ transform: "translate(-50%,-140%)", opacity: 0 }, { transform: "translate(-50%,0)", opacity: 1 }],
                { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)", fill: "both" });
    const x0 = W * 0.3, y0 = H * 0.28;
    sel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, fill: "both" });
    const drag = sel.animate(
      [{ left: x0 + "px", top: y0 + "px", width: "0px", height: "0px" },
       { left: x0 * 0.35 + "px", top: y0 * 0.4 + "px", width: W * 0.5 + "px", height: H * 0.45 + "px", offset: 0.45 },
       { left: "0px", top: "0px", width: W + "px", height: H + "px" }],
      { duration: 620, delay: 200, easing: "cubic-bezier(.3,.1,.25,1)", fill: "both" });
    let captured = false;
    const tick = () => {
      if (!snip || snip.el !== el || captured) return;
      const r = sel.getBoundingClientRect();
      const sx = (w || W) / W, sy = (h || H) / H;
      dims.textContent = `${Math.round(r.width * sx)} × ${Math.round(r.height * sy)}`;
      if (drag.playState !== "finished") requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    later(860, () => {
      captured = true;
      flash.animate([{ opacity: 0.8 }, { opacity: 0 }], { duration: 280, easing: "ease-out" });
      sel.querySelector(".cross").style.display = "none";
      dims.textContent = `${w || W} × ${h || H}`;
    });
    later(1000, () => {
      bar.animate([{ opacity: 1 }, { opacity: 0, transform: "translate(-50%,-140%)" }], { duration: 220, fill: "forwards" });
      sel.classList.add("taken");
      // fly to the docked assistant (right edge, vertically centred)
      const tx = W - 44 - W / 2, ty = 0;
      sel.animate(
        [{ transform: "none", opacity: 1 },
         { transform: "translate(0,0) scale(.86)", opacity: 1, offset: 0.25 },
         { transform: `translate(${tx}px,${ty}px) scale(.05)`, opacity: 0.2 }],
        { duration: 620, easing: "cubic-bezier(.6,0,.3,1)", fill: "forwards" });
    });
    later(1600, () => {
      abortSnip();
      if (host.style.display !== "none") wakeAnimation(); // the button "receives" the snip
    });
  }

  // ---------------------------------------------------------------- annotated screenshot in the chat
  function getImage(path) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: "vva.image", path }, (r) => {
        if (chrome.runtime.lastError || !r || !r.ok) return reject(new Error((r && r.error) || "image unavailable"));
        const bin = atob(r.b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const blob = new Blob([bytes], { type: r.mime });
        // decoded off the DOM (canvas), so the page's img-src CSP never applies
        createImageBitmap(blob).then((bitmap) => resolve({ blob, bitmap }), reject);
      });
    });
  }
  function bitmapCanvas(bitmap, maxW) {
    const c = document.createElement("canvas");
    const k = Math.min(1, maxW / bitmap.width);
    c.width = Math.max(1, Math.round(bitmap.width * k));
    c.height = Math.max(1, Math.round(bitmap.height * k));
    const ctx = c.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, c.width, c.height);
    return c;
  }
  function saveBlob(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  function addShotMsg(m) {
    const W = m.width || 1280, H = m.height || 800;
    const marks = Array.isArray(m.marks) ? m.marks : [];
    empty.style.display = "none";
    removeTyping();
    const el = document.createElement("div");
    el.className = "msg shot";
    const frame = document.createElement("div");
    frame.className = "frame";
    frame.style.aspectRatio = `${W} / ${H}`;
    frame.innerHTML = '<div class="sk"></div>';
    frame.setAttribute("role", "button");
    frame.tabIndex = 0;
    frame.setAttribute("aria-label", "Preview annotated screenshot");
    const cap = document.createElement("div");
    cap.className = "cap";
    if (m.transcription) {
      const said = document.createElement("p");
      said.className = "said";
      said.innerHTML = ICON_MIC;
      said.append(`“${m.transcription}”`);
      cap.appendChild(said);
    }
    marks.forEach((a, i) => {
      if (!a.comment || !String(a.comment).trim()) return;
      const row = document.createElement("p");
      row.className = "c";
      const n = document.createElement("span");
      n.className = "n";
      n.style.background = a.color || "#EF4444";
      n.textContent = String(i + 1);
      const t = document.createElement("span");
      t.textContent = (a.element_name ? a.element_name + ": " : "") + a.comment;
      row.append(n, t);
      cap.appendChild(row);
    });
    const acts = document.createElement("div");
    acts.className = "acts";
    acts.innerHTML = `<button class="btn" data-a="pv">${ICON_EYE}Preview</button><button class="btn" data-a="dl">${ICON_DL}Download</button>`;
    el.append(frame, cap, acts);
    msgs.appendChild(el);
    while (msgs.children.length > 40) msgs.removeChild(msgs.children[1]);
    msgs.scrollTop = msgs.scrollHeight;

    const short = String(m.report_id || "report").slice(0, 8);
    const imgs = Promise.all([getImage(m.original_url), getImage(m.annotated_url)]);
    imgs.catch(() => { frame.innerHTML = ""; frame.style.display = "none"; });
    const preview = () => imgs.then(([orig, ann]) => openLightbox(m.title || "Annotated screenshot", orig, ann, short)).catch(() => {});
    frame.addEventListener("click", preview);
    frame.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); preview(); } });
    acts.querySelector('[data-a="pv"]').addEventListener("click", preview);
    acts.querySelector('[data-a="dl"]').addEventListener("click", () =>
      imgs.then(([, ann]) => saveBlob(ann.blob, `report-${short}-annotated.png`)).catch(() => {}));

    imgs.then(([orig, ann]) => {
      const base = bitmapCanvas(orig.bitmap, 720);
      const top = bitmapCanvas(ann.bitmap, 720);
      top.className = "ann";
      const fl = document.createElement("div");
      fl.className = "fl";
      frame.replaceChildren(base, top, fl);
      void fl.offsetWidth;
      fl.classList.add("go"); // shutter
      const P = globalThis.vvaPencil;
      const groups = P
        ? marks.map((a, i) => ({ color: a.color || "#EF4444", strokes: P.pencilStrokesFor(a, i + 1, W, H) }))
            .filter((g) => g.strokes.length)
        : [];
      if (!groups.length || reduceMotion()) { frame.classList.add("done"); return; }
      // trace the coloured-pencil stroke over the captured frame, then reveal the baked copy
      const svg = document.createElementNS(SVG_NS, "svg");
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
      svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
      svg.setAttribute("aria-hidden", "true");
      const sw = P.strokeFor(W, H) * 1.25;
      svg.innerHTML = `<defs><filter id="pc" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="${sw * 0.6}" result="d"/><feComposite in="d" in2="n" operator="arithmetic" k1="0" k2="1" k3="-0.25" k4="0"/></filter></defs>`;
      const PER = 900;
      groups.forEach(({ color, strokes }, gi) => {
        strokes.forEach((stroke, pi) => {
          const path = document.createElementNS(SVG_NS, "path");
          path.setAttribute("d", P.strokeToPath(stroke));
          path.setAttribute("pathLength", "1");
          path.setAttribute("class", "pd");
          path.setAttribute("stroke", color);
          path.setAttribute("stroke-width", String(sw));
          path.setAttribute("filter", "url(#pc)");
          path.style.setProperty("--d", `${PER / strokes.length}ms`);
          path.style.setProperty("--delay", `${300 + gi * PER + (pi * PER) / strokes.length}ms`);
          svg.appendChild(path);
        });
      });
      frame.appendChild(svg);
      setTimeout(() => frame.classList.add("done"), 300 + groups.length * PER + 250);
    });
  }

  let lightbox = null;
  function closeLightbox() {
    if (!lightbox) return;
    lightbox.el.remove();
    removeEventListener("keydown", lightbox.onKey, true);
    lightbox.prev?.focus?.();
    lightbox = null;
  }
  function openLightbox(title, orig, ann, short) {
    closeLightbox();
    const el = document.createElement("div");
    el.className = "lb";
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.setAttribute("aria-label", "Screenshot preview");
    el.innerHTML = `<div class="top"><p class="ttl"></p><button data-a="tg" aria-pressed="false">Show original</button><button class="pri" data-a="dl">${ICON_DL}Download</button><button data-a="x" aria-label="Close preview">✕</button></div><div class="body"></div>`;
    el.querySelector(".ttl").textContent = title;
    const body = el.querySelector(".body");
    let showOrig = false;
    const paint = () => body.replaceChildren(bitmapCanvas(showOrig ? orig.bitmap : ann.bitmap, 4096));
    paint();
    el.querySelector('[data-a="tg"]').addEventListener("click", (e) => {
      showOrig = !showOrig;
      e.currentTarget.textContent = showOrig ? "Show annotated" : "Show original";
      e.currentTarget.setAttribute("aria-pressed", String(showOrig));
      paint();
    });
    el.querySelector('[data-a="dl"]').addEventListener("click", () =>
      saveBlob(showOrig ? orig.blob : ann.blob, `report-${short}-${showOrig ? "original" : "annotated"}.png`));
    el.querySelector('[data-a="x"]').addEventListener("click", closeLightbox);
    el.addEventListener("click", (e) => { if (e.target === el || e.target === body) closeLightbox(); });
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); closeLightbox(); } };
    addEventListener("keydown", onKey, true);
    stage.appendChild(el);
    lightbox = { el, onKey, prev: document.activeElement };
    el.querySelector('[data-a="x"]').focus();
  }

  let running = false, sharing = false, hiddenUntil = 0, state = "IDLE";
  let userClosed = false, collapseTimer = null, wakeTimer = null, speakTimer = null, typingEl = null;

  const STATUS = {
    WAITING_FOR_WAKE_WORD: ["Listening for “Hey Visual”", ""],
    RECORDING: ["I'm listening…", "listen"],
    TRANSCRIBING: ["Understanding…", "think"],
    CAPTURING_SCREEN: ["Capturing the screen…", "think"],
    ANALYZING_SCREEN: ["Finding the element…", "think"],
    ANNOTATING: ["Annotating…", "think"],
    AWAITING_CONFIRMATION: ["Draft ready — say “save it” or edit in the agent tab", "confirm"],
    SAVING_REPORT: ["Saving the report…", "think"],
    COMPLETED: ["Report saved", ""],
    ERROR: ["Something went wrong", "error"],
    IDLE: ["Starting…", "think"],
  };

  // ---------------------------------------------------------------- visibility
  function render() {
    const now = Date.now();
    const visible = running && sharing && now >= hiddenUntil;
    host.style.display = visible ? "block" : "none";
    // the overlay layer (capture animation, preview) must never be in a captured frame either
    const stageVisible = now >= hiddenUntil;
    stageHost.style.display = stageVisible ? "block" : "none";
    if (!stageVisible) abortSnip();
  }
  function hideForCapture(ms) { // keep the assistant out of screenshots
    hiddenUntil = Date.now() + ms;
    render();
    setTimeout(render, ms + 20);
  }

  // ---------------------------------------------------------------- panel + chat
  function openPanel(force) {
    if (userClosed && !force) return;
    panel.classList.add("open");
    clearTimeout(collapseTimer);
  }
  function scheduleCollapse(ms) {
    clearTimeout(collapseTimer);
    collapseTimer = setTimeout(() => {
      if (state === "WAITING_FOR_WAKE_WORD" || state === "COMPLETED") panel.classList.remove("open");
    }, ms);
  }
  function addMsg(role, text) {
    if (!text) return;
    empty.style.display = "none";
    removeTyping();
    const el = document.createElement("div");
    el.className = "msg " + role;
    el.textContent = text;
    msgs.appendChild(el);
    while (msgs.children.length > 40) msgs.removeChild(msgs.children[1]);
    msgs.scrollTop = msgs.scrollHeight;
  }
  function showTyping() {
    if (typingEl) return;
    typingEl = document.createElement("div");
    typingEl.className = "msg agent";
    typingEl.innerHTML = '<span class="typing"><i></i><i></i><i></i></span>';
    msgs.appendChild(typingEl);
    msgs.scrollTop = msgs.scrollHeight;
  }
  function removeTyping() {
    if (typingEl) { typingEl.remove(); typingEl = null; }
  }

  function setMood(cls) {
    wrap.classList.remove("listen", "think", "confirm", "error");
    if (cls) wrap.classList.add(cls);
  }

  function setState(s, detail) {
    state = s;
    const [label, mood] = STATUS[s] || [s, "think"];
    statusEl.textContent = s === "ERROR" && detail ? detail : label;
    foot.classList.toggle("live", s === "RECORDING");
    const SHORT = { RECORDING: "Listening…", WAITING_FOR_WAKE_WORD: "Say “Hey Visual” to start",
                    AWAITING_CONFIRMATION: "Draft ready", ERROR: "Something went wrong" };
    sub.textContent = SHORT[s] || label;
    setMood(mood);
    if (["TRANSCRIBING", "ANALYZING_SCREEN", "ANNOTATING", "CAPTURING_SCREEN"].includes(s)) showTyping();
    if (s === "WAITING_FOR_WAKE_WORD" || s === "COMPLETED") scheduleCollapse(9000);
    else if (s !== "IDLE") openPanel();
  }

  function wakeAnimation() {
    wrap.classList.remove("wake");
    void wrap.offsetWidth; // restart CSS animations
    wrap.classList.add("wake");
    clearTimeout(wakeTimer);
    wakeTimer = setTimeout(() => wrap.classList.remove("wake"), 1500);
  }

  function speaking(text) {
    wrap.classList.add("speak");
    clearTimeout(speakTimer);
    speakTimer = setTimeout(() => wrap.classList.remove("speak"), Math.min(9000, 900 + text.length * 65));
  }

  // ---------------------------------------------------------------- events from the agent
  function onEvent(m) {
    if (!m || !m.type || !host.isConnected) return; // an older injected copy stays silent
    switch (m.type) {
      case "agent.stopped":
        running = false;
        break;
      case "agent.state":
        running = true;
        if (typeof m.screen_sharing === "boolean") sharing = m.screen_sharing;
        setState(m.state, m.detail);
        if (m.state === "CAPTURING_SCREEN") hideForCapture(1500);
        break;
      case "wake.detected":
        running = true;
        userClosed = false;
        wakeAnimation();
        openPanel(true);
        addMsg("sys", "Listening…");
        break;
      case "recording.started":
        if (m.followup) { openPanel(); statusEl.textContent = "Your turn — I'm listening (no wake word needed)"; }
        break;
      case "vad.speech":
        wrap.classList.toggle("voice", !!m.active && state === "RECORDING");
        break;
      case "recording.ended":
        hideForCapture(1200); // the frame is grabbed right after you stop speaking
        break;
      case "screenshot.request":
        hideForCapture(1200);
        break;
      case "transcription.result":
        addMsg("user", m.text);
        showTyping();
        break;
      case "agent.say":
        addMsg("agent", m.text);
        speaking(m.text);
        openPanel();
        break;
      case "screenshot.captured":
        playSnip(m.width, m.height);
        break;
      case "draft.ready":
        if (m.annotated_url && m.original_url) {
          addShotMsg(m);
          openPanel();
        }
        break;
      case "error":
        removeTyping();
        break;
    }
    render();
  }

  // ---------------------------------------------------------------- interactions
  $("fab").addEventListener("click", () => {
    if (panel.classList.contains("open")) { panel.classList.remove("open"); userClosed = true; }
    else { userClosed = false; openPanel(true); }
  });
  $("close").addEventListener("click", () => { panel.classList.remove("open"); userClosed = true; });

  chrome.runtime.onMessage.addListener((m) => onEvent(m));
  chrome.runtime.sendMessage({ type: "vva.hello" }, (last) => {
    void chrome.runtime.lastError;
    if (last) onEvent(last);
  });
})();
