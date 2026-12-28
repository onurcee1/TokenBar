"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const Defaults = require("../src/shared/defaults.js");
const Core = require("../src/shared/core.js");
const I18n = require("../src/shared/i18n.js");
const Zip = require("../src/shared/zip.js");

describe("TokenBar token & quota helpers", () => {
  it("estimates zero tokens for empty text and higher density for code/non-ASCII", () => {
    assert.equal(Core.estimateTokens(""), 0);
    assert.equal(Core.estimateTokens("   "), 0);

    const prose = "a ".repeat(100); // 200 chars -> ~50 tokens
    const code = "```js\n" + "const x={a:1,b:2};\n".repeat(10) + "```";
    const turkish = "Görüntü kablolarının tuhaf hikâyesi ve çözünürlük ölçümleri hakkında özet.";

    assert.ok(Core.estimateTokens(prose) >= 40 && Core.estimateTokens(prose) <= 65);
    assert.ok(Core.estimateTokens(code) > Core.estimateTokens("a".repeat(code.length)) * 1.15);
    assert.ok(Core.estimateTokens(turkish) > 18);
  });

  it("formats compact numbers and countdowns cleanly", () => {
    assert.equal(Core.formatCompactNumber(842), "842");
    assert.equal(Core.formatCompactNumber(1500), "1.5k");
    assert.equal(Core.formatCompactNumber(12400), "12k");
    assert.equal(Core.formatCompactNumber(1500000), "1.5M");
    assert.equal(Core.formatCountdown(0), "0m");
    assert.equal(Core.formatCountdown(15 * 60000), "15m");
    assert.equal(Core.formatCountdown(2 * 3600000 + 5 * 60000), "2h 5m");
  });

  it("computes rolling window quota and reset time accurately", () => {
    const now = 1_700_000_000_000;
    const events = [
      { platform: "claude", ts: now - 6 * 3600000, tokens: 500 }, // expired (>5h)
      { platform: "claude", ts: now - 4 * 3600000, tokens: 300 }, // oldest active
      { platform: "claude", ts: now - 1 * 3600000, tokens: 200 },
      { platform: "chatgpt", ts: now - 10 * 60000, tokens: 900 }  // different platform
    ];
    const res = Core.computeWindowUsage(events, "claude", now, 5, 2, 75, 90);
    assert.equal(res.usedMessages, 2);
    assert.equal(res.usedTokens, 500);
    assert.equal(res.pct, 100);
    assert.equal(res.level, "critical");
    assert.equal(res.resetInMs, 1 * 3600000);
  });

  it("computes context warning thresholds", () => {
    assert.equal(Core.computeContextStatus(50000, 100000, 75, 90).level, "ok");
    assert.equal(Core.computeContextStatus(76000, 100000, 75, 90).level, "warn");
    assert.equal(Core.computeContextStatus(92000, 100000, 75, 90).level, "critical");
  });
});

