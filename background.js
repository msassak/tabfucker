import { diffIconStates } from "./core.js";

const IDLE_ICON = {
  16: "icons/idle-16.png",
  32: "icons/idle-32.png",
  48: "icons/idle-48.png",
  128: "icons/idle-128.png",
};

const ANGRY_ICON = {
  16: "icons/angry-16.png",
  32: "icons/angry-32.png",
  48: "icons/angry-48.png",
  128: "icons/angry-128.png",
};

const loadConfig = async () => {
  try {
    const res = await fetch(chrome.runtime.getURL("config.json"), { cache: "no-store" });
    return await res.json();
  } catch {
    return {};
  }
};

let cachedConfig = null;
let tabsById = null;
let appliedState = new Map();
let eventEpoch = 0;

let syncing = false;
let syncAgain = false;
let pendingForceIds = new Set();
let pendingExcludeIds = new Set();

const applyUpdates = (updates) =>
  Promise.all(
    updates.map(async ({ tabId, isDupe }) => {
      try {
        await Promise.all([
          chrome.action.setIcon({ tabId, path: isDupe ? ANGRY_ICON : IDLE_ICON }),
          chrome.action.setTitle({
            tabId,
            title: isDupe ? "tabfucker: duplicate tab!" : "tabfucker",
          }),
        ]);
      } catch {
        // Tab closed mid-refresh; safe to ignore.
      }
    }),
  );

const applyFast = (forceTabIds = []) => {
  if (!tabsById || !cachedConfig) return false;
  const { nextState, updates } = diffIconStates(
    [...tabsById.values()],
    appliedState,
    cachedConfig,
    new Set(forceTabIds),
  );
  appliedState = nextState;
  if (updates.length > 0) applyUpdates(updates);
  return true;
};

const runSync = async () => {
  syncing = true;
  try {
    do {
      syncAgain = false;
      const startEpoch = eventEpoch;
      const forceIds = pendingForceIds;
      const excludeIds = pendingExcludeIds;
      pendingForceIds = new Set();
      pendingExcludeIds = new Set();

      const [config, allTabs] = await Promise.all([loadConfig(), chrome.tabs.query({})]);
      if (eventEpoch !== startEpoch) {
        for (const id of forceIds) pendingForceIds.add(id);
        for (const id of excludeIds) pendingExcludeIds.add(id);
        syncAgain = true;
        continue;
      }

      const tabs = excludeIds.size === 0
        ? allTabs
        : allTabs.filter((t) => !excludeIds.has(t.id));

      cachedConfig = config;
      tabsById = new Map(tabs.filter((t) => t.id != null).map((t) => [t.id, t]));

      const { nextState, updates } = diffIconStates(tabs, appliedState, config, forceIds);
      appliedState = nextState;
      if (updates.length > 0) await applyUpdates(updates);
    } while (syncAgain);
  } finally {
    syncing = false;
  }
};

const scheduleSync = ({ forceTabIds = [], excludeTabId = null, resetState = false } = {}) => {
  if (resetState) appliedState = new Map();
  for (const id of forceTabIds) {
    if (id != null) pendingForceIds.add(id);
  }
  if (excludeTabId != null) pendingExcludeIds.add(excludeTabId);

  if (syncing) {
    syncAgain = true;
    return;
  }
  runSync();
};

chrome.runtime.onInstalled.addListener(() => scheduleSync({ resetState: true }));
chrome.runtime.onStartup.addListener(() => scheduleSync({ resetState: true }));
chrome.tabs.onActivated.addListener(() => scheduleSync());

chrome.tabs.onCreated.addListener((tab) => {
  if (tab.id != null && tabsById) {
    tabsById.set(tab.id, tab);
    eventEpoch++;
  }
  const fastApplied = tab.id != null && applyFast([tab.id]);
  scheduleSync({ forceTabIds: fastApplied ? [] : [tab.id] });
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.url && changeInfo.status !== "loading" && changeInfo.status !== "complete") {
    return;
  }
  if (tabsById && tab) {
    tabsById.set(tabId, tab);
    eventEpoch++;
  }
  const fastApplied = applyFast([tabId]);
  scheduleSync({ forceTabIds: fastApplied ? [] : [tabId] });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabsById) {
    tabsById.delete(tabId);
    eventEpoch++;
    applyFast();
  }
  scheduleSync({ excludeTabId: tabId });
});

chrome.tabs.onReplaced.addListener((addedTabId, removedTabId) => {
  if (tabsById) {
    tabsById.delete(removedTabId);
    eventEpoch++;
  }
  appliedState.delete(removedTabId);
  scheduleSync({ forceTabIds: [addedTabId], excludeTabId: removedTabId });
});

// Run tab switch/close and tab grouping in the service worker so popup blur cannot abort them.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "close-and-jump") {
    (async () => {
      await chrome.tabs.update(msg.targetTabId, { active: true });
      await chrome.windows.update(msg.targetWindowId, { focused: true });
      await chrome.tabs.remove(msg.closeTabId);
      sendResponse({ ok: true });
    })().catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (msg?.type === "group-tabs") {
    (async () => {
      const { tabIds, targetWindowId, title } = msg;
      if (!Array.isArray(tabIds) || tabIds.length < 2) {
        sendResponse({ ok: false });
        return;
      }

      const tabs = await Promise.all(tabIds.map((id) => chrome.tabs.get(id).catch(() => null)));
      const valid = tabs.filter(
        (t) => t && !t.pinned && (t.groupId == null || t.groupId === -1),
      );
      if (valid.length < 2) {
        sendResponse({ ok: false });
        return;
      }

      const toMove = valid.filter((t) => t.windowId !== targetWindowId).map((t) => t.id);
      if (toMove.length > 0) {
        await chrome.tabs.move(toMove, { windowId: targetWindowId, index: -1 });
      }

      const existing = await chrome.tabGroups.query({ windowId: targetWindowId, title });
      const ids = valid.map((t) => t.id);
      const groupId = existing.length > 0
        ? await chrome.tabs.group({ groupId: existing[0].id, tabIds: ids })
        : await chrome.tabs.group({ createProperties: { windowId: targetWindowId }, tabIds: ids });

      await chrome.tabGroups.update(groupId, { title });
      sendResponse({ ok: true, groupId });
    })().catch(() => sendResponse({ ok: false }));
    return true;
  }
});
