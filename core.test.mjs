import test from "node:test";
import assert from "node:assert/strict";
import {
  baseDomain,
  domainScopes,
  findDuplicateForTab,
  groupDuplicates,
  matchingTabsForDomain,
  ORIGINAL_PREFIX,
  planPageMarks,
  stripOriginalMark,
  tabKey,
} from "./core.js";

const cfg = {
  defaults: { includeQuery: false, includeHash: false },
  domains: {
    "youtube.com": { includeQuery: ["v"] },
    "docs.google.com": { ignore: true },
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
  assert.equal(tabKey("https://docs.google.com/document/d/1", cfg), null);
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

test("stripOriginalMark removes only a leading ORIGINAL prefix", () => {
  assert.equal(stripOriginalMark(`${ORIGINAL_PREFIX}Example Domain`), "Example Domain");
  assert.equal(stripOriginalMark("Example Domain"), "Example Domain");
  assert.equal(stripOriginalMark(`Re: ${ORIGINAL_PREFIX}x`), `Re: ${ORIGINAL_PREFIX}x`);
  assert.equal(stripOriginalMark(undefined), "");
});

test("planPageMarks warns on dupes, marks originals, and clears tabs that stopped being either", () => {
  const tabs = [
    { id: 5, windowId: 1, url: "https://example.com/a", title: `${ORIGINAL_PREFIX}Page A` },
    { id: 20, windowId: 1, url: "https://example.com/a", title: "Page A" },
    { id: 30, windowId: 2, url: "https://example.com/a", title: "Page A" },
    { id: 12, windowId: 1, url: "https://example.com/b", title: "Page B" },
    { id: 40, windowId: 1, url: "https://example.com/c" },
    { id: 41, windowId: 1, url: "https://example.com/c" },
  ];
  const groups = groupDuplicates(tabs, cfg);
  const plan = planPageMarks(groups, [20, 99], [5, 77]);

  assert.deepEqual(
    plan.show.map((s) => [s.tabId, s.label, s.sameWindow]),
    [
      [20, `${ORIGINAL_PREFIX}Page A`, true],
      [30, `${ORIGINAL_PREFIX}Page A`, false],
      [41, `${ORIGINAL_PREFIX}https://example.com/c`, true],
    ],
  );
  assert.equal(plan.show[0].key, "https://example.com/a");
  assert.deepEqual(plan.mark, [5, 40]);
  assert.deepEqual(plan.hide, [99]);
  assert.deepEqual(plan.unmark, [77]);

  const empty = planPageMarks([], [20, 30], [5]);
  assert.deepEqual(empty, { show: [], mark: [], hide: [20, 30], unmark: [5] });
});
