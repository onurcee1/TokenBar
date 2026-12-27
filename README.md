# TokenBar

**100% local, zero-server power bar for ChatGPT, Claude & Gemini.**

Stop installing four bloated, closed-source extensions that ask for `"Read and change all your data on all websites"`. **TokenBar** is a tiny, zero-build, Manifest V3 Chrome & Edge extension combining everything AI power users need — with adaptive **System / Light / Dark** themes and zero telemetry.

<p align="center">
  <img src="docs/preview-dark.png" alt="TokenBar Dark Mode Preview" width="49%" />
  <img src="docs/preview-light.png" alt="TokenBar Light Mode Preview" width="49%" />
</p>

> **Türkçe özet:** ChatGPT, Claude ve Gemini için **%100 yerel, sunucusuz, sıfır derleme (zero-build)** açık kaynak Chrome/Edge eklentisi. Canlı oturum/haftalık limit takibi, tek tıkla temiz Markdown çıktısı, bütçe kontrollü model geçişi (*handoff*), sohbet içi/platformlar arası hızlı arama (`Alt+K`), **Sistem / Açık / Koyu** tema ve **TR / EN** arayüz içerir.

---

## Install (No Store Fee, 20 Seconds)

Download the latest zip from [GitHub Releases](https://github.com/onurcee1/TokenBar/releases/latest) (or clone this repo):

1. Unzip the download (`TokenBar-v0.3.0.zip`).
2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
3. Enable **Developer mode** (top-right).
4. Click **Load unpacked** and select the extracted folder.
5. Open ChatGPT, Claude, or Gemini — press **`Alt+K`** (or click the floating pill).

No `npm install`, no bundler, no API key required.

---

## What's Inside

| Feature | Details |
|---|---|
| **Real-Time Limits** | Same-origin live session checks on **Claude** (`/api/organizations/{id}/usage`), **ChatGPT** (`/backend-api/wham/usage`), and **Gemini** (`CheckGeminiQuota` RPC) with ticking countdowns, toolbar badge & honest `EST` fallback |
| **Quick Bar (`Alt+K`)** | Clean Spotlight-style palette with 3-up action tiles, inline handoff bar (`Short / Balanced / Full`), full `↑↓ Enter Esc` keyboard navigation |
| **Clean `.md` Export** | Exports Obsidian/Notion-ready Markdown with YAML frontmatter, headings, lists, links, GFM tables, and fenced code blocks with language tags |
| **Cross-Model Handoff** | Packs recent turns verbatim + outlines earlier turns to stay within token budget; opens Claude / ChatGPT / Gemini with a *"Paste into Chat"* banner (never auto-submits) |
| **Offline Cross-Chat Search** | Indexes viewed chats locally in `chrome.storage.local` (filter by platform, JSON backup/import/wipe) |
| **System / Light / Dark Theme** | Automatically follows your OS theme (`System`), or pick `Light` / `Dark` with one click in popup or `Alt+K` |
| **Bilingual UI (EN / TR)** | One-click toggle between English and Turkish |

---

## Privacy First (Auditable)

- **Zero backend / zero telemetry / zero third-party API calls.**
- **Zero build step:** plain readable ES scripts you can audit line-by-line.
- **Minimal MV3 permissions:** `storage`, `alarms`, `clipboardWrite` (no `<all_urls>`, no `tabs` permission, no `cookies` permission).
- **Scoped strictly to 4 hosts:** `chatgpt.com`, `chat.openai.com`, `claude.ai`, `gemini.google.com`.
- Read [PRIVACY.md](PRIVACY.md) for full details.

---

## Honest Notes (v0.3)

- Live quota endpoints are internal web endpoints used by each platform's own frontend. If a site changes its response format or returns an auth error on a free tier, TokenBar cleanly falls back to local estimation (`EST`) and shows a compact diagnostic tag in `Alt+K`.
- DOM updates happen on AI sites. Adapters in [src/content/adapters.js](src/content/adapters.js) use ordered multi-selector fallbacks; PRs updating selectors are always welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Development & Tests

```bash
node --test tests/core.test.js
```

Regenerate PNG icons (pure Python stdlib, zero dependencies):

```bash
python scripts/generate-icons.py
```

## License

MIT — see [LICENSE](LICENSE).
