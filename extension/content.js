// Voice-to-Visual on-page assistant: a minimal voice button in the corner of the page being
// presented, with a chat panel for the back-and-forth conversation with the agent.
// Read-only: it only displays status from the local backend. It hides itself at the
// instant a screenshot is taken so it never appears in bug reports.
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
  .panel{position:absolute;right:64px;top:50%;width:320px;max-height:420px;display:flex;flex-direction:column;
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
    const visible = running && sharing && Date.now() >= hiddenUntil;
    host.style.display = visible ? "block" : "none";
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
