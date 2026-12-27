# Free Store Publishing Guide ($0 Total)

Both **Microsoft Edge Add-ons** and **Mozilla Firefox Add-ons (AMO)** have **$0 developer registration fees** in 2026.

Run the packager anytime:
```bash
python scripts/package-stores.py
```
It generates two verified store-ready packages (with `manifest.json` at the ZIP root):
- `dist/TokenBar-v0.4.0-chrome-edge.zip`
- `dist/TokenBar-v0.4.0-firefox.zip`

---

## 1. Microsoft Edge Add-ons ($0)
1. Go to Microsoft Partner Center → Edge Add-ons Developer Dashboard and sign in with a free Microsoft account.
2. Click **Create new extension** → upload **`TokenBar-v0.4.0-chrome-edge.zip`**.
3. Copy description from `README.md`, privacy policy URL (`https://github.com/onurcee1/TokenBar/blob/main/PRIVACY.md`), and icons/screenshots from `icons/icon128.png` and `docs/preview-*.png`.
4. Submit for review (no registration fee).

## 2. Mozilla Firefox Add-ons / AMO ($0)
1. Sign in at `addons.mozilla.org/developers` with a free Mozilla account.
2. Click **Submit a New Add-on** → choose **On this site** (or **On your own** if you only want signed self-distribution).
3. Upload **`TokenBar-v0.4.0-firefox.zip`**.
   - Already includes `browser_specific_settings.gecko.id`, `strict_min_version: "140.0"`, `background.scripts`, and **`data_collection_permissions: { "required": ["none"] }`** required by AMO for zero-data extensions.
4. Set license to **MIT**, add `docs/preview-dark.png` & `docs/preview-light.png`, link `PRIVACY.md`, and submit.

## 3. Chrome Web Store (Optional Later — $5 One-Time)
Upload the exact same **`TokenBar-v0.4.0-chrome-edge.zip`** once you want a Chrome Web Store listing too.
