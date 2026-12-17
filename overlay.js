// Functions here run inside web pages through chrome.scripting.executeScript.
// Chrome sends each one as source text, so a function must not use anything
// from outside its own body: pass data in through `args`.
//
// They build the DOM with createElement (no innerHTML) and style it with a
// constructed stylesheet in a closed shadow root, so page CSS, CSP and
// Trusted Types can't break or block them. Page titles only go in as text.

// Yellow check badge: the original tab's favicon while a dupe of it is open.
export const ORIGINAL_ICON =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">' +
      '<rect width="16" height="16" rx="4" fill="#facc15"/>' +
      '<path d="M4 8.5l2.5 2.5L12 5.5" fill="none" stroke="#111" stroke-width="2.2" ' +
      'stroke-linecap="round" stroke-linejoin="round"/></svg>',
  );

// Full-page "THIS IS A DUPE" warning. Clicking it dismisses it for this page
// and this duplicate URL; the flag lives in the extension's isolated world,
// so it resets when the page reloads.
export function showDupeOverlay(key, originalLabel, sameWindow) {
  const HOST_ID = "tabfucker-dupe-overlay";
  if (globalThis.__tabfuckerDismissedKey === key) return;

  const where = sameWindow ? "Already open in this window:" : "Already open in another window:";
  const existing = document.getElementById(HOST_ID);
  if (existing) {
    const same =
      existing.dataset.key === key &&
      existing.dataset.label === originalLabel &&
      existing.dataset.where === where;
    if (same) return;
    existing.remove();
  }

  const css = `
    :host { all: initial; }
    button {
      position: fixed; inset: 0; width: 100vw; height: 100vh; margin: 0; padding: 40px 24px;
      box-sizing: border-box; border: 0; border-radius: 0; background: #991b1b; color: #fff;
      cursor: pointer; display: flex; flex-direction: column; align-items: center;
      justify-content: center; gap: 28px; text-align: center;
      font-family: system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif;
      animation: tf-pulse .6s ease-in-out infinite alternate;
    }
    button:focus-visible { outline: 4px solid #facc15; outline-offset: -12px; }
    .stripe {
      position: absolute; left: 0; right: 0; height: 18px;
      background: repeating-linear-gradient(-45deg, #facc15 0 22px, #111 22px 44px);
    }
    .top { top: 0; } .bottom { bottom: 0; }
    .word {
      font-size: min(9vw, 20vh); font-weight: 900; line-height: 1; letter-spacing: -0.01em;
      color: #fff; text-shadow: 0 0 32px rgba(255, 80, 80, .9), 0 6px 0 #450a0a;
      animation: tf-flash 1.2s steps(1, end) infinite;
    }
    .where {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 12px;
      max-width: 100%; font-size: 22px; font-weight: 600;
    }
    .pill {
      display: flex; align-items: center; gap: 8px; min-width: 0; max-width: 80vw;
      padding: 6px 14px; border-radius: 8px; background: #202124; color: #e8eaed;
      font-size: 16px; font-weight: 500;
    }
    .pill svg { flex: none; }
    .pill-title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .hint { font-size: 20px; font-weight: 700; letter-spacing: .2em; text-transform: uppercase; }
    @keyframes tf-pulse { from { background-color: #7f1d1d; } to { background-color: #c81e1e; } }
    @keyframes tf-flash { 0%, 100% { color: #fff; } 50% { color: #fde047; } }
    @media (prefers-reduced-motion: reduce) { button, .word { animation: none; } }
  `;

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };

  const SVG = "http://www.w3.org/2000/svg";
  const badge = document.createElementNS(SVG, "svg");
  badge.setAttribute("width", "16");
  badge.setAttribute("height", "16");
  badge.setAttribute("viewBox", "0 0 16 16");
  badge.setAttribute("aria-hidden", "true");
  const rect = document.createElementNS(SVG, "rect");
  for (const [k, v] of [["width", "16"], ["height", "16"], ["rx", "4"], ["fill", "#facc15"]]) {
    rect.setAttribute(k, v);
  }
  const check = document.createElementNS(SVG, "path");
  for (const [k, v] of [
    ["d", "M4 8.5l2.5 2.5L12 5.5"], ["fill", "none"], ["stroke", "#111"],
    ["stroke-width", "2.2"], ["stroke-linecap", "round"], ["stroke-linejoin", "round"],
  ]) {
    check.setAttribute(k, v);
  }
  badge.append(rect, check);

  const pill = el("span", "pill");
  pill.append(badge, el("span", "pill-title", originalLabel));
  const whereRow = el("span", "where");
  whereRow.append(el("span", "", where), pill);

  const button = el("button");
  button.type = "button";
  button.setAttribute("aria-label", `This is a dupe. ${where} ${originalLabel}. Click to dismiss.`);
  button.append(
    el("span", "stripe top"),
    el("span", "word", "THIS IS A DUPE"),
    whereRow,
    el("span", "hint", "Click anywhere to dismiss"),
    el("span", "stripe bottom"),
  );

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.dataset.key = key;
  host.dataset.label = originalLabel;
  host.dataset.where = where;
  host.style.cssText = "all: initial; position: fixed; inset: 0; z-index: 2147483647;";
  const root = host.attachShadow({ mode: "closed" });
  try {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(css);
    root.adoptedStyleSheets = [sheet];
  } catch {
    root.append(el("style", "", css));
  }
  root.append(button);

  button.addEventListener("click", (event) => {
    event.stopPropagation();
    globalThis.__tabfuckerDismissedKey = key;
    host.remove();
  });

  document.documentElement.append(host);
}

export function hideDupeOverlay() {
  document.getElementById("tabfucker-dupe-overlay")?.remove();
}

// Mark the original tab in the tab bar: prefix its title and swap its favicon.
// The page's own icon links are switched off (and remembered) so ours wins,
// and an observer on <head> puts the marks back if the site rewrites them.
export function markOriginal(prefix, iconHref) {
  const ICON_ID = "tabfucker-original-icon";
  const apply = () => {
    if (!document.title.startsWith(prefix)) document.title = prefix + document.title;
    for (const link of document.querySelectorAll('link[rel~="icon" i]')) {
      if (link.id === ICON_ID) continue;
      link.dataset.tabfuckerRel = link.getAttribute("rel");
      link.setAttribute("rel", "tabfucker-hidden-icon");
    }
    if (!document.getElementById(ICON_ID)) {
      const icon = document.createElement("link");
      icon.id = ICON_ID;
      icon.rel = "icon";
      icon.href = iconHref;
      (document.head || document.documentElement).append(icon);
    }
  };

  apply();
  if (!globalThis.__tabfuckerOriginalObserver) {
    const observer = new MutationObserver(apply);
    observer.observe(document.head || document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    globalThis.__tabfuckerOriginalObserver = observer;
  }
}

export function unmarkOriginal(prefix) {
  globalThis.__tabfuckerOriginalObserver?.disconnect();
  globalThis.__tabfuckerOriginalObserver = undefined;
  document.getElementById("tabfucker-original-icon")?.remove();
  for (const link of document.querySelectorAll("link[data-tabfucker-rel]")) {
    link.setAttribute("rel", link.dataset.tabfuckerRel);
    delete link.dataset.tabfuckerRel;
  }
  if (document.title.startsWith(prefix)) document.title = document.title.slice(prefix.length);
}
