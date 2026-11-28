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
  /* Jarvis glass palette: near-black ink, indigo accent, peach→coral→indigo gradient for the button */
  .wrap{--bg:#fff;--fg:#1a1a1a;--muted:#666666;--line:#e8e8e8;--soft:#f5f5f5;--ink:#111117;--ink-fg:#fff;
        --accent:#5b5bf6;--ok:#27ae60;--warn:#e67e22;--bad:#e74c3c;--ease:cubic-bezier(.2,.8,.2,1);
        position:relative;color:var(--fg);-webkit-font-smoothing:antialiased;
        font:400 13px/1.5 Inter,"Segoe UI",system-ui,-apple-system,Roboto,sans-serif}
  @media (prefers-color-scheme:dark){
    .wrap{--bg:#161722;--fg:#f2f5f8;--muted:#93a3b3;--line:#262838;--soft:#1a1b28;--ink:#5b5bf6;--ink-fg:#0b0c12}
  }

  /* ---------------- the button ---------------- */
  .fab{position:relative;z-index:2;width:48px;height:48px;border-radius:50%;border:0;padding:0;outline:none;cursor:pointer;
       display:grid;place-items:center;color:#fff;background:radial-gradient(70% 60% at 30% 22%,rgba(255,255,255,.55),transparent 45%),radial-gradient(90% 90% at 20% 10%,#ffb37a,transparent 60%),linear-gradient(160deg,#ff7a7a,#5b5bf6 70%);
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
  .msg{flex:none;max-width:85%;padding:7px 11px;border-radius:12px;white-space:pre-wrap;word-wrap:break-word;animation:in .22s var(--ease)}
  .msg.user{align-self:flex-end;background:var(--ink);color:var(--ink-fg);border-bottom-right-radius:4px}
  .msg.agent{align-self:flex-start;background:var(--soft);color:var(--fg);border-bottom-left-radius:4px}
  .msg.sys{align-self:center;color:var(--muted);font-size:11.5px;padding:2px 0}
  /* annotated screenshot message */
  .msg.shot{max-width:100%;width:100%;padding:0;overflow:hidden;background:var(--bg);border:1px solid var(--line);
            border-bottom-left-radius:4px;align-self:flex-start;white-space:normal;box-shadow:0 2px 6px -2px rgba(0,0,0,.15)}
  .hd{display:flex;align-items:center;gap:7px;padding:8px 11px;border-bottom:1px solid var(--line);font-size:12.5px;min-width:0}
  .hd b{font-weight:600;white-space:nowrap}
  .hd small{min-width:0;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .st{flex:none;display:grid;place-items:center;width:18px;height:18px;border-radius:50%;color:#fff;background:var(--accent);
      font-weight:700;font-size:11px;line-height:1;transition:background-color .3s}
  .st i{width:6px;height:6px;border-radius:50%;background:#fff;animation:fade 1s ease-in-out infinite}
  .hd[data-k="ok"] .st{background:var(--ok);animation:pop .4s cubic-bezier(.34,1.56,.64,1)}
  .hd[data-k="err"] .st{background:var(--bad)}
  .badge2{flex:none;margin-left:auto;padding:1px 8px;border-radius:999px;font-size:11px;font-weight:600;
          background:color-mix(in srgb,var(--ok) 15%,transparent);color:var(--ok);animation:pop .35s cubic-bezier(.34,1.56,.64,1)}
  .msg.shot.discarded{border-style:dashed;box-shadow:none}
  .gone{padding:8px 11px;color:var(--muted);font-size:12px}
  .frame{position:relative;width:100%;background:var(--soft);cursor:zoom-in;overflow:hidden}
  .frame canvas,.frame svg,.frame .mk{position:absolute;inset:0;width:100%;height:100%;display:block}
  .frame .ann{opacity:0;transition:opacity .8s ease}
  .frame.done .ann{opacity:1}
  .frame .sk{position:absolute;inset:0;background:linear-gradient(90deg,transparent,rgba(255,255,255,.5),transparent);
             animation:sk 1.2s linear infinite;transform:translateX(-100%)}
  .frame .grid,.frame .sbeam{display:none}
  .frame.scanning .thumb{filter:brightness(.82) saturate(.85)}
  .frame.scanning .grid{display:block;position:absolute;inset:0;opacity:.9;
     background-image:linear-gradient(rgba(74,144,226,.16) 1px,transparent 1px),linear-gradient(90deg,rgba(74,144,226,.16) 1px,transparent 1px);
     background-size:14px 14px;-webkit-mask-image:radial-gradient(ellipse,#000 40%,transparent 85%);mask-image:radial-gradient(ellipse,#000 40%,transparent 85%)}
  .frame.scanning .sbeam{display:block;position:absolute;left:0;right:0;height:30%;animation:scan 1.6s ease-in-out infinite alternate;
     background:linear-gradient(to bottom,transparent,rgba(74,144,226,.18) 70%,rgba(160,210,255,.95) 97%,transparent)}
  .frame.failed{outline:2px solid var(--bad);outline-offset:-2px}
  .mk{transition:opacity .5s ease}
  .mk.out{opacity:0}
  .co{position:absolute;max-width:56%;display:flex;gap:4px;padding:3px 6px;border-radius:6px;transform:translateY(-50%) scale(.6);opacity:0;
      background:rgba(11,26,42,.93);color:#fff;font-weight:500;font-size:9.5px;line-height:1.3;box-shadow:0 0 0 1px var(--c),0 6px 16px -6px var(--c);
      transition:transform .4s cubic-bezier(.34,1.56,.64,1),opacity .2s}
  .co.in{transform:translateY(-50%) scale(1);opacity:1}
  .co.r{transform-origin:left center}.co.l{transform-origin:right center}
  .co::before{content:"";position:absolute;top:50%;width:6px;height:6px;background:rgba(11,26,42,.93);box-shadow:0 0 0 1px var(--c);
      transform:translateY(-50%) rotate(45deg)}
  .co.r::before{left:-3px}.co.l::before{right:-3px}
  .co .n{flex:none;min-width:12px;height:12px;padding:0 3px;border-radius:6px;background:var(--c);font-weight:700;font-size:8.5px;line-height:12px;text-align:center;color:#fff}
  .err{color:var(--bad);font-size:12px}
  .cap{padding:8px 11px 4px;font-size:12.5px;color:var(--fg)}
  .cap .said{display:flex;gap:6px;color:var(--muted);font-style:italic}
  .cap .said svg{flex:none;margin-top:3px}
  .cap .c{display:flex;gap:6px;margin-top:4px}
  .cap .n{flex:none;min-width:16px;height:16px;padding:0 4px;border-radius:8px;color:#fff;font-weight:700;font-size:10px;line-height:16px;text-align:center}
  .acts{display:flex;gap:6px;padding:6px 11px 10px}
  .acts[hidden]{display:none}
  .btn{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 10px;border-radius:7px;border:1px solid var(--line);
       background:var(--soft);color:var(--fg);font-weight:500;font-size:12px;line-height:1;cursor:pointer;transition:background-color .15s}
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
  @keyframes sk{to{transform:translateX(100%)}}
  @keyframes scan{from{top:-30%}to{top:100%}}
  @keyframes pop{from{transform:scale(.3)}}
  @media (prefers-reduced-motion:reduce){*{animation-duration:.01ms!important;animation-iteration-count:1!important;transition:none!important}}
</style>
<div class="wrap" id="wrap">
  <div class="panel" id="panel" role="dialog" aria-label="Jarvis conversation">
    <div class="head">
      <span class="state" aria-hidden="true"></span>
      <div class="t"><b>Jarvis</b><small id="sub">Say “Hey Jarvis” to start</small></div>
      <button class="icon" id="close" aria-label="Minimise">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>
      </button>
    </div>
    <div class="msgs" id="msgs"><div class="empty" id="empty">Say <span class="kw">Hey Jarvis</span>, then describe what to capture.<span class="eg">“Circle the login button — it should be green.”</span></div></div>
    <div class="foot" id="foot"><span class="bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span id="status">Listening for “Hey Jarvis”</span></div>
  </div>
  <span class="pulse"></span>
  <span class="ring"></span>
  <button class="fab" id="fab" aria-label="Jarvis"><span class="glyph" aria-hidden="true"><i></i><i></i><i></i><i></i></span></button>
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
  .bar .mode{display:grid;place-items:center;width:26px;height:26px;border-radius:6px;background:#5b5bf6}
  .bar small{color:rgba(255,255,255,.62);font-weight:400}
  .flash{position:absolute;inset:0;background:#fff;opacity:0}
  .frz{position:absolute;inset:0;overflow:hidden;transform-origin:center}
  .frz canvas{width:100%;height:100%;display:block}
  .bar .rec{width:7px;height:7px;border-radius:50%;background:#ff4d4f;box-shadow:0 0 0 3px rgba(255,77,79,.25);animation:rec 1s ease-in-out infinite}
  .sel{outline-color:#8cc4ff;box-shadow:0 0 0 200vmax rgba(10,18,28,.42),0 0 22px 2px rgba(74,144,226,.55)}
  .sel.shot{outline:2px solid #fff;box-shadow:0 0 0 200vmax rgba(10,18,28,.18),0 0 26px 4px rgba(74,144,226,.6)}
  .bk{position:absolute;width:26px;height:26px;border:0 solid #8cc4ff;opacity:0;filter:drop-shadow(0 0 6px rgba(74,144,226,.95));
      transition:opacity .2s,transform .35s cubic-bezier(.34,1.56,.64,1)}
  .bk.tl{left:10px;top:10px;border-width:3px 0 0 3px;border-top-left-radius:8px;transform:translate(-14px,-14px)}
  .bk.tr{right:10px;top:10px;border-width:3px 3px 0 0;border-top-right-radius:8px;transform:translate(14px,-14px)}
  .bk.bl{left:10px;bottom:10px;border-width:0 0 3px 3px;border-bottom-left-radius:8px;transform:translate(-14px,14px)}
  .bk.br{right:10px;bottom:10px;border-width:0 3px 3px 0;border-bottom-right-radius:8px;transform:translate(14px,14px)}
  .sel.shot .bk{opacity:1;transform:none}
  .sel.taken .bk,.sel.taken .dims{opacity:0}
  .beam{position:absolute;left:0;right:0;top:-12%;height:12%;opacity:0;pointer-events:none;
        background:linear-gradient(to bottom,transparent,rgba(74,144,226,.16) 70%,rgba(160,210,255,.95) 97%,transparent);
        box-shadow:0 8px 20px -8px rgba(74,144,226,.9)}
  @keyframes rec{50%{opacity:.35}}
  /* ---- marking on the tab (over a frozen copy of the screenshot) ---- */
  .tm{transform-origin:center;overflow:hidden;box-shadow:inset 0 0 0 3px rgba(74,144,226,.55),inset 0 0 60px rgba(74,144,226,.25)}
  .tm canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
  .tm .fin{opacity:0;transition:opacity .8s ease}
  .tm .fin.in{opacity:1}
  .mkw{position:absolute;inset:0}
  .mk{position:absolute;inset:0;transition:opacity .5s ease}
  .mk svg{position:absolute;inset:0;width:100%;height:100%}
  .mk.out{opacity:0}
  .chip{position:absolute;left:50%;top:14px;display:flex;align-items:center;gap:8px;padding:7px 14px 7px 9px;border-radius:999px;
        background:rgba(18,24,32,.92);border:1px solid rgba(255,255,255,.1);box-shadow:0 10px 30px -8px rgba(0,0,0,.6);
        transform:translateX(-50%);white-space:nowrap}
  .chip small{color:rgba(255,255,255,.62);font-weight:400}
  .chip .dot{display:grid;place-items:center;width:18px;height:18px;border-radius:50%;background:#5b5bf6;color:#fff;
             box-shadow:0 0 0 4px rgba(74,144,226,.25);animation:rec 1s ease-in-out infinite}
  .chip.ok .dot{background:#27ae60;box-shadow:0 0 0 4px rgba(39,174,96,.25);animation:none}
  .co{position:absolute;max-width:34%;display:flex;gap:7px;padding:7px 11px;border-radius:10px;transform:translateY(-50%) scale(.6);opacity:0;
      background:rgba(11,26,42,.94);color:#fff;font-weight:500;font-size:13.5px;line-height:1.35;
      box-shadow:0 0 0 1.5px var(--c),0 12px 28px -8px var(--c);transition:transform .45s cubic-bezier(.34,1.56,.64,1),opacity .2s}
  .co.in{transform:translateY(-50%) scale(1);opacity:1}
  .co.r{transform-origin:left center}.co.l{transform-origin:right center}
  .co::before{content:"";position:absolute;top:50%;width:10px;height:10px;background:rgba(11,26,42,.94);box-shadow:0 0 0 1.5px var(--c);
      transform:translateY(-50%) rotate(45deg)}
  .co.r::before{left:-5px}.co.l::before{right:-5px}
  .co .n{flex:none;min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:var(--c);font-weight:700;font-size:12px;
         line-height:20px;text-align:center;color:#fff}
  /* ---- preview ---- */
  .lb{position:fixed;inset:0;display:flex;flex-direction:column;gap:10px;padding:16px;background:rgba(6,12,20,.9);
      pointer-events:auto;animation:fade .2s ease}
  .lb .top{display:flex;align-items:center;gap:8px}
  .lb .ttl{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13.5px}
  .lb button{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border:0;border-radius:8px;cursor:pointer;
             background:rgba(255,255,255,.12);color:#fff;font-weight:500;font-size:12.5px;line-height:1}
  .lb button:hover{background:rgba(255,255,255,.2)}
  .lb button.pri{background:#1557a6}
  .lb button.pri:hover{background:#111117}
  .lb button:focus-visible{outline:3px solid #5b5bf6;outline-offset:2px}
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
  // Timeline shared with the agent app (frontend/lib/capturePlan.ts) so both feel the same.
  const LEAD_MS = 350, STROKE_MS = 1500, CALLOUT_MS = 650, REVEAL_MS = 900;
  const ICON_CAM = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z"/><circle cx="12" cy="13" r="3"/></svg>';
  const ICON_OK = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';

  function b64Bitmap(r) {
    const bin = atob(r.b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const blob = new Blob([bytes], { type: r.mime });
    // decoded off the DOM (canvas), so the page's img-src CSP never applies
    return createImageBitmap(blob).then((bitmap) => ({ blob, bitmap }));
  }

  /** A still of the tab as it looks right now (our own UI hidden), for the freeze effect. */
  function freezeFrame() {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (!done) { done = true; render(); resolve(v); } };
      host.style.display = "none";
      stageHost.style.display = "none";
      requestAnimationFrame(() => requestAnimationFrame(() => {
        try {
          chrome.runtime.sendMessage({ type: "vva.freeze" }, (r) => {
            if (chrome.runtime.lastError || !r || !r.ok) return finish(null);
            b64Bitmap(r).then((x) => finish(x.bitmap), () => finish(null));
          });
        } catch { finish(null); }
      }));
      setTimeout(() => finish(null), 900); // never hold the animation hostage
    });
  }

  function viewportCanvas(bitmap) {
    const c = document.createElement("canvas");
    const dpr = Math.min(2, devicePixelRatio || 1);
    c.width = Math.round(innerWidth * dpr);
    c.height = Math.round(innerHeight * dpr);
    c.getContext("2d").drawImage(bitmap, 0, 0, c.width, c.height);
    return c;
  }

  let snip = null; // { el, timers[] }
  function abortSnip() {
    if (!snip) return;
    snip.timers.forEach(clearTimeout);
    snip.el.remove();
    snip = null;
  }
  async function playSnip(w, h) {
    // only on the tab people are looking at (the shared one), and only after the frame was grabbed
    if (document.visibilityState !== "visible" || !running || !sharing) return;
    abortSnip();
    const token = {};
    snip = { el: document.createElement("div"), timers: [], token };
    const frozen = reduceMotion() ? null : await freezeFrame();
    if (!snip || snip.token !== token) return; // a new frame grab cancelled us
    if (frozen && pendingShot) pendingShot.setThumb(frozen);
    const el = snip.el;
    el.className = "layer";
    el.innerHTML = `
      <div class="frz"></div>
      <div class="bar"><span class="mode">${ICON_CAM}</span><span class="rec"></span>Capturing <small>· shared tab · ${w || innerWidth}×${h || innerHeight}</small></div>
      <div class="sel"><span class="dims"></span><svg class="cross" viewBox="0 0 22 22" aria-hidden="true"><path d="M11 0v22M0 11h22" stroke="#fff" stroke-width="1.5"/></svg>
        <i class="bk tl"></i><i class="bk tr"></i><i class="bk bl"></i><i class="bk br"></i><div class="beam"></div></div>
      <div class="flash"></div>`;
    stage.appendChild(el);
    const timers = snip.timers;
    const sel = el.querySelector(".sel"), bar = el.querySelector(".bar"), flash = el.querySelector(".flash");
    const dims = el.querySelector(".dims"), frz = el.querySelector(".frz"), beam = el.querySelector(".beam");
    const W = innerWidth, H = innerHeight;
    const later = (ms, fn) => timers.push(setTimeout(fn, ms));
    if (frozen) frz.appendChild(viewportCanvas(frozen));

    if (reduceMotion()) {
      Object.assign(sel.style, { left: "0px", top: "0px", width: W + "px", height: H + "px" });
      dims.textContent = `${w || W} × ${h || H}`;
      later(500, abortSnip);
      return;
    }
    // 1. the tab freezes (a still, over the page), camera indicator drops in
    frz.animate([{ filter: "brightness(1.18) saturate(1.25)", transform: "scale(1.012)" }, { filter: "none", transform: "none" }],
                { duration: 650, easing: "cubic-bezier(.2,.8,.2,1)", fill: "both" });
    bar.animate([{ transform: "translate(-50%,-140%)", opacity: 0 }, { transform: "translate(-50%,0)", opacity: 1 }],
                { duration: 300, easing: "cubic-bezier(.2,.8,.2,1)", fill: "both" });
    // 2. glowing selection drags out to the whole tab with a live pixel size
    const x0 = W * 0.3, y0 = H * 0.28;
    sel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, fill: "both" });
    const drag = sel.animate(
      [{ left: x0 + "px", top: y0 + "px", width: "0px", height: "0px" },
       { left: x0 * 0.35 + "px", top: y0 * 0.4 + "px", width: W * 0.5 + "px", height: H * 0.45 + "px", offset: 0.45 },
       { left: "0px", top: "0px", width: W + "px", height: H + "px" }],
      { duration: 600, delay: 150, easing: "cubic-bezier(.3,.1,.25,1)", fill: "both" });
    let captured = false;
    const tick = () => {
      if (!snip || snip.el !== el || captured) return;
      const r = sel.getBoundingClientRect();
      dims.textContent = `${Math.round(r.width * ((w || W) / W))} × ${Math.round(r.height * ((h || H) / H))}`;
      if (drag.playState !== "finished") requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    // 3. shutter: flash, corner brackets snap in with a glow, a scan beam sweeps the capture
    later(780, () => {
      captured = true;
      flash.animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 320, easing: "ease-out" });
      sel.classList.add("shot");
      sel.querySelector(".cross").style.display = "none";
      dims.textContent = `${w || W} × ${h || H}`;
      beam.animate([{ top: "-12%", opacity: 1 }, { top: "100%", opacity: 1 }], { duration: 800, easing: "cubic-bezier(.45,.05,.4,1)", fill: "both" });
    });
    // 4. the frozen snip shrinks and flies into the assistant, where inspection continues
    later(1560, () => {
      bar.animate([{ opacity: 1 }, { opacity: 0, transform: "translate(-50%,-140%)" }], { duration: 220, fill: "forwards" });
      sel.classList.add("taken");
      const tx = W - 44 - W / 2;
      const fly = [{ transform: "none", opacity: 1, borderRadius: "0px" },
                   { transform: "scale(.86)", opacity: 1, borderRadius: "14px", offset: 0.28 },
                   { transform: `translate(${tx}px,0) scale(.05)`, opacity: 0.15, borderRadius: "40px" }];
      const opt = { duration: 640, easing: "cubic-bezier(.6,0,.3,1)", fill: "forwards" };
      sel.animate(fly, opt);
      frz.animate(fly, opt);
    });
    later(2240, () => {
      abortSnip();
      if (host.style.display !== "none") wakeAnimation(); // the button "receives" the snip
    });
  }

  // ---------------------------------------------------------------- the report bubble in the chat
  function getImage(path) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type: "vva.image", path }, (r) => {
        if (chrome.runtime.lastError || !r || !r.ok) return reject(new Error((r && r.error) || "image unavailable"));
        b64Bitmap(r).then(resolve, reject);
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

  let pendingShot = null; // bubble created at capture time, finished when the draft arrives
  let lastCmd = null;

  /** A bubble that follows the run: capturing → inspecting → marking → ready (or error). */
  function createShotBubble(W, H) {
    empty.style.display = "none";
    removeTyping();
    const el = document.createElement("div");
    el.className = "msg shot";
    el.innerHTML = `<div class="hd"><span class="st"><i></i></span><b class="lbl"></b><small class="sub"></small></div>
      <div class="frame scanning"><div class="sk"></div><div class="grid"></div><div class="sbeam"></div></div>
      <div class="cap"></div><div class="acts" hidden></div>`;
    const frame = el.querySelector(".frame"), hd = el.querySelector(".hd");
    frame.style.aspectRatio = `${W} / ${H}`;
    msgs.appendChild(el);
    trimMsgs();
    msgs.scrollTop = msgs.scrollHeight;
    const api = {
      el, frame, W, H, timers: [],
      setStatus(kind, label, sub) {
        hd.dataset.k = kind;
        hd.querySelector(".lbl").textContent = label;
        hd.querySelector(".sub").textContent = sub || "";
        hd.querySelector(".st").innerHTML = kind === "ok" ? ICON_OK : kind === "err" ? "!" : "<i></i>";
      },
      setThumb(bitmap) {
        if (frame.querySelector("canvas.thumb") || !frame.classList.contains("scanning")) return;
        const c = bitmapCanvas(bitmap, 720);
        c.className = "thumb";
        frame.querySelector(".sk")?.remove();
        frame.prepend(c);
      },
      fail(text) {
        api.timers.forEach(clearTimeout);
        frame.classList.remove("scanning");
        frame.classList.add("failed");
        api.setStatus("err", "Couldn’t finish the report", "");
        const p = document.createElement("p");
        p.className = "err";
        p.textContent = text;
        el.querySelector(".cap").replaceChildren(p);
      },
    };
    return api;
  }

  function onCaptured(m) {
    const W = m.width || innerWidth, H = m.height || innerHeight;
    pendingShot?.timers.forEach(clearTimeout);
    pendingShot = createShotBubble(W, H);
    const b = pendingShot;
    b.setStatus("busy", "Captured", `${W}×${H}`);
    b.timers.push(setTimeout(() => {
      if (pendingShot !== b) return;
      const t = lastCmd && lastCmd.target;
      b.setStatus("busy", "Inspecting the screenshot", t ? `finding “${t}”` : "");
    }, 1500));
    openPanel();
  }

  const reportStatus = new Map(); // report id -> "saved" | "discarded"

  function addShotMsg(m, replay = false) {
    const W = m.width || 1280, H = m.height || 800;
    const all = Array.isArray(m.marks) ? m.marks : [];
    const marks = m.appended ? all.slice(-1) : all; // follow-up on the same screenshot: only the new mark
    const firstIndex = all.length - marks.length + 1;
    const b = pendingShot && !m.appended && !replay ? pendingShot : createShotBubble(W, H);
    if (!replay) pendingShot = null;
    b.timers.forEach(clearTimeout);
    const { el, frame } = b;
    el.dataset.report = String(m.report_id || "");
    const instruction = (!replay && lastCmd && (lastCmd.comment || lastCmd.requested_change)) || m.transcription || "";
    b.setStatus("busy", replay ? "Loading report" : "Marking the bug", !replay && !marks.length ? "no element found" : "");
    if (!replay) openPanel();

    // caption: what you said + each mark's comment
    const cap = el.querySelector(".cap");
    cap.replaceChildren();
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
      n.textContent = String(firstIndex + i);
      const t = document.createElement("span");
      t.textContent = (a.element_name ? a.element_name + ": " : "") + a.comment;
      row.append(n, t);
      cap.appendChild(row);
    });
    const acts = el.querySelector(".acts");
    acts.innerHTML = `<button class="btn" data-a="pv">${ICON_EYE}Preview</button><button class="btn" data-a="dl">${ICON_DL}Download</button>`;

    const short = String(m.report_id || "report").slice(0, 8);
    // replayed cards only need the final image; the original loads when you open the preview
    const annP = getImage(m.annotated_url);
    let origP = replay ? null : getImage(m.original_url);
    const getOrig = () => (origP = origP || getImage(m.original_url));
    const imgs = replay ? annP.then((ann) => [null, ann]) : Promise.all([getOrig(), annP]);
    imgs.catch(() => {
      if (reportStatus.get(String(m.report_id)) === "discarded") return;
      b.fail(replay ? "This report’s screenshot is no longer available." : "The screenshot couldn’t be loaded from Jarvis.");
    });
    const preview = () => Promise.all([getOrig(), annP])
      .then(([orig, ann]) => openLightbox(m.title || "Annotated screenshot", orig, ann, short)).catch(() => {});
    frame.setAttribute("role", "button");
    frame.tabIndex = 0;
    frame.setAttribute("aria-label", "Preview annotated screenshot");
    frame.addEventListener("click", preview);
    frame.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); preview(); } });
    acts.querySelector('[data-a="pv"]').addEventListener("click", preview);
    acts.querySelector('[data-a="dl"]').addEventListener("click", () =>
      imgs.then(([, ann]) => saveBlob(ann.blob, `report-${short}-annotated.png`)).catch(() => {}));

    imgs.then(([orig, ann]) => {
      const top = bitmapCanvas(ann.bitmap, 720);
      top.className = "ann";
      frame.classList.remove("scanning");
      const finish = () => {
        frame.classList.add("done");
        b.setStatus("ok", "Bug report ready", m.title || "");
        acts.hidden = false;
        applyStatus(el, reportStatus.get(el.dataset.report));
        if (!replay) msgs.scrollTop = msgs.scrollHeight;
      };
      if (replay) {
        frame.replaceChildren(top);
        finish();
        return;
      }
      frame.replaceChildren(bitmapCanvas(orig.bitmap, 720), top);
      // the pencil draws on the shared tab itself (over a frozen copy of the screenshot);
      // the bubble only shows it in miniature if this tab isn't the one being looked at
      if (playTabMarking(orig, ann, marks, firstIndex, instruction, finish)) {
        b.setStatus("busy", "Marking the bug", "on the shared tab");
      } else {
        playMarking({ container: frame, W, H, marks, firstIndex, instruction, timers: b.timers, big: false, onDone: finish });
      }
    });
  }

  /** Saved / discarded badge on every card of that report (a follow-up adds a second card). */
  function setReportStatus(id, status) {
    if (!id) return;
    reportStatus.set(String(id), status);
    msgs.querySelectorAll(".msg.shot").forEach((el) => {
      if (el.dataset.report === String(id)) applyStatus(el, status);
    });
  }
  function applyStatus(el, status) {
    const hd = el.querySelector(".hd");
    if (!status || !hd) return; // no status yet, or the card is already shown as discarded
    if (status === "discarded") {
      const p = document.createElement("p");
      p.className = "gone";
      p.textContent = "Report discarded · " + (hd.querySelector(".sub").textContent || "");
      el.classList.add("discarded");
      el.replaceChildren(p);
      return;
    }
    let badge = hd.querySelector(".badge2");
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "badge2";
      hd.appendChild(badge);
    }
    badge.textContent = status === "saved" ? "Saved" : "Draft";
    badge.dataset.s = status;
  }

  // ---------------------------------------------------------------- marking on the shared tab
  let tabMark = null; // { el, timers[] }
  function abortTabMark() {
    if (!tabMark) return;
    tabMark.timers.forEach(clearTimeout);
    tabMark.el.remove();
    const done = tabMark.onDone;
    tabMark = null;
    done(); // the report is still ready; just skip the show
  }

  /**
   * Full-tab marking: a frozen copy of the captured screenshot covers the tab (click-through),
   * so the stylus lands exactly on the real element's position — then the baked screenshot is
   * revealed and the snip flies into the assistant. The site itself is never drawn on.
   */
  function playTabMarking(orig, ann, marks, firstIndex, instruction, onDone) {
    if (document.visibilityState !== "visible" || !running || !sharing || reduceMotion()) return false;
    if (!marks.length) return false;
    const W = orig.bitmap.width, H = orig.bitmap.height;
    // only when the screenshot is this viewport (same aspect), so marks line up with the page
    if (Math.abs(W / H - innerWidth / innerHeight) > 0.04) return false;
    abortSnip();
    if (tabMark) abortTabMark();
    const el = document.createElement("div");
    el.className = "layer tm";
    const base = viewportCanvas(orig.bitmap);
    const fin = viewportCanvas(ann.bitmap);
    fin.className = "fin";
    const marksLayer = document.createElement("div");
    marksLayer.className = "mkw";
    const chip = document.createElement("div");
    chip.className = "chip";
    chip.innerHTML = '<span class="dot"></span><b>Marking the bug</b><small>on the captured screenshot</small>';
    el.append(base, fin, marksLayer, chip);
    stage.appendChild(el);
    const timers = [];
    tabMark = { el, timers, onDone };
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, fill: "both" });
    chip.animate([{ transform: "translate(-50%,-140%)", opacity: 0 }, { transform: "translate(-50%,0)", opacity: 1 }],
                 { duration: 320, easing: "cubic-bezier(.2,.8,.2,1)", fill: "both" });
    playMarking({
      container: marksLayer, W, H, marks, firstIndex, instruction, timers, big: true,
      onDone: () => {
        // reveal the final, baked screenshot, hold a beat, then hand it to the assistant
        fin.classList.add("in");
        chip.classList.add("ok");
        chip.innerHTML = `<span class="dot">${ICON_OK}</span><b>Bug report ready</b><small>sent to the chat</small>`;
        timers.push(setTimeout(() => {
          const tx = innerWidth - 44 - innerWidth / 2;
          chip.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: "forwards" });
          el.animate([{ transform: "none", opacity: 1, borderRadius: "0px" },
                      { transform: "scale(.86)", opacity: 1, borderRadius: "14px", offset: 0.28 },
                      { transform: `translate(${tx}px,0) scale(.05)`, opacity: 0.15, borderRadius: "40px" }],
                     { duration: 640, easing: "cubic-bezier(.6,0,.3,1)", fill: "forwards" });
        }, REVEAL_MS + 700));
        timers.push(setTimeout(() => {
          if (!tabMark || tabMark.el !== el) return;
          el.remove();
          tabMark = null;
          onDone();
          if (host.style.display !== "none") wakeAnimation();
        }, REVEAL_MS + 700 + 660));
      },
    });
    return true;
  }

  /** Stylus traces each AI-detected element on the captured copy, its comment pops in, then reveal. */
  function playMarking({ container, W, H, marks, firstIndex, instruction, timers, big, onDone }) {
    const P = globalThis.vvaPencil;
    if (!P || reduceMotion()) { setTimeout(onDone, 150); return; }
    const sw = P.strokeFor(W, H) * 1.25;
    const L = Math.max(W, H) / (big ? 15 : 11); // stylus length in image pixels
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    // full tab: the screenshot is stretched exactly over the viewport, so the marks must be too
    svg.setAttribute("preserveAspectRatio", big ? "none" : "xMidYMid meet");
    svg.setAttribute("aria-hidden", "true");
    const w = L * 0.13;
    svg.innerHTML = `<defs><filter id="pc" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="${sw * 0.6}" result="d"/><feComposite in="d" in2="n" operator="arithmetic" k1="0" k2="1" k3="-0.25" k4="0"/></filter>
      <filter id="psh" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="${L * 0.05}" dy="${L * 0.08}" stdDeviation="${L * 0.05}" flood-opacity=".35"/></filter></defs>`;
    const overlay = document.createElement("div");
    overlay.className = "mk";
    overlay.appendChild(svg);
    container.appendChild(overlay);

    // the stylus: a coloured pencil, tip at its origin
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

    let t = LEAD_MS;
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
        p.style.strokeDashoffset = "1";
        p.style.opacity = ".93";
        svg.appendChild(p);
        return p;
      });
      const drawMs = paths.length ? STROKE_MS : 0;
      const per = drawMs / Math.max(1, paths.length);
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
            const lift = (1 - Math.sin(Math.PI * v)) * sw * 0.8;
            stylus.setAttribute("transform", `translate(${pt.x} ${pt.y - lift}) rotate(${-52 + Math.sin(v * 9) * 3})`);
            if (k < 1 && container.isConnected) requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        }, t + pi * per));
      });
      if (paths.length) timers.push(setTimeout(() => { stylus.style.opacity = "0"; }, t + drawMs + 60));
      // the comment callout, pointing back at the mark
      const text = (a.comment && String(a.comment).trim()) || instruction;
      if (text) {
        const co = document.createElement("div");
        const grow = a.annotation_type === "circle" ? (a.x2 - a.x1) * 0.18 : 0;
        const right = a.x2 / W < 0.58;
        const cy = Math.min(88, Math.max(12, ((a.y1 + a.y2) / 2 / H) * 100));
        co.className = "co " + (right ? "r" : "l") + (big ? " big" : "");
        co.style.top = cy + "%";
        const gap = big ? 16 : 7;
        if (right) co.style.left = `calc(${((a.x2 + grow) / W) * 100}% + ${gap}px)`;
        else co.style.right = `calc(${((W - a.x1 + grow) / W) * 100}% + ${gap}px)`;
        co.style.setProperty("--c", color);
        const n = document.createElement("span");
        n.className = "n";
        n.textContent = String(firstIndex + i);
        const tx = document.createElement("span");
        tx.textContent = text;
        co.append(n, tx);
        overlay.appendChild(co);
        timers.push(setTimeout(() => co.classList.add("in"), t + drawMs));
      }
      t += drawMs + CALLOUT_MS;
    });
    svg.appendChild(stylus);
    timers.push(setTimeout(() => {
      overlay.classList.add("out");
      onDone();
    }, t + 250));
    timers.push(setTimeout(() => overlay.remove(), t + 250 + REVEAL_MS));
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
    WAITING_FOR_WAKE_WORD: ["Listening for “Hey Jarvis”", ""],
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
    if (!stageVisible) { abortSnip(); abortTabMark(); }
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
    trimMsgs();
    msgs.scrollTop = msgs.scrollHeight;
  }
  /** Long chats drop old text first; report cards stay (up to 12) so their screenshots remain. */
  function trimMsgs() {
    const items = () => [...msgs.children].filter((c) => c !== empty);
    let shots = items().filter((c) => c.classList.contains("shot"));
    while (shots.length > 12) { shots[0].remove(); shots = shots.slice(1); }
    let texts = items().filter((c) => !c.classList.contains("shot"));
    while (texts.length > 40) { texts[0].remove(); texts = texts.slice(1); }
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
    const SHORT = { RECORDING: "Listening…", WAITING_FOR_WAKE_WORD: "Say “Hey Jarvis” to start",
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
      case "command.parsed":
        lastCmd = m;
        break;
      case "screenshot.captured":
        onCaptured(m);
        playSnip(m.width, m.height);
        break;
      case "draft.ready":
        if (m.annotated_url && m.original_url) {
          addShotMsg(m);
          openPanel();
        }
        break;
      case "report.status":
        setReportStatus(m.report_id, m.status);
        break;
      case "error":
        removeTyping();
        if (pendingShot) { pendingShot.fail(m.message || "Something went wrong."); pendingShot = null; }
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
  // after a reload or navigation, bring the conversation back — report screenshots included
  chrome.runtime.sendMessage({ type: "vva.history" }, (r) => {
    void chrome.runtime.lastError;
    if (!r || !Array.isArray(r.history) || !host.isConnected) return;
    for (const m of r.history) {
      if (m.type === "transcription.result") addMsg("user", m.text);
      else if (m.type === "agent.say") addMsg("agent", m.text);
      else if (m.type === "draft.ready" && m.annotated_url) addShotMsg(m, true);
      else if (m.type === "report.status") setReportStatus(m.report_id, m.status);
    }
    removeTyping();
  });
  chrome.runtime.sendMessage({ type: "vva.hello" }, (last) => {
    void chrome.runtime.lastError;
    if (last) onEvent(last);
  });
})();
