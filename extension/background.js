// Keeps one WebSocket to the local backend's read-only status feed and relays events
// to the on-page assistant in every tab. Also injects the assistant into tabs that were
// already open before the extension was installed/reloaded.
// The Jarvis address is a setting (popup), defaulting to the deployed server. The version in the
// query string lets the agent app tell the user when this extension needs updating.
const DEFAULT_BASE = "https://rag-dynamic-200-141-8-130.sslip.io/Jarvis";
const VERSION = chrome.runtime.getManifest().version;
let base = DEFAULT_BASE;
const statusUrl = () => base.replace(/\/$/, "").replace(/^http/, "ws") + "/ws/status?v=" + VERSION;
const ready = chrome.storage.local.get("baseUrl").then((r) => {
  if (r && typeof r.baseUrl === "string" && r.baseUrl) base = r.baseUrl;
});

let ws = null;
let retry = 0;
let reconnectTimer = null;
let pingTimer = null;
let last = { type: "agent.stopped" };
let connected = false;

// The conversation, kept here so a page reload/navigation can show it again (report cards
// included). chrome.storage.session survives the service worker being suspended; it is cleared
// when the browser closes and never leaves this machine.
const HIST_TYPES = new Set(["transcription.result", "agent.say", "draft.ready", "report.status"]);
let history = [];
const histReady = chrome.storage.session.get("hist").then((r) => {
  if (r && Array.isArray(r.hist)) history = r.hist;
}).catch(() => {});
function remember(msg) {
  if (!HIST_TYPES.has(msg.type)) return;
  history.push(msg);
  // keep the last 60 entries, but never let old text push report cards out
  if (history.length > 60) {
    const shots = history.filter((m) => m.type === "draft.ready" || m.type === "report.status").slice(-40);
    const texts = history.filter((m) => m.type !== "draft.ready" && m.type !== "report.status").slice(-40);
    const keep = new Set([...shots, ...texts]);
    history = history.filter((m) => keep.has(m));
  }
  chrome.storage.session.set({ hist: history }).catch(() => {});
}
let wasSharing = false;

function broadcast(msg) {
  chrome.tabs.query({}, (tabs) => {
    for (const t of tabs) {
      if (t.id !== undefined) chrome.tabs.sendMessage(t.id, msg).catch(() => {});
    }
  });
}

async function injectInto(tabId) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["pencil.js", "content.js"] });
    if (last) chrome.tabs.sendMessage(tabId, last).catch(() => {});
    return true;
  } catch {
    return false; // chrome:// pages, the Web Store, etc. cannot be scripted
  }
}

async function injectAll() {
  const tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] });
  await Promise.all(tabs.map((t) => injectInto(t.id)));
}

async function connect() {
  await ready;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  clearTimeout(reconnectTimer);
  try {
    ws = new WebSocket(statusUrl());
  } catch {
    scheduleReconnect();
    return;
  }
  ws.onopen = () => {
    retry = 0;
    connected = true;
    clearInterval(pingTimer);
    // regular traffic keeps the MV3 service worker alive while connected
    pingTimer = setInterval(() => ws && ws.readyState === WebSocket.OPEN && ws.send("ping"), 20000);
  };
  ws.onmessage = (e) => {
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }
    if (msg.type === "agent.state" || msg.type === "agent.stopped") {
      last = msg;
      const sharing = msg.type === "agent.state" && !!msg.screen_sharing;
      if (sharing && !wasSharing) injectAll(); // make sure the presented tab has the assistant
      wasSharing = sharing;
    }
    remember(msg);
    broadcast(msg);
  };
  ws.onclose = () => {
    clearInterval(pingTimer);
    ws = null;
    connected = false;
    if (last.type !== "agent.stopped") {
      last = { type: "agent.stopped" };
      wasSharing = false;
      broadcast(last); // backend gone -> hide assistants
    }
    scheduleReconnect();
  };
  ws.onerror = () => {};
}

function scheduleReconnect() {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(connect, Math.min(15000, 1000 * 2 ** Math.min(retry++, 4)));
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return false;
  if (msg.type === "vva.hello") {
    connect();
    sendResponse(last);
  } else if (msg.type === "vva.status") {
    connect();
    sendResponse({ connected, last, base, defaultBase: DEFAULT_BASE });
  } else if (msg.type === "vva.setBase") {
    const next = String(msg.base || "").trim().replace(/\/$/, "") || DEFAULT_BASE;
    if (!/^https?:\/\//.test(next)) {
      sendResponse({ ok: false, error: "Use an address starting with https:// or http://" });
      return false;
    }
    base = next;
    chrome.storage.local.set({ baseUrl: next === DEFAULT_BASE ? "" : next }).then(() => {
      retry = 0;
      if (ws) ws.close(); // onclose reconnects to the new address
      else connect();
      sendResponse({ ok: true, base });
    });
    return true; // async response
  } else if (msg.type === "vva.history") {
    histReady.then(() => sendResponse({ history }));
    return true; // async response
  } else if (msg.type === "vva.freeze") {
    // A still of the visible tab, shown frozen under the capture animation. Display only:
    // it stays in the page's overlay and is never uploaded (the report uses the shared frame).
    const winId = sender.tab && sender.tab.windowId;
    if (winId === undefined) { sendResponse({ ok: false }); return false; }
    chrome.tabs.captureVisibleTab(winId, { format: "jpeg", quality: 72 })
      .then((url) => sendResponse({ ok: true, mime: "image/jpeg", b64: url.slice(url.indexOf(",") + 1) }))
      .catch((e) => sendResponse({ ok: false, error: String(e && e.message || e) }));
    return true; // async response
  } else if (msg.type === "vva.image") {
    // Report images for the on-page chat. Fetched here (not in the page) so the page's CSP
    // can't block them; only the two report image routes are allowed.
    fetchImage(String(msg.path || "")).then(sendResponse, (e) => sendResponse({ ok: false, error: String(e && e.message || e) }));
    return true; // async response
  } else if (msg.type === "vva.inject") {
    injectInto(msg.tabId).then((ok) => sendResponse({ ok }));
    return true; // async response
  }
  return false;
});

const IMAGE_PATH = /^\/api\/reports\/[A-Za-z0-9-]{8,64}\/(original|annotated)(\?v=\d+)?$/;

async function fetchImage(path) {
  await ready;
  if (!IMAGE_PATH.test(path)) return { ok: false, error: "bad path" };
  const url = base.replace(/\/$/, "") + path;
  const res = await fetch(url, { credentials: "omit", cache: "no-store" });
  if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
  const bytes = new Uint8Array(await res.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { ok: true, mime: res.headers.get("content-type") || "image/png", b64: btoa(bin) };
}

// Service workers can be suspended while the backend is down; alarms wake us up to retry.
chrome.alarms.create("vva-keepalive", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => connect());
chrome.runtime.onStartup.addListener(() => {
  connect();
  injectAll();
});
chrome.runtime.onInstalled.addListener(() => {
  connect();
  injectAll(); // tabs opened before install/reload get the assistant without a page refresh
});
connect();
