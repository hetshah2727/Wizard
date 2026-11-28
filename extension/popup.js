const $ = (id) => document.getElementById(id);
const set = (id, ok, text) => {
  $(id).textContent = text;
  $(id).className = ok === null ? "muted" : ok ? "ok" : "no";
};
let base = "";
let defaultBase = "";
let addrTouched = false;

const LABELS = {
  WAITING_FOR_WAKE_WORD: "Listening for “Hey Wizard”",
  RECORDING: "Listening to you",
  TRANSCRIBING: "Understanding",
  CAPTURING_SCREEN: "Capturing",
  ANALYZING_SCREEN: "Finding the element",
  ANNOTATING: "Marking it up",
  AWAITING_CONFIRMATION: "Draft ready",
  SAVING_REPORT: "Saving",
  COMPLETED: "Saved",
  ERROR: "Error",
  IDLE: "Starting",
};

function refresh() {
  chrome.runtime.sendMessage({ type: "vva.status" }, (r) => {
    if (!r) return;
    base = r.base || base;
    defaultBase = r.defaultBase || defaultBase;
    if (!addrTouched) $("base").value = base;
    const running = r.last && r.last.type === "agent.state";
    const sharing = running && !!r.last.screen_sharing;
    set("backend", r.connected, r.connected ? "Connected" : "Not reachable");
    $("key").placeholder = r.hasKey ? "Saved (type to replace)" : "Only for a deployed Wizard";
    set("agent", running, running ? "Running" : "Stopped");
    set("sharing", sharing, sharing ? "Yes" : "No");
    set("state", null, running ? LABELS[r.last.state] || r.last.state : "—");
    $("hint").textContent = !r.connected
      ? "Can’t reach Wizard. Is the backend running? Check the address and access key under “Wizard address” below."
      : !running
        ? "Open Wizard and click Start session."
        : !sharing
          ? "Share the tab you want to test from Wizard."
          : "Ready. Wizard’s pencil will mark bugs right on the shared tab.";
  });
}

$("inject").addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  chrome.runtime.sendMessage({ type: "vva.inject", tabId: tab.id }, (r) => {
    $("hint").textContent = r && r.ok ? "Pen added to this tab." : "This page can’t run extensions (e.g. chrome:// pages).";
  });
});
// The app's address: locally the backend is on :8000 and the app on :3000; when both are served
// from one address (behind a proxy), the app is at that same address.
function appUrl() {
  const b = (base || defaultBase).replace(/\/$/, "");
  return (/^https?:\/\/(localhost|127\.0\.0\.1):8000$/.test(b) ? b.replace(":8000", ":3000") : b) + "/dashboard";
}
$("open").addEventListener("click", () => chrome.tabs.create({ url: appUrl() }));

function saveBase(value, key) {
  chrome.runtime.sendMessage({ type: "vva.setBase", base: value, key }, (r) => {
    if (r && r.ok) {
      addrTouched = false;
      base = r.base;
      $("base").value = r.base;
      $("key").value = "";
      $("addrMsg").textContent = "Saved. Reconnecting…";
    } else {
      $("addrMsg").textContent = (r && r.error) || "Couldn’t save that address.";
    }
  });
}
$("base").addEventListener("input", () => (addrTouched = true));
// the key field stays empty after saving (the key is never shown again); leaving it empty keeps the saved key
$("save").addEventListener("click", () => saveBase($("base").value, $("key").value || undefined));
$("reset").addEventListener("click", () => saveBase("", ""));

refresh();
setInterval(refresh, 1500);
