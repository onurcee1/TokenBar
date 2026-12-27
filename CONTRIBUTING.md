# Contributing to TokenBar

Contributions are very welcome — especially DOM selector fixes, new AI platform adapters, and translations!

## Quick Rules
1. **Zero-build stays zero-build:** Avoid adding bundlers, npm runtime dependencies, or external network requests.
2. **Security first:** Never use `innerHTML` with untrusted conversation content. Use `document.createElement` and `textContent`.
3. **Keep permissions minimal:** Do not add `<all_urls>` or `tabs` permissions.
4. **Parity in i18n:** Every key added to `en` in `src/shared/i18n.js` must also exist in `tr`.

## Adding a New Platform Adapter (e.g., DeepSeek, Perplexity)
1. Add the platform definition to `src/shared/defaults.js`.
2. Add its host to `ALLOWED_HOSTS` and `extractConversationId` in `src/shared/core.js`.
3. Add a `scrape<Platform>()` function and composer/send selectors in `src/content/adapters.js`.
4. Add the `https://` origin to `manifest.json` (`host_permissions`, `content_scripts.matches`, `web_accessible_resources.matches`).
5. Add unit tests in `tests/core.test.js` and run:
   ```bash
   node --test tests/core.test.js
   ```

## Submitting a PR
Keep PRs focused and include which browser/version + site layout you tested on.