describe("TokenBar URL safety & Markdown export", () => {
  it("allows only known https AI platform URLs", () => {
    assert.equal(Core.safeUrl("https://claude.ai/chat/abc-123"), "https://claude.ai/chat/abc-123");
    assert.equal(Core.safeUrl("https://chatgpt.com/c/xyz"), "https://chatgpt.com/c/xyz");
    assert.equal(Core.safeUrl("https://gemini.google.com/app/123"), "https://gemini.google.com/app/123");
    assert.equal(Core.safeUrl("javascript:alert(1)"), null);
    assert.equal(Core.safeUrl("http://claude.ai/chat/1"), null);
    assert.equal(Core.safeUrl("https://evil.example/claude.ai"), null);
  });

  it("slugifies Turkish and punctuated titles to clean ASCII filenames", () => {
    assert.equal(Core.slugify("İstanbul'da Şiir Ölçümü & Özet!"), "istanbul-da-siir-olcumu-ozet");
    assert.equal(Core.slugify("   "), "ai-chat");
  });

  it("extracts stable conversation IDs across platforms", () => {
    assert.equal(Core.extractConversationId("https://chatgpt.com/c/67b123_abc", "chatgpt"), "chatgpt:67b123_abc");
    assert.equal(Core.extractConversationId("https://claude.ai/chat/9988-ff", "claude"), "claude:9988-ff");
    assert.equal(Core.extractConversationId("https://gemini.google.com/app/a1b2c3", "gemini"), "gemini:a1b2c3");
  });

  it("builds valid Markdown with YAML frontmatter", () => {
    const md = Core.buildMarkdownFromTurns(
      [
        { role: "user", content: "Write a hello function" },
        { role: "assistant", content: "```js\nconsole.log('hi');\n```" }
      ],
      { title: "Hello Test", platform: "claude", url: "https://claude.ai/chat/1" }
    );
    assert.match(md, /^---\ntitle: "Hello Test"/);
    assert.match(md, /source: claude/);
    assert.match(md, /## 1\. User/);
    assert.match(md, /## 2\. Assistant \(claude\)/);
    assert.match(md, /```js\nconsole\.log\('hi'\);\n```/);
  });

  it("converts a minimal fake DOM tree (code, table, list, links) to clean Markdown", () => {
    const mkText = (v) => ({ nodeType: 3, nodeValue: v });
    const mkEl = (tag, attrs = {}, children = []) => ({
      nodeType: 1,
      tagName: tag.toUpperCase(),
      childNodes: children,
      children,
      getAttribute: (k) => attrs[k] ?? null,
      textContent: children.map((c) => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join(""),
      querySelector: (sel) => {
        if (sel === "code") return children.find((c) => c.tagName === "CODE") || null;
        return null;
      },
      querySelectorAll: (sel) => {
        if (sel === "tr") return children.filter((c) => c.tagName === "TR");
        if (sel === "th, td") return children.filter((c) => c.tagName === "TH" || c.tagName === "TD");
        return [];
      }
    });

    const tree = mkEl("div", {}, [
      mkEl("h2", {}, [mkText("Plan")]),
      mkEl("p", {}, [mkText("Read "), mkEl("a", { href: "https://example.com" }, [mkText("docs")]), mkText(".")]),
      mkEl("pre", {}, [mkEl("code", { class: "language-python" }, [mkText("print(1)\nprint(2)")])]),
      mkEl("button", {}, [mkText("Copy code")]), // must be ignored
      mkEl("table", {}, [
        mkEl("tr", {}, [mkEl("th", {}, [mkText("Col A")]), mkEl("th", {}, [mkText("Col B")])]),
        mkEl("tr", {}, [mkEl("td", {}, [mkText("1")]), mkEl("td", {}, [mkText("2")])])
      ])
    ]);

    const md = Core.elementToMarkdown(tree);
    assert.ok(md.includes("## Plan"));
    assert.ok(md.includes("[docs](https://example.com)"));
    assert.ok(md.includes("```python\nprint(1)\nprint(2)\n```"));
    assert.ok(!md.includes("Copy code"));
    assert.ok(md.includes("| Col A | Col B |"));
    assert.ok(md.includes("| --- | --- |"));
    assert.ok(md.includes("| 1 | 2 |"));
  });
});

describe("TokenBar handoff packet & local search", () => {
  it("keeps recent turns verbatim and summarizes earlier turns under tight budget", () => {
    const turns = [];
    for (let i = 1; i <= 12; i++) {
      turns.push({ role: "user", content: `Question ${i}: design step ${i} for our Chrome extension architecture.` });
      turns.push({ role: "assistant", content: `Answer ${i}: ` + "detailed engineering guidance ".repeat(25) });
    }
    const packet = Core.buildHandoffPacket(
      turns,
      { title: "TokenBar Design", platform: "claude", sourceLabel: "Claude", targetLabel: "ChatGPT" },
      1200
    );
    assert.ok(packet.text.includes("from Claude → ChatGPT"));
    assert.ok(packet.text.includes("Question 12"));
    assert.ok(packet.summarizedEarlierCount > 0);
    assert.ok(packet.estimatedTokens <= 1400);
  });

  it("searches messages inside a thread and across platform archive", () => {
    const turns = [
      { role: "user", content: "How do I configure Manifest V3 alarms?" },
      { role: "assistant", content: "Use chrome.alarms.create in your service worker." }
    ];
    const msgHits = Core.searchMessages(turns, "alarms");
    assert.equal(msgHits.length, 2);
    assert.equal(msgHits[0].snippet.toLowerCase().includes("alarms"), true);

    let archive = [];
    archive = Core.mergeArchive(archive, {
      platform: "claude",
      url: "https://claude.ai/chat/a1",
      title: "MV3 Extension",
      turns,
      updatedAt: 100
    });
    archive = Core.mergeArchive(archive, {
      platform: "gemini",
      url: "https://gemini.google.com/app/g1",
      title: "Video Script",
      turns: [{ role: "user", content: "Write a short script about USB cables." }],
      updatedAt: 200
    });
    // Unsafe URL should be rejected silently
    archive = Core.mergeArchive(archive, {
      platform: "claude",
      url: "https://evil.test/x",
      title: "Bad",
      turns: [{ role: "user", content: "bad" }]
    });
    assert.equal(archive.length, 2);

    const allHits = Core.searchArchive(archive, "usb", "all");
    assert.equal(allHits.length, 1);
    assert.equal(allHits[0].platform, "gemini");

    const filtered = Core.searchArchive(archive, "alarms", "gemini");
    assert.equal(filtered.length, 0);
  });

  it("validates manifest permissions, referenced files, and i18n keys", () => {
    const rootDir = path.resolve(__dirname, "..");
    const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, "manifest.json"), "utf8"));
    assert.equal(manifest.manifest_version, 3);
    assert.ok(!manifest.host_permissions.includes("<all_urls>"));
    assert.ok(!manifest.permissions.includes("tabs"));

    for (const iconPath of Object.values(manifest.icons)) {
      assert.ok(fs.existsSync(path.join(rootDir, iconPath)), `Missing icon: ${iconPath}`);
    }
    for (const cs of manifest.content_scripts) {
      for (const jsPath of cs.js) {
        assert.ok(fs.existsSync(path.join(rootDir, jsPath)), `Missing content script: ${jsPath}`);
      }
    }
    assert.ok(fs.existsSync(path.join(rootDir, manifest.background.service_worker)));
    assert.ok(fs.existsSync(path.join(rootDir, manifest.action.default_popup)));

    // Verify EN & TR dictionaries have exact key parity
    const enKeys = Object.keys(I18n.MESSAGES.en).sort();
    const trKeys = Object.keys(I18n.MESSAGES.tr).sort();
    assert.deepEqual(trKeys, enKeys);

    // Ensure defaults merge safely with malformed input
    const merged = Core.mergeSettings(Defaults.DEFAULT_SETTINGS, { warnAtPct: -5, theme: "neon", platforms: { claude: { contextLimit: 0 } } });
    assert.equal(merged.warnAtPct, 10);
    assert.equal(merged.theme, "system");
    assert.equal(merged.platforms.claude.contextLimit, Defaults.DEFAULT_SETTINGS.platforms.claude.contextLimit);
    assert.equal(Core.mergeSettings(Defaults.DEFAULT_SETTINGS, { theme: "light" }).theme, "light");
    assert.equal(Core.mergeSettings(Defaults.DEFAULT_SETTINGS, { theme: "dark" }).theme, "dark");
  });
});

