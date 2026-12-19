import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  baseDomain,
  diffIconStates,
  domainScopes,
  findDuplicateForTab,
  groupDuplicates,
  matchingTabsForDomain,
  matchPathKey,
  parseGoogleDocsPath,
  tabKey,
} from "./core.js";

const cfg = {
  defaults: { includeQuery: false, includeHash: false },
  domains: {
    "youtube.com": { includeQuery: ["v"] },
    "ignored.example.com": { ignore: true },
    "spa.example.com": { includeHash: true },
    "search.example.com": { includeQuery: true },
  },
};

test("tabKey strips query and hash by default", () => {
  assert.equal(
    tabKey("https://github.com/org/repo/pull/1?w=1#diff-123", cfg),
    "https://github.com/org/repo/pull/1",
  );
  assert.equal(tabKey("chrome://extensions", cfg), null);
});

test("per-domain overrides: ignore, includeQuery list/bool, includeHash, subdomains", () => {
  assert.equal(tabKey("https://ignored.example.com/page/1", cfg), null);
  assert.equal(
    tabKey("https://www.youtube.com/watch?v=abc&t=42", cfg),
    "https://www.youtube.com/watch?v=abc",
  );
  assert.notEqual(
    tabKey("https://www.youtube.com/watch?v=abc", cfg),
    tabKey("https://www.youtube.com/watch?v=xyz", cfg),
  );
  assert.equal(
    tabKey("https://spa.example.com/app#route/a", cfg),
    "https://spa.example.com/app#route/a",
  );
  assert.equal(
    tabKey("https://search.example.com/q?a=1&b=2", cfg),
    "https://search.example.com/q?a=1&b=2",
  );
});

test("groupDuplicates keeps lowest tab.id across windows and identifies dupes", () => {
  const tabs = [
    { id: 20, windowId: 2, url: "https://example.com/a?x=2" },
    { id: 5, windowId: 1, url: "https://example.com/a?x=1#top" },
    { id: 12, windowId: 1, url: "https://example.com/b" },
    { id: 30, windowId: 3, pendingUrl: "https://example.com/a" },
  ];

  const groups = groupDuplicates(tabs, cfg);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].keep.id, 5);
  assert.deepEqual(
    groups[0].dupes.map((t) => t.id),
    [20, 30],
  );

  assert.equal(findDuplicateForTab(5, groups).isDuplicate, false);
  const info = findDuplicateForTab(20, groups);
  assert.equal(info.isDuplicate, true);
  assert.equal(info.original.id, 5);
});

test("domainScopes extracts full and base domain", () => {
  assert.deepEqual(domainScopes("https://github.example.org/org/repo"), {
    full: "github.example.org",
    base: "example.org",
    hasSubdomain: true,
  });
  assert.deepEqual(domainScopes("https://example.org/about"), {
    full: "example.org",
    base: "example.org",
    hasSubdomain: false,
  });
  assert.equal(baseDomain("a.b.bbc.co.uk"), "bbc.co.uk");
  assert.equal(baseDomain("127.0.0.1"), "127.0.0.1");
  assert.equal(baseDomain("localhost"), "localhost");
  assert.equal(domainScopes("chrome://extensions"), null);
});

test("matchingTabsForDomain matches full vs base across windows and skips pinned/grouped/incognito mismatch", () => {
  const tabs = [
    { id: 1, windowId: 1, groupId: -1, url: "https://github.example.org/a" },
    { id: 2, windowId: 2, url: "https://github.example.org/b" },
    { id: 3, windowId: 2, url: "https://app.example.org/c" },
    { id: 4, windowId: 1, url: "https://example.org/" },
    { id: 5, windowId: 1, url: "https://notexample.org/" },
    { id: 6, windowId: 1, url: "https://github.example.org/pinned", pinned: true },
    { id: 7, windowId: 3, url: "https://github.example.org/private", incognito: true },
    { id: 8, windowId: 1, groupId: 42, url: "https://github.example.org/grouped" },
  ];

  assert.deepEqual(
    matchingTabsForDomain(tabs, "github.example.org", { mode: "full" }).map((t) => t.id),
    [1, 2],
  );
  assert.deepEqual(
    matchingTabsForDomain(tabs, "example.org", { mode: "base" }).map((t) => t.id),
    [1, 2, 3, 4],
  );
  assert.deepEqual(
    matchingTabsForDomain(tabs, "github.example.org", { mode: "full", incognito: true }).map((t) => t.id),
    [7],
  );
});

