"""Package TokenBar into store-ready ZIPs for Chrome/Edge ($0 Edge) and Firefox AMO ($0).

Outputs (inside dist/):
  - TokenBar-v{version}-chrome-edge.zip   (Chrome Web Store & Microsoft Edge Add-ons)
  - TokenBar-v{version}-firefox.zip       (Mozilla Firefox Add-ons / AMO, MV3 compliant)
"""

from __future__ import annotations

import json
import os
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST_DIR = os.path.join(ROOT, "dist")

INCLUDE_ROOT_FILES = {"manifest.json", "LICENSE", "README.md", "PRIVACY.md"}
INCLUDE_DIRS = {"icons", "src"}
IGNORE_NAMES = {".DS_Store", "Thumbs.db", ".env"}
IGNORE_EXTS = {".pyc", ".zip", ".log"}


def read_manifest() -> dict:
    with open(os.path.join(ROOT, "manifest.json"), "r", encoding="utf-8") as f:
        return json.load(f)


def build_firefox_manifest(base: dict) -> dict:
    ff = json.loads(json.dumps(base))
    # Firefox MV3 event page scripts array ensures full compatibility across AMO validators
    ff["background"] = {
        "scripts": [
            "src/shared/defaults.js",
            "src/shared/core.js",
            "src/background/service-worker.js",
        ]
    }
    ff["browser_specific_settings"] = {
        "gecko": {
            "id": "tokenbar@onurcee1.github.io",
            "strict_min_version": "140.0",
            "data_collection_permissions": {
                "required": ["none"]
            },
        }
    }
    # Firefox AMO does not use "clipboardWrite" differently, keeps exact minimal permissions
    return ff


def write_package(out_path: str, manifest_override: dict | None = None, wrap_folder: bool = False) -> int:
    count = 0
    with zipfile.ZipFile(out_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for dp, dn, fn in os.walk(ROOT):
            dn[:] = sorted(d for d in dn if d not in {"__pycache__", "node_modules", ".git", "dist", "docs", "tests", "scripts", ".github"})
            rel_dir = os.path.relpath(dp, ROOT).replace("\\", "/")
            for name in sorted(fn):
                if name in IGNORE_NAMES or os.path.splitext(name)[1].lower() in IGNORE_EXTS:
                    continue
                if rel_dir == ".":
                    if name not in INCLUDE_ROOT_FILES:
                        continue
                else:
                    if rel_dir.split("/")[0] not in INCLUDE_DIRS:
                        continue

                abs_path = os.path.join(dp, name)
                rel_path = os.path.relpath(abs_path, ROOT).replace("\\", "/")
                arcname = f"TokenBar/{rel_path}" if wrap_folder else rel_path

                if rel_path == "manifest.json" and manifest_override is not None:
                    zf.writestr(arcname, json.dumps(manifest_override, indent=2) + "\n")
                else:
                    zf.write(abs_path, arcname)
                count += 1

    # Self-verify ZIP integrity immediately
    with zipfile.ZipFile(out_path, "r") as check:
        bad = check.testzip()
        if bad is not None:
            raise RuntimeError(f"Corrupt entry in {out_path}: {bad}")
        names = set(check.namelist())
        assert "manifest.json" in names, f"manifest.json must be at ZIP root for store upload: {out_path}"

    return count


def main() -> None:
    os.makedirs(DIST_DIR, exist_ok=True)
    manifest = read_manifest()
    version = manifest["version"]

    chrome_zip = os.path.join(DIST_DIR, f"TokenBar-v{version}-chrome-edge.zip")
    firefox_zip = os.path.join(DIST_DIR, f"TokenBar-v{version}-firefox.zip")

    c_count = write_package(chrome_zip, manifest_override=None, wrap_folder=False)
    f_count = write_package(firefox_zip, manifest_override=build_firefox_manifest(manifest), wrap_folder=False)

    print(f"Chrome/Edge: {chrome_zip} ({c_count} files, {os.path.getsize(chrome_zip)} bytes)")
    print(f"Firefox AMO: {firefox_zip} ({f_count} files, {os.path.getsize(firefox_zip)} bytes)")


if __name__ == "__main__":
    main()
