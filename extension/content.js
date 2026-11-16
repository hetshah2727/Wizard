// Voice-to-Visual on-page assistant: a glowing AI button in the corner of the page being
// presented, with a chat panel for the back-and-forth conversation with the agent.
// Read-only: it only displays status from the local backend. It hides itself at the
// instant a screenshot is taken so it never appears in bug reports.
(() => {
  if (window.top !== window) return;
  if (document.querySelector('meta[name="vva-app"]')) return; // not on the agent app itself
  // Re-injection (extension reloaded / injected into an already-open tab): replace any old copy.
  document.getElementById("vva-assistant-host")?.remove();

  const host = document.createElement("div");
  host.id = "vva-assistant-host";
  // docked on the right edge, vertically centred
  host.style.cssText =
    "all:initial;position:fixed;z-index:2147483647;right:22px;top:50%;transform:translateY(-50%);display:none;";
  const root = host.attachShadow({ mode: "closed" });

  root.innerHTML = `
<style>
  :host{all:initial}
  *{box-sizing:border-box}
  .wrap{position:relative;font:400 13.5px/1.45 "Segoe UI",system-ui,-apple-system,Roboto,sans-serif;color:#0f172a}

  /* ---------------- the button ---------------- */
  .fab{position:relative;width:62px;height:62px;border-radius:50%;cursor:pointer;border:0;padding:0;outline:none;
       display:grid;place-items:center;
       background:radial-gradient(120% 120% at 30% 20%,#7dd3fc 0%,#6366f1 45%,#7c3aed 75%,#4c1d95 100%);
       box-shadow:0 8px 24px rgba(79,70,229,.45),0 0 0 0 rgba(129,140,248,.0);
       transition:transform .35s cubic-bezier(.34,1.56,.64,1),box-shadow .4s;animation:breathe 4.5s ease-in-out infinite}
  .fab:hover{transform:scale(1.06)}
  .fab:focus-visible{box-shadow:0 0 0 3px #fff,0 0 0 6px #6366f1}
  .spark{width:30px;height:30px;position:relative;z-index:3;filter:drop-shadow(0 1px 2px rgba(0,0,0,.25));
         animation:twinkle 4.5s ease-in-out infinite}
  .spark .small{transform-origin:20px 6px;animation:twinkleSmall 2.2s ease-in-out infinite}

  /* aurora ring (shown while listening to you / thinking) */
  .aurora{position:absolute;inset:-7px;border-radius:50%;opacity:0;z-index:1;
          background:conic-gradient(from 0deg,#22d3ee,#818cf8,#e879f9,#f472b6,#fbbf24,#22d3ee);
          -webkit-mask:radial-gradient(circle,transparent 60%,#000 62%);mask:radial-gradient(circle,transparent 60%,#000 62%);
          filter:blur(.4px);transition:opacity .35s}
  .halo{position:absolute;inset:-18px;border-radius:50%;z-index:0;opacity:0;pointer-events:none;
        background:radial-gradient(circle,rgba(129,140,248,.55) 0%,rgba(232,121,249,.28) 40%,transparent 70%);
        transition:opacity .4s,transform .4s}
  .ripple{position:absolute;inset:0;border-radius:50%;border:2px solid rgba(165,180,252,.9);opacity:0;pointer-events:none;z-index:0}

  /* status dot */
  .dot{position:absolute;right:2px;top:2px;width:13px;height:13px;border-radius:50%;background:#10b981;
       border:2.5px solid #fff;z-index:4;transition:background .3s}

  /* ---- states ---- */
  .wake .fab{animation:pop .9s cubic-bezier(.34,1.56,.64,1)}
  .wake .spark{animation:spin .9s cubic-bezier(.34,1.56,.64,1)}
  .wake .halo{opacity:1;animation:burst 1.2s ease-out}
  .wake .ripple{animation:ripple 1.4s ease-out}
  .wake .ripple.r2{animation-delay:.25s}.wake .ripple.r3{animation-delay:.5s}
  .listen .aurora,.think .aurora{opacity:1;animation:rotate 3.2s linear infinite}
  .listen .halo{opacity:.65}
  .listen.voice .halo{opacity:1;transform:scale(1.25)}
  .listen.voice .aurora{animation-duration:1.4s}
  .listen .dot{background:#ef4444}
  .think .aurora{animation-duration:1s;opacity:.85}
  .think .spark{animation:thinkPulse 1.1s ease-in-out infinite}
  .think .dot{background:#38bdf8}
  .speak .halo{opacity:1;animation:speakPulse .9s ease-in-out infinite}
  .speak .dot{background:#a78bfa}
  .confirm .dot{background:#f59e0b}
  .error .dot{background:#ef4444}

  /* ---------------- the chat panel ---------------- */
  .panel{position:absolute;right:84px;top:50%;width:340px;max-height:440px;display:flex;flex-direction:column;
         background:rgba(255,255,255,.97);border-radius:18px;overflow:hidden;
         box-shadow:0 18px 50px rgba(15,23,42,.28),0 0 0 1px rgba(99,102,241,.15);
         transform-origin:right center;transform:translateY(-50%) translateX(10px) scale(.92);opacity:0;pointer-events:none;
         transition:transform .28s cubic-bezier(.34,1.4,.64,1),opacity .2s}
  .panel.open{transform:translateY(-50%);opacity:1;pointer-events:auto}
  .head{display:flex;align-items:center;gap:10px;padding:12px 14px;color:#fff;
        background:linear-gradient(120deg,#4f46e5,#7c3aed 60%,#db2777)}
  .head .mini{width:26px;height:26px;border-radius:50%;display:grid;place-items:center;background:rgba(255,255,255,.18)}
  .head .mini svg{width:16px;height:16px}
  .head b{font-weight:600;font-size:14px}
  .head small{display:block;font-size:11.5px;opacity:.85}
  .head button{margin-left:auto;background:transparent;border:0;color:#fff;font-size:18px;cursor:pointer;opacity:.8}
  .msgs{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px;background:#f8fafc}
  .msg{max-width:84%;padding:8px 11px;border-radius:14px;white-space:pre-wrap;word-wrap:break-word;
       animation:msgIn .25s ease-out}
  .msg.user{align-self:flex-end;background:#4f46e5;color:#fff;border-bottom-right-radius:4px}
  .msg.agent{align-self:flex-start;background:#fff;color:#0f172a;border:1px solid #e2e8f0;border-bottom-left-radius:4px}
  .msg.sys{align-self:center;background:transparent;color:#64748b;font-size:12px;padding:2px}
  .empty{color:#64748b;font-size:12.5px;text-align:center;padding:18px 8px}
  .foot{display:flex;align-items:center;gap:8px;padding:9px 14px;border-top:1px solid #eef2f7;font-size:12px;color:#475569;background:#fff}
  .bars{display:flex;gap:2px;align-items:flex-end;height:14px}
  .bars i{width:3px;height:100%;border-radius:2px;background:#cbd5e1;transform-origin:bottom;transform:scaleY(.3)}
  .live .bars i{background:#6366f1;animation:eq .8s ease-in-out infinite}
  .live .bars i:nth-child(2){animation-delay:.15s}.live .bars i:nth-child(3){animation-delay:.3s}.live .bars i:nth-child(4){animation-delay:.45s}
  .typing{display:inline-flex;gap:3px}.typing i{width:5px;height:5px;border-radius:50%;background:#94a3b8;animation:blink 1.2s infinite}
  .typing i:nth-child(2){animation-delay:.2s}.typing i:nth-child(3){animation-delay:.4s}

  @keyframes breathe{0%,100%{box-shadow:0 8px 24px rgba(79,70,229,.45),0 0 0 0 rgba(129,140,248,0)}50%{box-shadow:0 8px 28px rgba(124,58,237,.55),0 0 18px 2px rgba(129,140,248,.35)}}
  @keyframes twinkle{0%,100%{transform:rotate(0) scale(1)}50%{transform:rotate(8deg) scale(1.06)}}
  @keyframes twinkleSmall{0%,100%{opacity:.6;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}
  @keyframes pop{0%{transform:scale(1)}30%{transform:scale(1.28)}60%{transform:scale(.94)}100%{transform:scale(1)}}
  @keyframes spin{from{transform:rotate(0) scale(.8)}to{transform:rotate(360deg) scale(1)}}
  @keyframes burst{0%{transform:scale(.6);opacity:1}100%{transform:scale(1.6);opacity:.65}}
  @keyframes ripple{0%{transform:scale(1);opacity:.9}100%{transform:scale(2.6);opacity:0}}
  @keyframes rotate{to{transform:rotate(360deg)}}
  @keyframes thinkPulse{0%,100%{transform:scale(.92);opacity:.8}50%{transform:scale(1.08);opacity:1}}
  @keyframes speakPulse{0%,100%{transform:scale(1);opacity:.7}50%{transform:scale(1.22);opacity:1}}
  @keyframes eq{0%,100%{transform:scaleY(.3)}50%{transform:scaleY(1)}}
  @keyframes blink{0%,80%,100%{opacity:.25}40%{opacity:1}}
  @keyframes msgIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
  @media (prefers-reduced-motion:reduce){*{animation-duration:.01ms!important;animation-iteration-count:1!important;transition:none!important}}
</style>
<div class="wrap" id="wrap">
  <div class="panel" id="panel" role="dialog" aria-label="Visual Agent conversation">
    <div class="head">
      <span class="mini">${sparkSvg(16)}</span>
      <div><b>Visual Agent</b><small id="sub">Say “Hey Visual” to start</small></div>
      <button id="close" aria-label="Minimise">–</button>
    </div>
    <div class="msgs" id="msgs"><div class="empty" id="empty">Say <b>“Hey Visual”</b>, then tell me what to capture —<br>e.g. “circle the login button, it should be green”.</div></div>
    <div class="foot" id="foot"><span class="bars"><i></i><i></i><i></i><i></i></span><span id="status">Listening for “Hey Visual”</span></div>
  </div>
  <span class="halo"></span>
  <span class="ripple r1"></span><span class="ripple r2"></span><span class="ripple r3"></span>
  <span class="aurora"></span>
  <button class="fab" id="fab" aria-label="Visual Agent">${sparkSvg(30, "spark")}</button>
  <span class="dot"></span>
</div>`;

  function sparkSvg(size, cls) {
    return `<svg class="${cls || ""}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="#fff" aria-hidden="true">
      <path d="M10 3.5c.5 3.6 2.4 5.9 6.2 6.5-3.8.6-5.7 2.9-6.2 6.5-.5-3.6-2.4-5.9-6.2-6.5 3.8-.6 5.7-2.9 6.2-6.5Z"/>
      <path class="small" d="M18.2 2.2c.25 1.6 1.05 2.5 2.6 2.75-1.55.25-2.35 1.15-2.6 2.75-.25-1.6-1.05-2.5-2.6-2.75 1.55-.25 2.35-1.15 2.6-2.75Z"/>
      <path d="M18.5 15.5c.2 1.25.85 1.95 2.05 2.15-1.2.2-1.85.9-2.05 2.15-.2-1.25-.85-1.95-2.05-2.15 1.2-.2 1.85-.9 2.05-2.15Z" opacity=".85"/>
    </svg>`;
  }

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
    COMPLETED: ["Report saved ✓", ""],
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
        addMsg("sys", "✨ Hey! I'm listening…");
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
