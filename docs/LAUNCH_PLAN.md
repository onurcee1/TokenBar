# TokenBar — Launch & Open-Core Plan

## Why This Exists (Observed User Pain)
Users across Reddit / Chrome Web Store consistently complain about existing AI extensions:
1. **Over-broad permissions:** Extensions requesting `"Read and change all your data on all websites"` raise serious privacy alarm.
2. **Tool fragmentation:** Running separate extensions for usage tracking, Markdown export, cross-model handoff, and chat history search clutters browsers and breaks after updates.
3. **Subscription fatigue:** Simple client-side utilities locking basic export or search behind $5–$10/mo recurring subscriptions.
4. **Silent data loss / breakages:** No clean fallback when a site tweaks CSS classes or when switching from a capped Claude session to ChatGPT/Gemini.

## TokenBar's Wedge
- **Zero-build, auditable MIT code** — clone and Load Unpacked in 20 seconds.
- **Strictly scoped host permissions** (only 4 AI domains, zero `<all_urls>`, zero `tabs` permission).
- **Zero backend** — runs 100% locally in `chrome.storage.local`.
- **One bar, four jobs:** Context/quota warning + Markdown export + budget-aware handoff + cross-platform search.

## Open-Core Monetization (No Monthly Fatigue)
Keep the core extension **free and MIT forever** so it earns GitHub stars, trust, and word-of-mouth.
Once you hit real traction (e.g., 500+ active users / 200+ stars), ship an optional **TokenBar Pro** one-time license (**$9–$15** via **Polar.sh**, which pays out to Turkey via Stripe Connect Express):
- **Encrypted local vault + scheduled backups** (WebCrypto AES-GCM export/sync to user's own cloud folder)
- **Built-in reversible PII & API-key redactor** before pasting prompts
- **Custom handoff templates & Obsidian/Notion vault formatting presets**
- **Pro team preset packs**

## GitHub + Chrome Web Store Launch Checklist
1. **Test live on all 3 sites** (`chatgpt.com`, `claude.ai`, `gemini.google.com`) and tweak any changed selectors in `src/content/adapters.js`.
2. **Record a 20-second demo GIF** for the top of `README.md`:
   - Start on a long Claude thread → pill shows `~28k ctx` → press `Alt+K` → search a message → click **Handoff → ChatGPT** → banner appears → click **Paste into Chat**.
3. **Push to GitHub** with topics: `chrome-extension`, `manifest-v3`, `chatgpt`, `claude`, `gemini`, `privacy-first`, `local-first`, `markdown-export`, `open-source`.
4. **Submit to Chrome Web Store** ($5 one-time dev registration fee; reuse `PRIVACY.md` and `icons/icon128.png`).
5. **Show & tell posts (value-first, zero spam):**
   - `r/ClaudeAI`, `r/ChatGPT`, `r/GeminiAI`, `r/chrome_extensions` — lead with *"I got tired of installing 4 closed-source extensions with `<all_urls>`, so I built a zero-build, local-only one."*
   - Hacker News (`Show HN: TokenBar – Zero-server, MV3 power bar for ChatGPT, Claude & Gemini`)
   - Short 40s video demo on YouTube Shorts / X showing the real Claude → ChatGPT handoff live.
6. **After 1,000+ stars / real adoption:** Apply to open-source maintainer AI credit programs (e.g., **Codex for Open Source** / **Claude for Open Source** ecosystem-impact track).
