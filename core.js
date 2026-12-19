const DEFAULT_RULE = Object.freeze({
  ignore: false,
  includeQuery: false,
  includeHash: false,
  matchPath: null,
  normalizeGoogleDocs: true,
});

export const resolveRule = (hostname, config = {}) => {
  const base = { ...DEFAULT_RULE, ...(config.defaults || {}) };
  const domains = config.domains || {};
  const host = hostname.toLowerCase();

  let bestKey = "";
  for (const rawKey of Object.keys(domains)) {
    const key = rawKey.toLowerCase();
    if (host === key || host.endsWith("." + key)) {
      if (key.length > bestKey.length) bestKey = rawKey;
    }
  }

  return bestKey ? { ...base, ...domains[bestKey] } : base;
};

const GOOGLE_DOCS_APPS = new Set([
  "document",
  "spreadsheets",
  "presentation",
  "forms",
  "drawings",
]);

const GOOGLE_DOCS_VIEW_MODES = new Set([
  "",
  "edit",
  "view",
  "preview",
  "present",
  "mobilebasic",
  "htmlview",
  "htmlpresent",
  "pub",
  "pubhtml",
  "pubembed",
  "viewform",
]);

export const parseGoogleDocsPath = (pathname) => {
  let parts = pathname.split("/").filter(Boolean);

  if (parts[0] === "a" && parts.length >= 2) {
    parts = parts.slice(2);
  }

  const app = parts[0];
  if (!GOOGLE_DOCS_APPS.has(app)) return null;
  parts = parts.slice(1);

  if (parts[0] === "u" && /^\d+$/.test(parts[1] ?? "")) {
    parts = parts.slice(2);
  }

  if (parts[0] !== "d") return null;
  parts = parts.slice(1);

  const published = parts[0] === "e";
  if (published) parts = parts.slice(1);

  const id = parts[0];
  if (!id) return null;

  const rest = parts.slice(1);
  if (rest.length > 1) return null;

  const mode = rest[0] ?? "";
  if (!GOOGLE_DOCS_VIEW_MODES.has(mode)) return null;

  return { app, published, id };
};

const compilePattern = (pattern) => {
  if (typeof pattern !== "string") return null;
  try {
    return new RegExp(pattern);
  } catch {
    return null;
  }
};

export const matchPathKey = (pathname, matchPath) => {
  const patterns = typeof matchPath === "string"
    ? [matchPath]
    : Array.isArray(matchPath)
      ? matchPath
      : [];

  for (let i = 0; i < patterns.length; i++) {
    const re = compilePattern(patterns[i]);
    if (!re) continue;
    const match = pathname.match(re);
    if (!match) continue;
    if (match.length === 1) return match[0];
    const groups = match.slice(1).map((g) => g ?? "");
    return `::match[${i}]:${JSON.stringify(groups)}`;
  }

  return null;
};

const canonicalPathname = (url, rule) => {
  if (rule.matchPath) {
    const matched = matchPathKey(url.pathname, rule.matchPath);
    if (matched !== null) return matched;
  }
  if (rule.normalizeGoogleDocs && url.hostname.toLowerCase() === "docs.google.com") {
    const doc = parseGoogleDocsPath(url.pathname);
    if (doc) {
      return doc.published
        ? `/${doc.app}/d/e/${doc.id}`
        : `/${doc.app}/d/${doc.id}`;
    }
  }
  return url.pathname;
};

export const tabKey = (rawUrl, config = {}) => {
  if (!rawUrl) return null;
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  const rule = resolveRule(url.hostname, config);
  if (rule.ignore) return null;

  let key = `${url.origin}${canonicalPathname(url, rule)}`;

  if (Array.isArray(rule.includeQuery)) {
    const kept = new URLSearchParams();
    for (const name of rule.includeQuery) {
      for (const val of url.searchParams.getAll(name)) kept.append(name, val);
    }
    const qs = kept.toString();
    if (qs) key += `?${qs}`;
  } else if (rule.includeQuery && url.search) {
    key += url.search;
  }

  if (rule.includeHash && url.hash) {
    key += url.hash;
  }

  return key;
};

export const tabUrl = (tab) => tab?.url || tab?.pendingUrl || "";

export const groupDuplicates = (tabs, config = {}) => {
  const byKey = new Map();
  for (const tab of tabs) {
    const key = tabKey(tabUrl(tab), config);
    if (!key) continue;
    const list = byKey.get(key);
    if (list) list.push(tab);
    else byKey.set(key, [tab]);
  }

  const groups = [];
  for (const [key, list] of byKey.entries()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => a.id - b.id);
    groups.push({ key, keep: sorted[0], dupes: sorted.slice(1) });
  }
  return groups;
};

export const findDuplicateForTab = (tabId, groups) => {
  for (const group of groups) {
    if (group.dupes.some((t) => t.id === tabId)) {
      return { isDuplicate: true, original: group.keep, group };
    }
  }
  return { isDuplicate: false, original: null, group: null };
};

export const diffIconStates = (tabs, prevState = new Map(), config = {}, forceTabIds = new Set()) => {
  const groups = groupDuplicates(tabs, config);
  const dupeIds = new Set();
  for (const g of groups) {
    for (const t of g.dupes) dupeIds.add(t.id);
  }

  const nextState = new Map();
  const updates = [];
  for (const tab of tabs) {
    if (tab.id == null) continue;
    const isDupe = dupeIds.has(tab.id);
    nextState.set(tab.id, isDupe);
    if (forceTabIds.has(tab.id) || prevState.get(tab.id) !== isDupe) {
      updates.push({ tabId: tab.id, isDupe });
    }
  }
  return { nextState, updates };
};

// shortcut: small 2-part TLD list instead of full PSL, upgrade if exotic multi-part TLDs matter
const COMPOUND_TLDS = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk",
  "com.au", "net.au", "org.au",
  "co.nz", "co.jp", "com.br", "com.mx", "co.in", "co.za",
]);

const IPV4_RE = /^\d+(?:\.\d+){3}$/;

export const tabHostname = (rawUrl) => {
  if (!rawUrl) return null;
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  return url.hostname.toLowerCase();
};

export const baseDomain = (hostname) => {
  const host = hostname.toLowerCase();
  if (!host.includes(".") || host.includes(":") || IPV4_RE.test(host)) return host;
  const parts = host.split(".");
  if (parts.length <= 2) return host;
  const lastTwo = parts.slice(-2).join(".");
  if (COMPOUND_TLDS.has(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join(".");
  }
  return lastTwo;
};

export const domainScopes = (rawUrl) => {
  const full = tabHostname(rawUrl);
  if (!full) return null;
  const base = baseDomain(full);
  return { full, base, hasSubdomain: full !== base };
};

export const matchingTabsForDomain = (tabs, key, { mode = "full", incognito = false } = {}) => {
  const needle = key.toLowerCase();
  const suffix = "." + needle;
  return tabs.filter((tab) => {
    if (tab.id == null || tab.pinned) return false;
    if (tab.groupId != null && tab.groupId !== -1) return false;
    if (Boolean(tab.incognito) !== Boolean(incognito)) return false;
    const host = tabHostname(tabUrl(tab));
    if (!host) return false;
    return mode === "base" ? host === needle || host.endsWith(suffix) : host === needle;
  });
};
