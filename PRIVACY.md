# Privacy Policy — TokenBar

**Effective date:** 2026-12-27

TokenBar is built around a simple guarantee: **your conversations never leave your browser.**

## What TokenBar Collects
**Nothing is collected by the developer.** TokenBar has:
- No backend server
- No analytics or telemetry
- No advertising SDKs
- No third-party API calls
- No accounts or sign-ins

## Real-Time Limit Checking (Optional, Enabled by Default)
When you have `claude.ai` or `chatgpt.com` open, TokenBar may query that **same platform's own internal usage endpoint** (`GET /api/organizations/{orgId}/usage` on Claude, `GET /backend-api/wham/usage` on ChatGPT) using your browser tab's existing same-origin session to display live percentages and reset countdowns.
- No cookies or session tokens are ever saved to `chrome.storage` or sent anywhere else.
- No extra `cookies` permission is requested.
- Only the resulting percentage, window label, reset timestamp, and plan name are cached locally.
- You can turn this off anytime under **TokenBar Popup → Settings**.

## What Is Stored Locally on Your Device
All data stays strictly inside Chrome's `chrome.storage.local` on your machine:
1. **Your settings** (language, thresholds, platform soft limits, HUD toggle).
2. **Timestamp + estimated token counts** of messages you send (used solely for your rolling quota bar and toolbar badge).
3. **Local conversation archive** (optional; enabled by default, toggleable in Settings) containing text extracted from threads you view on ChatGPT, Claude, or Gemini so you can search across them offline.
4. **Temporary handoff text** (expires after 5 minutes and is cleared immediately when pasted or dismissed).

## Permissions Explained
- `storage` — Saves your settings, usage counters, and local search index on your device.
- `alarms` — Refreshes the rolling quota badge every 5 minutes.
- `clipboardWrite` — Copies clean Markdown or handoff prompts when you explicitly click a button.
- `host_permissions` — Restricted strictly to `chatgpt.com`, `chat.openai.com`, `claude.ai`, `gemini.google.com`, `chat.deepseek.com`, `www.perplexity.ai`, `perplexity.ai`, and `grok.com`. TokenBar cannot access any other website.

## Data Control
You can export your local archive as JSON, disable automatic local indexing, reset counters, or wipe the entire archive at any time from **TokenBar Popup → Settings**. Uninstalling the extension removes all locally stored data.

## Contact
Open an issue on the project's GitHub repository for any privacy or security questions.
