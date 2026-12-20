![Frank Booth](assets/frank.jpg)

# Let's fuck some tabs

Why does tabfucker exist? Why is it so hard to make a duplicate tab detector that doesn't request every single permission in Chrome and include 11,000 useless features? The answer: it isn't. Enter tabfucker. Tabfucker is happy ![](icons/idle-16.png) when you have no dupes. He gets angry ![](icons/angry-16.png) when he detects a duplicate tab. But he can fuck that duplicate tab, or fuck all the duplicate tabs across all of your windows. When he's happy he also lets you group related tabs by domain. Tabfucker is actually a nice guy. Just gets angry sometimes. Tabfucker saves no state and requests only two permissions: tabs and tabGroups, so he can find the tabs that need fucking. You can trust tabfucker because you can read all of the code in 2 minutes and you control when tabfucker is updated. I cannot fucking believe this feature does not exist in Chrome yet, but at least I can use Neon to vibe code it. (ty sergey)

## Installation

```
git checkout https://github.com/msassak/tabfucker.git
cd tabfucker
cp config.json.tmpl config.json
```

1. Open Chrome and go to [chrome://extensions](chrome://extensions)
2. Enable Developer mode if it isn't enabled
3. Load unpacked, navigate to the tabfucker checkout, select
4. Start fucking tabs

### Upgrading

```
cd tabfucker
git pull --ff-only
```

Then open Chrome extensions and press the reload icon under tabfucker.

## Features

- Finds and fucks duplicate tabs
- Groups ungrouped, unpinned tabs across windows
- Per-domain matching rules in `config.json`, plus Google Docs URL normalization

## Config

Copy `config.json.tmpl` to `config.json`. Top-level keys are `defaults` and `domains` (domain entries match exact host and subdomains; most specific wins):

- `ignore` (`bool`, default `false`): exclude domain from duplicate detection.
- `includeQuery` (`bool | string[]`, default `false`): keep full query string (`true`) or only listed params (e.g. `["v"]`).
- `includeHash` (`bool`, default `false`): include `#hash` in the tab key.
- `matchPath` (`string | string[]`, default `null`): regex(es) matched against the URL path (first match wins). Uses the full match when there are no capture groups, or the captured groups when present.
- `normalizeGoogleDocs` (`bool`, default `true`): normalize `docs.google.com` URLs across account prefixes (`/u/0/`, `/a/<domain>/`) and view/edit suffixes.

Changes to `config.json` take effect immediately.

## License

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](LICENSE)

Licensed under [`MITNC-1.0`](LICENSE) (MIT + NO CLAUDE License).
