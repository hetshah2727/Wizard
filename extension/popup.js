const $ = (id) => document.getElementById(id);
const set = (id, ok, text) => {
  $(id).textContent = text;
  $(id).className = ok === null ? "muted" : ok ? "ok" : "no";
};

function refresh() {
  chrome.runtime.sendMessage({ type: "vva.status" }, (r) => {
    if (!r) return;
    const running = r.last && r.last.type === "agent.state";
    const sharing = running && !!r.last.screen_sharing;
    set("backend", r.connected, r.connected ? "connected" : "not reachable");
    set("agent", running, running ? "running" : "stopped");
    set("sharing", sharing, sharing ? "yes" : "no");
    set("state", null, running ? r.last.state.replaceAll("_", " ").toLowerCase() : "—");
    $("hint").textContent = !r.connected
      ? "Backend not reachable (check jarvis-api on the server)."
      : !running
        ? "Open the agent and click Start agent."
        : !sharing
          ? "Share the tab you want to present from the agent page."
          : "The assistant shows on the right edge of the shared tab.";
  });
}

$("inject").addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  chrome.runtime.sendMessage({ type: "vva.inject", tabId: tab.id }, (r) => {
    $("hint").textContent = r && r.ok ? "Added to this tab." : "This page can't show extensions (e.g. chrome:// pages).";
  });
});
$("open").addEventListener("click", () => chrome.tabs.create({ url: "https://rag-dynamic-200-141-8-130.sslip.io/Jarvis/dashboard" }));

refresh();
setInterval(refresh, 1500);