test("parseGoogleDocsPath parses resource and published URLs and rejects non-view/non-doc paths", () => {
  assert.deepEqual(parseGoogleDocsPath("/document/d/1AbC_dEf-123/edit"), {
    app: "document",
    published: false,
    id: "1AbC_dEf-123",
  });
  assert.deepEqual(parseGoogleDocsPath("/document/u/0/d/1AbC_dEf-123/view"), {
    app: "document",
    published: false,
    id: "1AbC_dEf-123",
  });
  assert.deepEqual(parseGoogleDocsPath("/a/example.com/spreadsheets/u/2/d/1XyZ/preview"), {
    app: "spreadsheets",
    published: false,
    id: "1XyZ",
  });
  assert.deepEqual(parseGoogleDocsPath("/presentation/d/1Deck/present"), {
    app: "presentation",
    published: false,
    id: "1Deck",
  });
  assert.deepEqual(parseGoogleDocsPath("/drawings/d/1Draw"), {
    app: "drawings",
    published: false,
    id: "1Draw",
  });
  assert.deepEqual(parseGoogleDocsPath("/forms/u/1/d/e/1FAIpQLSe/viewform"), {
    app: "forms",
    published: true,
    id: "1FAIpQLSe",
  });
  assert.deepEqual(parseGoogleDocsPath("/document/d/e/2PACX-abc/pub"), {
    app: "document",
    published: true,
    id: "2PACX-abc",
  });

  assert.equal(parseGoogleDocsPath("/document/d/1AbC/copy"), null);
  assert.equal(parseGoogleDocsPath("/document/d/1AbC/export"), null);
  assert.equal(parseGoogleDocsPath("/document/d/1AbC/edit/extra"), null);
  assert.equal(parseGoogleDocsPath("/document/d/e"), null);
  assert.equal(parseGoogleDocsPath("/document/u/0/"), null);
  assert.equal(parseGoogleDocsPath("/document/create"), null);
  assert.equal(parseGoogleDocsPath("/unknown/d/1AbC/edit"), null);
});

