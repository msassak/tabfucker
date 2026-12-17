import {
  domainScopes,
  findDuplicateForTab,
  groupDuplicates,
  matchingTabsForDomain,
  tabUrl,
} from "./core.js";

const loadConfig = async () => {
  try {
    const res = await fetch(chrome.runtime.getURL("config.json"), { cache: "no-store" });
    return await res.json();
  } catch {
    return {};
  }
};

const makeRow = (tagText, tagClass, tab) => {
  const row = document.createElement("div");
  row.className = "row";

  const tag = document.createElement("span");
  tag.className = `tag ${tagClass}`;
  tag.textContent = tagText;

  const text = document.createElement("span");
  text.className = "row-text";
  text.textContent = tab.title || tabUrl(tab);
  text.title = tabUrl(tab);

  row.append(tag, text);
  return row;
};

const render = async () => {
  const [config, tabs, activeTabs] = await Promise.all([
    loadConfig(),
    chrome.tabs.query({}),
    chrome.tabs.query({ active: true, currentWindow: true }),
  ]);

  const activeTab = activeTabs[0];
  const groups = groupDuplicates(tabs, config);
  const totalDupes = groups.reduce((sum, g) => sum + g.dupes.length, 0);
  const current = activeTab ? findDuplicateForTab(activeTab.id, groups) : { isDuplicate: false };

  const status = document.getElementById("status");
  if (current.isDuplicate) {
    status.textContent = "Duplicate tab";
    status.className = "pill angry";
  } else if (totalDupes > 0) {
    status.textContent = `${totalDupes} dupe${totalDupes === 1 ? "" : "s"} open`;
    status.className = "pill";
  } else {
    status.textContent = "Clean";
    status.className = "pill";
  }

  const dupeCard = document.getElementById("dupe-card");
  if (current.isDuplicate) {
    dupeCard.hidden = false;
    document.getElementById("orig-title").textContent = current.original.title || "(untitled)";
    document.getElementById("orig-url").textContent = tabUrl(current.original);
    document.getElementById("btn-jump").onclick = async () => {
      await chrome.runtime.sendMessage({
        type: "close-and-jump",
        closeTabId: activeTab.id,
        targetTabId: current.original.id,
        targetWindowId: current.original.windowId,
      });
      window.close();
    };
  } else {
    dupeCard.hidden = true;
  }

  const btnAll = document.getElementById("btn-fuck-all");
  const allList = document.getElementById("all-list");
  const groupSection = document.getElementById("group-section");
  allList.className = "";
  allList.replaceChildren();
  groupSection.hidden = true;

  if (totalDupes === 0) {
    btnAll.disabled = true;
    btnAll.textContent = "No duplicates to fuck";
    renderGroupSection(activeTab, tabs);
    return;
  }

  btnAll.disabled = false;
  btnAll.textContent = `Fuck all the tabs (${totalDupes})`;
  btnAll.onclick = () => {
    allList.replaceChildren();
    for (const g of groups) {
      const box = document.createElement("div");
      box.className = "group";
      box.append(makeRow("KEEP", "tag-keep", g.keep));
      for (const d of g.dupes) box.append(makeRow("CLOSE", "tag-close", d));
      allList.append(box);
    }

    const confirmWrap = document.createElement("div");
    confirmWrap.className = "confirm-wrap";
    const confirmBtn = document.createElement("button");
    confirmBtn.className = "btn-danger";
    confirmBtn.textContent = `Close ${totalDupes} duplicate${totalDupes === 1 ? "" : "s"}`;
    confirmBtn.onclick = async () => {
      const ids = groups.flatMap((g) => g.dupes.map((t) => t.id));
      await chrome.tabs.remove(ids);
      await render();
    };
    confirmWrap.append(confirmBtn);
    allList.append(confirmWrap);
    allList.className = "open";
  };
};

const renderGroupSection = (activeTab, tabs) => {
  const section = document.getElementById("group-section");
  const scopes = activeTab ? domainScopes(tabUrl(activeTab)) : null;
  if (!scopes) {
    section.hidden = true;
    return;
  }

  const rawOptions = scopes.hasSubdomain
    ? [
        { mode: "full", key: scopes.full },
        { mode: "base", key: scopes.base },
      ]
    : [{ mode: "full", key: scopes.full }];

  const options = rawOptions.map((opt) => ({
    ...opt,
    matches: matchingTabsForDomain(tabs, opt.key, {
      mode: opt.mode,
      incognito: activeTab.incognito,
    }),
  }));

  const firstGroupable = options.find((opt) => opt.matches.length >= 2);
  if (!firstGroupable) {
    section.hidden = true;
    return;
  }

  section.hidden = false;
  const toggle = document.getElementById("group-toggle");
  const list = document.getElementById("group-list");
  const confirmBtn = document.getElementById("btn-group-confirm");

  let selected = firstGroupable;

  const renderSelection = () => {
    toggle.replaceChildren();
    for (const opt of options) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = opt.key;
      btn.title = opt.key;
      if (opt.mode === selected.mode) btn.className = "active";
      btn.onclick = () => {
        selected = opt;
        renderSelection();
      };
      toggle.append(btn);
    }

    const { matches } = selected;

    list.replaceChildren();
    if (matches.length > 0) {
      const box = document.createElement("div");
      box.className = "group";
      for (const tab of matches) {
        const sameWin = tab.windowId === activeTab.windowId;
        box.append(makeRow(sameWin ? "HERE" : "WIN", sameWin ? "tag-keep" : "tag-win", tab));
      }
      list.append(box);
    }

    confirmBtn.disabled = matches.length < 2;
    confirmBtn.textContent =
      matches.length < 2
        ? "Need at least 2 tabs"
        : `Group ${matches.length} tabs`;

    confirmBtn.onclick = async () => {
      confirmBtn.disabled = true;
      const res = await chrome.runtime.sendMessage({
        type: "group-tabs",
        tabIds: matches.map((t) => t.id),
        targetWindowId: activeTab.windowId,
        title: selected.key,
      });
      if (res?.ok) window.close();
      else await render();
    };
  };

  renderSelection();
};

render();