describe("TokenBar live quota parsers", () => {
  it("parses Claude live usage payload (5h, 7d, 7d_sonnet)", () => {
    const now = Date.parse("2026-12-27T14:00:00Z");
    const snap = Core.parseClaudeUsagePayload(
      {
        five_hour: { utilization: 42.4, resets_at: "2026-12-27T17:15:00Z" },
        seven_day: { utilization: 78, resets_at: "2026-12-30T10:00:00Z" },
        seven_day_sonnet: { utilization: 95, resets_at: "2026-12-30T10:00:00Z" }
      },
      now,
      75,
      90
    );
    assert.equal(snap.platform, "claude");
    assert.equal(snap.source, "live");
    assert.equal(snap.windows.length, 3);
    assert.equal(snap.windows[0].label, "5h");
    assert.equal(snap.windows[0].pct, 42);
    assert.equal(snap.windows[0].level, "ok");
    assert.equal(snap.windows[1].level, "warn");
    assert.equal(snap.windows[2].level, "critical");
    assert.equal(Core.pickPrimaryLiveWindow(snap).id, "5h");
    assert.equal(Core.pickWorstLiveWindow(snap).id, "7d_sonnet");
    assert.equal(Core.isLiveQuotaFresh(snap, now + 60000), true);
    assert.equal(Core.isLiveQuotaFresh(snap, now + 20 * 60000), false);
    assert.equal(Core.parseClaudeUsagePayload({}, now), null);
  });

  it("parses ChatGPT wham/usage payload with Unix seconds and reset_after_seconds", () => {
    const now = 1_766_844_000_000;
    const snap = Core.parseChatGPTUsagePayload(
      {
        plan: "plus",
        rate_limit: {
          primary_window: {
            used_percent: 61.6,
            reset_at: 1_766_854_800,
            limit_window_seconds: 18000
          },
          secondary_window: {
            used_percent: 120, // should clamp to 100
            reset_after_seconds: 3600,
            limit_window_seconds: 604800
          }
        }
      },
      now,
      75,
      90
    );
    assert.equal(snap.platform, "chatgpt");
    assert.equal(snap.plan, "plus");
    assert.equal(snap.windows.length, 2);
    assert.equal(snap.windows[0].label, "5h");
    assert.equal(snap.windows[0].pct, 62);
    assert.equal(snap.windows[0].resetsAtMs, 1_766_854_800 * 1000);
    assert.equal(snap.windows[1].label, "7d");
    assert.equal(snap.windows[1].pct, 100);
    assert.equal(snap.windows[1].resetsAtMs, now + 3600 * 1000);
  });

  it("extracts Gemini WIZ tokens and parses batchexecute qpEbW quota response", () => {
    const html = '<script>window.WIZ_global_data = {"SNlM0e":"abc_token:123","cfb2h":"boq_gemini_2026","FdrFJe":"9876543"};</script>';
    const wiz = Core.extractGeminiWizTokens(html);
    assert.equal(wiz.at, "abc_token:123");
    assert.equal(wiz.bl, "boq_gemini_2026");
    assert.equal(wiz.fsid, "9876543");

    const now = Date.parse("2026-12-27T14:00:00Z");
    const epoch5h = Math.floor((now + 4 * 3600000) / 1000);
    const epoch7d = Math.floor((now + 5 * 86400000) / 1000);
    const inner = JSON.stringify([
      [
        [["pro", "five_hour", null], "percent", 34, [epoch5h, 0], 66, 100],
        [["pro", "weekly", null], "percent", 82, [epoch7d, 0], 18, 100]
      ]
    ]);
    const raw = `)]}'\n\n250\n${JSON.stringify([["wrb.fr", "qpEbW", inner, null, null, null, "generic"]])}\n`;
    const snap = Core.parseGeminiQuotaResponse(raw, now, 75, 90);
    assert.equal(snap.platform, "gemini");
    assert.equal(snap.source, "live");
    assert.equal(snap.windows.length, 2);
    assert.equal(snap.windows[0].id, "primary");
    assert.equal(snap.windows[0].pct, 34);
    assert.equal(snap.windows[0].level, "ok");
    assert.equal(snap.windows[1].pct, 82);
    assert.equal(snap.windows[1].level, "warn");
  });

  it("formats live ticking countdowns and relative update ages", () => {
    assert.equal(Core.formatCountdownLive(0), "0s");
    assert.equal(Core.formatCountdownLive(45000), "45s");
    assert.equal(Core.formatCountdownLive(3 * 60000 + 7000), "3m 07s");
    assert.equal(Core.formatCountdownLive(2 * 3600000 + 5 * 60000 + 9000), "2h 05m 09s");
    assert.equal(Core.formatCountdownLive(26 * 3600000), "1d 2h");
    assert.equal(Core.formatRelativeAge(12000), "12s");
    assert.equal(Core.formatRelativeAge(180000), "3m");
  });
});

