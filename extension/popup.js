const $ = (id) => document.getElementById(id);
const set = (id, ok, text) => {
  $(id).textContent = text;
  $(id).className = ok === null ? "muted" : ok ? "ok" : "no";
};
let addrTouched = false;
let saving = false;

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
    if (chrome.runtime.lastError || !r) return;
    if (!addrTouched && !saving) $("base").value = r.base;
    const running = r.last && r.last.type === "agent.state";
    const sharing = running && !!r.last.screen_sharing;
    set("backend", r.connected, r.connected ? "Connected" : "Not reachable");
    $("key").placeholder = r.hasKey ? "Saved (type to replace)" : "Optional for status in this popup";
    set("agent", running, running ? "Running" : "Stopped");
    set("sharing", sharing, sharing ? "Yes" : "No");
    set("state", null, running ? LABELS[r.last.state] || r.last.state : "—");
    $("hint").textContent = !r.connected
      ? r.hasKey
        ? "The pen draws through the Wizard dashboard. Check the address and access key below to see session status here."
        : "The pen draws through the Wizard dashboard. Enter your Wizard password below if you also want session status here."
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
$("open").addEventListener("click", async () => {
  try {
    const { dashboardUrl } = await chrome.runtime.sendMessage({ type: "vva.status" });
    await chrome.tabs.create({ url: dashboardUrl });
  } catch {
    $("hint").textContent = "Couldn’t open Wizard. Try reopening the pen popup.";
  }
});

function saveBase(value, key) {
  if (saving) return;
  saving = true;
  chrome.runtime.sendMessage({ type: "vva.setBase", base: value, key }, (r) => {
    saving = false;
    if (!chrome.runtime.lastError && r && r.ok) {
      addrTouched = false;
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