test("tabKey canonicalizes docs.google.com URLs and respects config overrides", () => {
  const tmplCfg = JSON.parse(readFileSync(new URL("./config.json.tmpl", import.meta.url), "utf8"));

  const variants = [
    "https://docs.google.com/document/d/1AbC/edit",
    "https://docs.google.com/document/d/1AbC/edit?usp=sharing#heading=h.1",
    "https://docs.google.com/document/u/0/d/1AbC/edit?tab=t.0",
    "https://docs.google.com/document/u/1/d/1AbC/view",
    "https://docs.google.com/a/example.com/document/d/1AbC/preview",
    "https://docs.google.com/document/d/1AbC/",
    "https://docs.google.com/document/d/1AbC",
  ];
  for (const url of variants) {
    assert.equal(tabKey(url, tmplCfg), "https://docs.google.com/document/d/1AbC");
  }

  assert.notEqual(
    tabKey("https://docs.google.com/document/d/1AbC/edit", tmplCfg),
    tabKey("https://docs.google.com/document/d/1abc/edit", tmplCfg),
  );
  assert.notEqual(
    tabKey("https://docs.google.com/document/d/1AbC/edit", tmplCfg),
    tabKey("https://docs.google.com/spreadsheets/d/1AbC/edit", tmplCfg),
  );
  assert.notEqual(
    tabKey("https://docs.google.com/document/d/1AbC/edit", tmplCfg),
    tabKey("https://docs.google.com/document/d/1AbC/copy", tmplCfg),
  );
  assert.equal(
    tabKey("https://docs.google.com/forms/u/0/d/e/1FAIpQL/viewform", tmplCfg),
    tabKey("https://docs.google.com/forms/d/e/1FAIpQL/viewform", tmplCfg),
  );

  // Explicit user overrides still work on docs.google.com
  assert.equal(
    tabKey("https://docs.google.com/document/d/1AbC/edit", {
      domains: { "docs.google.com": { ignore: true } },
    }),
    null,
  );
  const perTabCfg = { domains: { "docs.google.com": { includeQuery: ["tab"] } } };
  assert.equal(
    tabKey("https://docs.google.com/document/u/0/d/1AbC/edit?tab=t.0", perTabCfg),
    tabKey("https://docs.google.com/document/d/1AbC/edit?tab=t.0", perTabCfg),
  );
  assert.notEqual(
    tabKey("https://docs.google.com/document/d/1AbC/edit?tab=t.0", perTabCfg),
    tabKey("https://docs.google.com/document/d/1AbC/edit?tab=t.1", perTabCfg),
  );

  // normalizeGoogleDocs can be disabled via defaults or per-domain rule
  for (const disabledCfg of [
    { defaults: { normalizeGoogleDocs: false } },
    { domains: { "docs.google.com": { normalizeGoogleDocs: false } } },
  ]) {
    assert.equal(
      tabKey("https://docs.google.com/document/u/0/d/1AbC/edit", disabledCfg),
      "https://docs.google.com/document/u/0/d/1AbC/edit",
    );
    assert.notEqual(
      tabKey("https://docs.google.com/document/u/0/d/1AbC/edit", disabledCfg),
      tabKey("https://docs.google.com/document/d/1AbC/view", disabledCfg),
    );
  }
});

test("groupDuplicates detects duplicate Google Docs tabs across url variants", () => {
  const tmplCfg = JSON.parse(readFileSync(new URL("./config.json.tmpl", import.meta.url), "utf8"));
  const tabs = [
    { id: 10, windowId: 1, url: "https://docs.google.com/document/u/0/d/1DocA/edit?usp=sharing" },
    { id: 25, windowId: 2, url: "https://docs.google.com/document/d/1DocA/view#heading=h.abc" },
    { id: 30, windowId: 1, url: "https://docs.google.com/spreadsheets/d/1SheetA/edit#gid=0" },
    { id: 40, windowId: 2, url: "https://docs.google.com/spreadsheets/u/1/d/1SheetA/edit?gid=99#gid=99" },
    { id: 50, windowId: 1, url: "https://docs.google.com/document/d/1DocB/edit" },
  ];

  const groups = groupDuplicates(tabs, tmplCfg);
  assert.equal(groups.length, 2);
  assert.deepEqual(
    groups.map((g) => ({ keep: g.keep.id, dupes: g.dupes.map((d) => d.id) })),
    [
      { keep: 10, dupes: [25] },
      { keep: 30, dupes: [40] },
    ],
  );
});

test("matchPathKey supports single/array patterns, capture groups, pattern isolation, and invalid regexes", () => {
  assert.equal(
    matchPathKey("/msassak/tabfucker/pull/5/changes", "^/[^/]+/[^/]+/pull/\\d+"),
    "/msassak/tabfucker/pull/5",
  );
  assert.equal(matchPathKey("/msassak/tabfucker/settings", "^/[^/]+/[^/]+/pull/\\d+"), null);

  // Capture groups skip middle segments and isolate distinct patterns
  const patterns = [
    "^/([^/]+)/(?:u/\\d+/)?items/(\\d+)",
    "^/([^/]+)/(?:u/\\d+/)?tasks/(\\d+)",
  ];
  assert.equal(
    matchPathKey("/acme/u/0/items/42/edit", patterns),
    matchPathKey("/acme/items/42/view", patterns),
  );
  assert.notEqual(
    matchPathKey("/acme/items/42", patterns),
    matchPathKey("/acme/tasks/42", patterns),
  );
  assert.notEqual(
    matchPathKey("/acme/items/42", patterns),
    matchPathKey("/other/items/42", patterns),
  );

  // Invalid regex is skipped instead of throwing
  assert.equal(
    matchPathKey("/msassak/tabfucker/pull/5/changes", ["[invalid", "^/[^/]+/[^/]+/pull/\\d+"]),
    "/msassak/tabfucker/pull/5",
  );
});

