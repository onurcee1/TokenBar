# TokenBar

**100% local, zero-server power bar for ChatGPT, Claude, Gemini, DeepSeek, Perplexity & Grok.**

Stop installing five bloated, closed-source extensions that ask for `"Read and change all your data on all websites"`. **TokenBar** is a tiny, zero-build, Manifest V3 extension for **Chrome, Edge, Brave & Firefox** — with adaptive **System / Light / Dark** themes and zero telemetry.

<p align="center">
  <img src="docs/preview-dark.png" alt="TokenBar Dark Mode Preview" width="49%" />
  <img src="docs/preview-light.png" alt="TokenBar Light Mode Preview" width="49%" />
</p>

> **Türkçe özet:** **ChatGPT, Claude, Gemini, DeepSeek, Perplexity ve Grok** için **%100 yerel, sunucusuz, sıfır derleme (zero-build)** açık kaynak Chrome/Edge/Firefox eklentisi. Canlı limit takibi, **sağ kenar içindekiler (jump bar)**, **`/ozet` `/kod` `/cevir` prompt kısayolları**, **tek tıkla tüm kodları `.zip` indirme**, temiz Markdown, bütçe kontrollü model geçişi (*handoff*), offline çapraz arama (`Alt+K`), **Sistem / Açık / Koyu** tema ve **TR / EN** arayüz içerir.

---

## Install (Free — Chrome, Edge, Brave & Firefox)

Download from [GitHub Releases](https://github.com/onurcee1/TokenBar/releases/latest):
- **`TokenBar-v0.5.0-chrome-edge.zip`** → Chrome, Edge, Brave (`chrome://extensions` or `edge://extensions` → **Developer mode** → **Load unpacked**)
- **`TokenBar-v0.5.0-firefox.zip`** → Firefox (`about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → select zip or `manifest.json`)

Want to publish on **Microsoft Edge Add-ons (\$0)** or **Firefox AMO (\$0)**? See [docs/STORE_SUBMISSION.md](docs/STORE_SUBMISSION.md).

---

## What's Inside (v0.5.0)

| Feature | Details |
|---|---|
| **6 Supported Platforms** | **ChatGPT**, **Claude**, **Gemini**, **DeepSeek**, **Perplexity** & **Grok** — handoff seamlessly between any pair |
| **Real-Time Limits** | Same-origin live session checks on Claude, ChatGPT & Gemini with ticking countdowns; clean local rolling `EST` tracker on DeepSeek, Perplexity & Grok |
| **Chat Outline / Jump Bar** | Minimal right-edge strip of tick bars; hover or click to see every numbered prompt and jump straight back with highlight |
| **`/shortcut` Prompt Snippets** | Shared personal library (`Prompts` tab) across all 3 platforms — type `/ozet`, `/kod`, `/cevir`, `/tldr` (or your own) in any composer |
| **Code Blocks → `.zip`** | Zero-dependency PKZIP builder extracts every fenced code block with smart filename inference, Zip Slip protection & a `README.md` index |
| **Quick Bar (`Alt+K`)** | 4-up action tiles, inline **Continue in** handoff row (`Short / Balanced / Full`), full `↑↓ Enter Esc` keyboard navigation & `/snippet` search |
| **Clean `.md` Export** | Obsidian/Notion-ready Markdown with YAML frontmatter, headings, lists, links, GFM tables, and fenced code blocks |
| **Offline Cross-Chat Search** | Indexes viewed chats locally in `chrome.storage.local` (filter by platform, JSON backup/import/wipe) |
| **System / Light / Dark + EN / TR** | Follows OS theme automatically or toggle in one click |

---

## Privacy First (Auditable)

- **Zero backend / zero telemetry / zero third-party API calls.**
- **Zero build step & zero npm runtime dependencies:** every script (including our PKZIP builder) is plain readable JS.
- **Minimal MV3 permissions:** `storage`, `alarms`, `clipboardWrite` (no `<all_urls>`, no `tabs`, no `cookies`).
- **Firefox AMO `data_collection_permissions`:** explicitly declares `required: ["none"]`.
- **Scoped strictly to 6 platforms (8 origins):** `chatgpt.com`, `chat.openai.com`, `claude.ai`, `gemini.google.com`, `chat.deepseek.com`, `www.perplexity.ai`, `perplexity.ai`, `grok.com`.
- Read [PRIVACY.md](PRIVACY.md) for full details.

---

## Development & Store Packaging

```bash
node --test tests/core.test.js
python scripts/package-stores.py
python scripts/generate-icons.py
```

## License

MIT — see [LICENSE](LICENSE).
