# TokenBar

**100% local, zero-server power bar for ChatGPT, Claude & Gemini.**

Stop installing four bloated, closed-source extensions that ask for `"Read and change all your data on all websites"`. **TokenBar** is a tiny, zero-build, Manifest V3 Chrome extension combining the three things power users actually need across AI web apps:

1. **Local Context & Quota Warnings** — Live estimated token counter (thread + active draft) and rolling message-window tracker per platform (e.g., Claude 5h window, ChatGPT 3h window, Gemini 24h window) with soft warnings (`75%` / `90%`) and toolbar badge.
2. **Clean Markdown Export & One-Click Model Handoff** — Export any conversation to Obsidian/Notion-ready `.md` (with YAML frontmatter, fenced code blocks + language tags, tables, links), or pack the thread into a **budget-aware handoff prompt** (`Short ~1.6k` / `Balanced ~4k` / `Full ~16k`) and continue seamlessly in Claude, ChatGPT, or Gemini. Never auto-submits.
3. **Instant In-Chat & Cross-Platform Search (`Alt+K` / `Ctrl+Shift+K`)** — Spotlight-style Shadow DOM palette that searches every message in the current chat (with 1-click scroll & highlight) *plus* your locally indexed archive across all three platforms.

> **Türkçe özet:** ChatGPT, Claude ve Gemini için **%100 yerel, sunucusuz, sıfır derleme (zero-build)** açık kaynak Chrome eklentisi. Tahmini bağlam/kota uyarısı, tek tıkla temiz Markdown çıktısı, bütçe kontrollü model geçişi (*handoff*), sohbet içi ve platformlar arası hızlı arama (`Alt+K`) içerir. Arayüz **TR / EN** desteklidir.

---

## Privacy First (Auditable)

- **Zero backend / zero telemetry / zero external API calls.**
- **Zero build step:** plain ES scripts you can read line-by-line before installing.
- **Minimal MV3 permissions:** `storage`, `alarms`, `clipboardWrite` (no `<all_urls>`, no `tabs` permission).
- **Scoped strictly to 4 hosts:** `chatgpt.com`, `chat.openai.com`, `claude.ai`, `gemini.google.com`.
- See [PRIVACY.md](PRIVACY.md) for the full policy.

---

## Quick Install (Developer Mode — 20 seconds)

No `npm install`, no bundler, no API key required:

1. Download or clone this repo.
2. Open `chrome://extensions` in Chrome / Brave / Edge.
3. Enable **Developer mode** (top-right).
4. Click **Load unpacked** and select the `TokenBar` folder.
5. Open ChatGPT, Claude, or Gemini — press **`Alt+K`** (or click the floating pill).

---

## Features

| Feature | Details |
|---|---|
| Floating pill HUD | Shadow DOM isolated so host CSS never collides; shows `~ctx tokens`, `% of limit`, `msgs/cap`, and live draft token count |
| Quota estimation | Tracks rolling local message windows (configurable hours & caps per platform), reset countdown, and toolbar badge |
| Honest labeling | All token & quota numbers are clearly marked as local estimates; direct shortcut to Claude's official `Settings → Usage` page |
| Clean `.md` export | Preserves headings, lists, blockquotes, links, GFM tables, and fenced code blocks with language tags |
| Cross-model handoff | Prioritizes recent turns verbatim and compresses earlier user prompts into an outline to fit your token budget |
| Cross-platform search | Automatically indexes viewed conversations locally in `chrome.storage.local` (auto-capped, JSON backup/import/wipe) |
| Bilingual UI | One-click **EN / TR** toggle in the popup |

---

## Honest Limitations (v0.2)

- **Real-time limits per platform:** Claude (`claude.ai`) and ChatGPT (`chatgpt.com`) are queried via each platform's own same-origin session endpoint (zero extra permissions, no tokens stored). Because these are internal web endpoints, a site update can occasionally fall back cleanly to the local estimate (`EST`). Gemini consumer web currently uses local estimates (`EST`).
- **DOM changes happen:** AI web apps update class names occasionally. Adapters in [src/content/adapters.js](src/content/adapters.js) use ordered multi-selector fallbacks; PRs updating selectors are super welcome! See [CONTRIBUTING.md](CONTRIBUTING.md).
- **Handoff never auto-submits:** On the target platform, TokenBar shows a bottom-right *"Paste into Chat"* banner so you always review before sending.

---

## Development & Tests

```bash
node --test tests/core.test.js
```

Run icon regeneration (pure Python stdlib, no dependencies):

```bash
python scripts/generate-icons.py
```

### Project Layout

```text
TokenBar/
├── manifest.json              # MV3 manifest (minimal permissions)
├── icons/                     # Generated 16/48/128 PNG icons
├── scripts/generate-icons.py  # Pure-stdlib icon generator
├── src/
│   ├── shared/
│   │   ├── defaults.js        # Platforms, caps, budgets, storage keys
│   │   ├── i18n.js            # EN + TR dictionaries
│   │   └── core.js            # Pure testable logic (tokens, Markdown, handoff, search)
│   ├── content/
│   │   ├── adapters.js        # ChatGPT, Claude & Gemini DOM adapters
│   │   ├── hud.css            # Isolated Shadow DOM styles
│   │   └── content.js         # Floating pill, Alt+K palette, handoff banner
│   ├── background/
│   │   └── service-worker.js  # Toolbar badge, rolling window alarm, URL allowlist guard
│   └── popup/
│       ├── popup.html         # Usage, Search & Settings tabs
│       ├── popup.css
│       └── popup.js
├── tests/core.test.js         # Built-in Node unit tests + manifest/i18n verification
└── docs/LAUNCH_PLAN.md        # Competitor gaps, open-core pricing & launch checklist
```

---

## Roadmap

- [ ] **v0.2:** Local-only PII / API-key redactor before pasting into prompts (reversible placeholders)
- [ ] **v0.3:** Perplexity & DeepSeek adapters + custom keyboard shortcut hints
- [ ] **v0.4:** Virtualized rendering toggle for very long ChatGPT/Claude threads (lag fix)
- [ ] **v1.0 (Optional Pro Pack):** Encrypted cross-device backup & team prompt-handoff templates (one-time license via Polar.sh — core stays MIT forever)

## License

MIT — see [LICENSE](LICENSE).
