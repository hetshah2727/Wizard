// Keeps one WebSocket to the local backend's read-only status feed and relays events
// to the on-page assistant in every tab. Also injects the assistant into tabs that were
// already open before the extension was installed/reloaded.
// the version lets the agent app tell the user when this extension needs a reload
// Deployed backend (behind nginx at /Jarvis). For local dev use "ws://localhost:8000/ws/status?v=".
const STATUS_URL = "wss://rag-dynamic-200-141-8-130.sslip.io/Jarvis/ws/status?v=" + chrome.runtime.getManifest().version;

let ws = null;
let retry = 0;
let reconnectTimer = null;
let pingTimer = null;
let last = { type: "agent.stopped" };
let connected = false;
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
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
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

function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  clearTimeout(reconnectTimer);
  try {
    ws = new WebSocket(STATUS_URL);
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

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg) return false;
  if (msg.type === "vva.hello") {
    connect();
    sendResponse(last);
  } else if (msg.type === "vva.status") {
    connect();
    sendResponse({ connected, last });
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
  injectAll(); // tabs opened before install/reload get the assistant without a page refresh
});
connect();