describe("TokenBar v0.4 outline, snippets & code ZIP", () => {
  it("extracts code blocks with smart filenames, deduplication & safe paths", () => {
    const turns = [
      {
        role: "assistant",
        content: [
          "Here is the backend file:\n```js\n// src/server.js\nconsole.log('ok');\n```",
          "And `styles.css`:\n```css\nbody { color: #111; }\n```",
          "Duplicate name test:\n```js\n// src/server.js\nconsole.log('v2');\n```",
          "Path traversal attempt:\n```py\n# ../../etc/passwd.py\nprint('safe')\n```",
          "Fallback language:\n```python\nprint('hi')\n```"
        ].join("\n\n")
      }
    ];
    const blocks = Core.extractCodeBlocksFromTurns(turns);
    assert.equal(blocks.length, 5);
    assert.equal(blocks[0].name, "src/server.js");
    assert.equal(blocks[1].name, "styles.css");
    assert.equal(blocks[2].name, "src/server-2.js");
    assert.equal(blocks[3].name, "etc/passwd.py"); // ".." stripped!
    assert.ok(!blocks[3].name.includes(".."));
    assert.equal(blocks[4].name, "snippet-05.py");

    const readme = Core.buildCodeZipManifest(blocks, { title: "Demo", platform: "claude" });
    assert.ok(readme.includes("Files: 5"));
    assert.ok(readme.includes("`src/server.js`"));
  });

  it("builds a structurally valid PKZIP archive with CRC-32 and UTF-8 flag", () => {
    const zipBytes = Zip.buildZip([
      { name: "README.md", content: "# Merhaba dünya\n" },
      { name: "../bad/app.js", content: "console.log(1);\n" },
      { name: "app.js", content: "console.log(2);\n" }
    ]);
    assert.ok(zipBytes instanceof Uint8Array);
    // Local header PK\x03\x04
    assert.equal(zipBytes[0], 0x50);
    assert.equal(zipBytes[1], 0x4b);
    assert.equal(zipBytes[2], 0x03);
    assert.equal(zipBytes[3], 0x04);
    // End of central directory signature at tail (PK\x05\x06)
    const eocdOffset = zipBytes.length - 22;
    assert.equal(zipBytes[eocdOffset], 0x50);
    assert.equal(zipBytes[eocdOffset + 1], 0x4b);
    assert.equal(zipBytes[eocdOffset + 2], 0x05);
    assert.equal(zipBytes[eocdOffset + 3], 0x06);
    assert.equal(Zip.sanitizeZipPath("../../etc/shadow"), "etc/shadow");
    assert.equal(Zip.sanitizeZipPath("C:\\Windows\\foo.txt"), "Windows/foo.txt");
  });

  it("builds numbered outline items from user prompts only", () => {
    const items = Core.buildOutlineItems([
      { role: "user", content: "First question about Manifest V3" },
      { role: "assistant", content: "Here is a very long answer..." },
      { role: "user", content: "A ".repeat(50) + "long question" }
    ]);
    assert.equal(items.length, 2);
    assert.equal(items[0].num, 1);
    assert.equal(items[0].index, 0);
    assert.equal(items[1].num, 2);
    assert.equal(items[1].index, 2);
    assert.ok(items[1].label.endsWith("…"));
  });

  it("matches /shortcut triggers without false-positiving URLs or file paths", () => {
    const snippets = Defaults.DEFAULT_SNIPPETS;
    const hit = Core.findActiveSnippetQuery("Check this /oz", snippets);
    assert.ok(hit);
    assert.equal(hit.query, "oz");
    assert.equal(hit.matches.length, 1);
    assert.equal(hit.matches[0].trigger, "ozet");

    const openAll = Core.findActiveSnippetQuery("/", snippets);
    assert.ok(openAll);
    assert.equal(openAll.matches.length, 4);

    assert.equal(Core.findActiveSnippetQuery("https://example.com/ozet", snippets), null);
    assert.equal(Core.findActiveSnippetQuery("edit src/app", snippets), null);
    assert.equal(Core.normalizeSnippetTrigger(" /Özet! Fix_1 "), "ozetfix_1");
  });
});

