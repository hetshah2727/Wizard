// Route marks from a Wizard document to the tab identified in its captured video frame.
const shares = new Map();

function sendToTab(tabId, message) {
  return chrome.tabs.sendMessage(tabId, message, { frameId: 0 }).catch(() => null);
}

async function tabMessage(request, sender) {
  const { action, id, expiresAt } = request;
  if ((action === "probe" || action === "draw") && Date.now() >= expiresAt) return null;
  if (sender.tab?.id === undefined || sender.frameId !== 0 || !sender.documentId) return null;
  if (new URL(sender.url).origin !== new URL(dashboardUrl()).origin) return null;
  const owner = sender.tab.id;
  let share = shares.get(owner);
  if (share?.documentId !== sender.documentId) {
    share = { documentId: sender.documentId, targets: new Map(), probe: null };
    shares.set(owner, share);
  }
  if (action === "clear") {
    const tabs = new Set([...share.targets.values()]);
    await Promise.all([...tabs].map((tabId) => sendToTab(tabId, { type: "vva.clear", owner, reportId: request.reportId })));
    if (!request.reportId) share.targets.clear();
    return null;
  }
  if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id)) return null;
  if (action === "probe") {
    if (share.probe) return [];
    const verify = typeof request.verifyId === "string";
    const previousTab = verify ? share.targets.get(request.verifyId) : undefined;
    if (verify && previousTab === undefined) return [];
    const probe = { id, verify, tabs: new Map() };
    share.probe = probe;
    setTimeout(() => { if (share.probe === probe) share.probe = null; }, 8000);
    const tabs = verify ? [{ id: previousTab }] : await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] });
    // 216 distinct colors with enough separation to survive video color conversion.
    const offset = crypto.getRandomValues(new Uint16Array(1))[0] % 216;
    return tabs.filter((tab) => !tab.discarded).slice(0, 216).map(({ id: tabId }, index) => {
      const code = (index + offset) % 216;
      const color = [Math.floor(code / 36), Math.floor(code / 6) % 6, code % 6].map((n) => 22 + n * 42);
      probe.tabs.set(code, tabId);
      void sendToTab(tabId, { type: "vva.probe", owner, id, color, verify, expiresAt });
      return { code, color };
    });
  }
  if (action === "identify" && share.probe?.id === id) {
    const { tabs, verify } = share.probe;
    share.probe = null;
    const target = tabs.get(request.code);
    for (const tabId of tabs.values()) {
      void sendToTab(tabId, { type: "vva.unprobe", owner, id, selected: tabId === target && !verify });
    }
    if (target !== undefined && !verify) {
      share.targets.set(id, target);
      if (share.targets.size > 12) share.targets.delete(share.targets.keys().next().value);
    }
    return target !== undefined;
  }
  const tabId = share.targets.get(id);
  if (action === "draw" && tabId !== undefined) {
    const { marks, width, height, reportId, firstIndex, instruction } = request;
    return sendToTab(tabId, { type: "vva.draw", owner, id, marks, width, height, reportId, firstIndex, instruction, expiresAt });
  }
  return null;
}

chrome.tabs.onRemoved.addListener((owner) => {
  const share = shares.get(owner);
  if (!share) return;
  for (const tabId of new Set(share.targets.values())) void sendToTab(tabId, { type: "vva.clear", owner });
  shares.delete(owner);
});
