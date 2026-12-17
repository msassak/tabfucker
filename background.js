import { groupDuplicates, ORIGINAL_PREFIX, planPageMarks } from "./core.js";
import {
  hideDupeOverlay,
  markOriginal,
  ORIGINAL_ICON,
  showDupeOverlay,
  unmarkOriginal,
} from "./overlay.js";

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

// Run a function inside a tab's page. Fails quietly on pages Chrome won't let
// extensions touch, discarded tabs, and tabs that closed mid-refresh.
const inject = (tabId, func, args = []) =>
  chrome.scripting.executeScript({ target: { tabId }, func, args }).catch(() => {});

// Which tabs have the warning or the ORIGINAL mark. Kept in session storage so
// a service-worker restart can still take them off later.
const loadPageMarks = async () => {
  const { overlaid = [], marked = [] } = await chrome.storage.session.get(["overlaid", "marked"]);
  return { overlaid, marked };
};

const updatePages = async (groups) => {
  const prev = await loadPageMarks();
  const plan = planPageMarks(groups, prev.overlaid, prev.marked);
  await chrome.storage.session.set({
    overlaid: plan.show.map((s) => s.tabId),
    marked: plan.mark,
  });
  await Promise.all([
    ...plan.show.map((s) => inject(s.tabId, showDupeOverlay, [s.key, s.label, s.sameWindow])),
    ...plan.hide.map((tabId) => inject(tabId, hideDupeOverlay)),
    ...plan.mark.map((tabId) => inject(tabId, markOriginal, [ORIGINAL_PREFIX, ORIGINAL_ICON])),
    ...plan.unmark.map((tabId) => inject(tabId, unmarkOriginal, [ORIGINAL_PREFIX])),
  ]);
};

// Refreshes run one at a time so the saved marks never race each other.
let refreshQueue = Promise.resolve();
const refreshAll = (excludeTabId = null) => {
  refreshQueue = refreshQueue.then(() => refresh(excludeTabId)).catch(() => {});
  return refreshQueue;
};

const refresh = async (excludeTabId) => {
  const [config, allTabs] = await Promise.all([loadConfig(), chrome.tabs.query({})]);
  const tabs = excludeTabId == null ? allTabs : allTabs.filter((t) => t.id !== excludeTabId);
  const groups = groupDuplicates(tabs, config);

  const dupeIds = new Set();
  for (const g of groups) {
    for (const t of g.dupes) dupeIds.add(t.id);
  }

  await Promise.all(
    tabs.map(async (tab) => {
      if (tab.id == null) return;
      const isDupe = dupeIds.has(tab.id);
      try {
        await Promise.all([
          chrome.action.setIcon({ tabId: tab.id, path: isDupe ? ANGRY_ICON : IDLE_ICON }),
          chrome.action.setTitle({
            tabId: tab.id,
            title: isDupe ? "tabfucker: duplicate tab!" : "tabfucker",
          }),
        ]);
      } catch {
        // Tab closed mid-refresh; safe to ignore.
      }
    }),
  );

  await updatePages(groups);
};

chrome.runtime.onInstalled.addListener(() => refreshAll());
chrome.runtime.onStartup.addListener(() => refreshAll());
chrome.tabs.onCreated.addListener(() => refreshAll());
chrome.tabs.onActivated.addListener(() => refreshAll());
chrome.tabs.onRemoved.addListener((tabId) => refreshAll(tabId));
chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
  if (changeInfo.url || changeInfo.status === "complete") refreshAll();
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