describe("TokenBar v0.5 six-platform support", () => {
  it("detects hosts, validates URLs & extracts IDs for DeepSeek, Perplexity & Grok", () => {
    assert.deepEqual(Defaults.PLATFORM_ORDER, ["chatgpt", "claude", "gemini", "deepseek", "perplexity", "grok"]);
    assert.equal(Core.detectPlatformFromHost("chat.deepseek.com"), "deepseek");
    assert.equal(Core.detectPlatformFromHost("www.perplexity.ai"), "perplexity");
    assert.equal(Core.detectPlatformFromHost("perplexity.ai"), "perplexity");
    assert.equal(Core.detectPlatformFromHost("grok.com"), "grok");

    assert.equal(Core.safeUrl("https://chat.deepseek.com/a/chat/s/ds-123"), "https://chat.deepseek.com/a/chat/s/ds-123");
    assert.equal(Core.safeUrl("https://www.perplexity.ai/search/how-usb-works-abc"), "https://www.perplexity.ai/search/how-usb-works-abc");
    assert.equal(Core.safeUrl("https://grok.com/chat/gk-99"), "https://grok.com/chat/gk-99");
    assert.equal(Core.safeUrl("https://evil.com/grok.com"), null);

    assert.equal(Core.extractConversationId("https://chat.deepseek.com/a/chat/s/ds-123", "deepseek"), "deepseek:ds-123");
    assert.equal(Core.extractConversationId("https://www.perplexity.ai/search/usb-101.xyz", "perplexity"), "perplexity:usb-101.xyz");
    assert.equal(Core.extractConversationId("https://grok.com/c/gk-42", "grok"), "grok:gk-42");

    const arch = Core.mergeArchive([], {
      platform: "deepseek",
      url: "https://chat.deepseek.com/a/chat/s/ds-123",
      title: "DS Test",
      turns: [{ role: "user", content: "DeepSeek reasoning test" }]
    });
    assert.equal(arch.length, 1);
    assert.equal(Core.searchArchive(arch, "reasoning", "deepseek").length, 1);
    assert.equal(Core.searchArchive(arch, "reasoning", "grok").length, 0);
  });

  it("defines EN and TR handoff labels for all 6 platforms", () => {
    for (const pid of Defaults.PLATFORM_ORDER) {
      const key = `actionHandoff${pid.charAt(0).toUpperCase() + pid.slice(1)}`;
      assert.ok(I18n.MESSAGES.en[key], `Missing EN key: ${key}`);
      assert.ok(I18n.MESSAGES.tr[key], `Missing TR key: ${key}`);
      assert.ok(Defaults.DEFAULT_SETTINGS.platforms[pid], `Missing defaults for: ${pid}`);
    }
  });
});