test("tabKey and groupDuplicates match GitHub PR and issue subpaths via default config", () => {
  const tmplCfg = JSON.parse(readFileSync(new URL("./config.json.tmpl", import.meta.url), "utf8"));

  assert.equal(
    tabKey("https://github.com/msassak/tabfucker/pull/5", tmplCfg),
    "https://github.com/msassak/tabfucker/pull/5",
  );
  assert.equal(
    tabKey("https://github.com/msassak/tabfucker/pull/5/changes", tmplCfg),
    "https://github.com/msassak/tabfucker/pull/5",
  );
  assert.equal(
    tabKey("https://github.com/msassak/tabfucker/pull/5/files?w=1#diff-1", tmplCfg),
    "https://github.com/msassak/tabfucker/pull/5",
  );
  assert.notEqual(
    tabKey("https://github.com/msassak/tabfucker/pull/5", tmplCfg),
    tabKey("https://github.com/msassak/tabfucker/pull/50", tmplCfg),
  );
  assert.notEqual(
    tabKey("https://github.com/msassak/tabfucker/pull/5", tmplCfg),
    tabKey("https://github.com/other/repo/pull/5", tmplCfg),
  );
  assert.notEqual(
    tabKey("https://github.com/msassak/tabfucker/pull/5", tmplCfg),
    tabKey("https://github.com/msassak/tabfucker/issues/5", tmplCfg),
  );
  assert.notEqual(
    tabKey("https://github.com/msassak/tabfucker/blob/main/core.js", tmplCfg),
    tabKey("https://github.com/msassak/tabfucker/blob/main/popup.js", tmplCfg),
  );

  const tabs = [
    { id: 1, windowId: 1, url: "https://github.com/msassak/tabfucker/pull/5" },
    { id: 2, windowId: 2, url: "https://github.com/msassak/tabfucker/pull/5/changes" },
    { id: 3, windowId: 1, url: "https://github.com/msassak/tabfucker/pull/5/checks" },
    { id: 4, windowId: 1, url: "https://github.com/msassak/tabfucker/pull/6" },
  ];
  const groups = groupDuplicates(tabs, tmplCfg);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].keep.id, 1);
  assert.deepEqual(
    groups[0].dupes.map((t) => t.id),
    [2, 3],
  );
});

test("diffIconStates emits only changed or forced tabs and drops closed tabs", () => {
  const tab1 = { id: 1, url: "https://example.com/a" };
  const tab2 = { id: 2, url: "https://example.com/b" };
  const tab3 = { id: 3, pendingUrl: "https://example.com/a" };

  // Initial pass updates all tabs
  const s1 = diffIconStates([tab1, tab2], new Map(), cfg);
  assert.deepEqual(s1.updates, [
    { tabId: 1, isDupe: false },
    { tabId: 2, isDupe: false },
  ]);

  // No-op pass emits nothing
  const s2 = diffIconStates([tab1, tab2], s1.nextState, cfg);
  assert.deepEqual(s2.updates, []);

  // New duplicate tab emits only the new tab
  const s3 = diffIconStates([tab1, tab2, tab3], s2.nextState, cfg);
  assert.deepEqual(s3.updates, [{ tabId: 3, isDupe: true }]);

  // Forced tab emits even when isDupe is unchanged (e.g. navigation commit icon reset)
  const s4 = diffIconStates([tab1, tab2, tab3], s3.nextState, cfg, new Set([3]));
  assert.deepEqual(s4.updates, [{ tabId: 3, isDupe: true }]);

  // Closing the original promotes tab 3 to non-dupe and drops tab 1 from nextState
  const s5 = diffIconStates([tab2, tab3], s4.nextState, cfg);
  assert.deepEqual(s5.updates, [{ tabId: 3, isDupe: false }]);
  assert.equal(s5.nextState.has(1), false);
});
