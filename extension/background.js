// The backend status connection powers the popup. Markup is routed within this browser.
importScripts("config.js", "shared-tab.js");

const { backendUrl: DEFAULT_BASE, dashboardUrl: DEFAULT_DASHBOARD } = globalThis.WIZARD_PEN_DEFAULTS;
const VERSION = chrome.runtime.getManifest().version;
let base = DEFAULT_BASE;
let accessKey = ""; // the deployed Wizard's password (ACCESS_PASSWORD); empty for a local backend
const statusUrl = () =>
  base.replace(/\/$/, "").replace(/^http/, "ws") + "/ws/status?v=" + VERSION +
  (accessKey ? "&key=" + encodeURIComponent(accessKey) : "");
const ready = chrome.storage.local.get(["baseUrl", "accessKey", "keyBaseUrl"]).then((r) => {
  if (typeof r.baseUrl === "string" && r.baseUrl) base = r.baseUrl;
  // Existing installs stored a blank base for the original localhost default.
  const keyBase = r.keyBaseUrl ?? (r.baseUrl || "http://localhost:8000");
  if (keyBase === base && typeof r.accessKey === "string") accessKey = r.accessKey;
});

let ws = null;
let retry = 0;
let reconnectTimer = null;
let pingTimer = null;
let last = { type: "agent.stopped" };
let connected = false;

function dashboardUrl() {
  if (DEFAULT_DASHBOARD) return DEFAULT_DASHBOARD;
  const url = new URL(base);
  if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && url.port === "8000") url.port = "3000";
  url.pathname = url.pathname.replace(/\/$/, "") + "/dashboard";
  return url.href;
}

async function injectInto(tabId) {
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["pencil.js", "content.js"] });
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
    }
  };
  ws.onclose = () => {
    ws = null;
    clearStatus();
    scheduleReconnect();
  };
  ws.onerror = () => {};
}

function clearStatus() {
  clearInterval(pingTimer);
  connected = false;
  last = { type: "agent.stopped" };
}

function scheduleReconnect() {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(connect, Math.min(15000, 1000 * 2 ** Math.min(retry++, 4)));
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return false;
  if (msg.type === "vva.bridge") {
    ready.then(() => tabMessage(msg.request, sender)).then(sendResponse, () => sendResponse(null));
    return true;
  } else if (msg.type === "vva.status") {
    ready.then(() => sendResponse({ connected, last, base, dashboardUrl: dashboardUrl(), hasKey: !!accessKey }));
    return true;
  } else if (msg.type === "vva.setBase") {
    let next;
    try {
      const value = String(msg.base || "").trim() || DEFAULT_BASE;
      const url = new URL(value);
      if (!/^https?:\/\//i.test(value) || url.username || url.password || url.search || url.hash) throw new Error();
      next = url.href.replace(/\/$/, "");
    } catch {
      sendResponse({ ok: false, error: "Enter an http:// or https:// backend address without credentials, a query or a fragment." });
      return false;
    }
    ready.then(async () => {
      const nextKey = typeof msg.key === "string" ? msg.key : next === base ? accessKey : "";
      await chrome.storage.local.set({ baseUrl: next === DEFAULT_BASE ? "" : next, accessKey: nextKey, keyBaseUrl: next });
      if (base !== next || accessKey !== nextKey) {
        base = next;
        accessKey = nextKey;
        retry = 0;
        if (ws) {
          ws.onopen = ws.onmessage = ws.onclose = null;
          ws.close();
          ws = null;
        }
        clearStatus();
      }
      connect();
      sendResponse({ ok: true, base });
    }).catch(() => sendResponse({ ok: false, error: "Couldn’t save Wizard settings." }));
    return true; // async response
  } else if (msg.type === "vva.inject") {
    injectInto(msg.tabId).then((ok) => sendResponse({ ok }));
    return true; // async response
  }
  return false;
});

// Service workers can be suspended while the backend is down; alarms wake us up to retry.
chrome.alarms.create("vva-keepalive", { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => connect());
chrome.runtime.onStartup.addListener(() => {
  connect();
  injectAll();
});
chrome.runtime.onInstalled.addListener(() => {
  connect();
  injectAll(); // tabs opened before install/reload get the pen without a page refresh
});
connect();
