(function (root) {
  "use strict";

  const ALLOWED_HOSTS = new Set([
    "chatgpt.com",
    "chat.openai.com",
    "claude.ai",
    "gemini.google.com",
    "chat.deepseek.com",
    "www.perplexity.ai",
    "perplexity.ai",
    "grok.com"
  ]);

  const VALID_PLATFORMS = new Set(["chatgpt", "claude", "gemini", "deepseek", "perplexity", "grok"]);

  /**
   * Estimate token count locally with zero network calls.
   * Differentiates code/symbols (denser tokens) and non-ASCII text (slightly denser)
   * from standard English prose so warnings are meaningfully accurate across EN/TR/code.
   */
  function estimateTokens(text) {
    if (!text || typeof text !== "string") return 0;
    const trimmed = text.trim();
    if (!trimmed) return 0;

    // Split out fenced code blocks since code typically uses ~3.1 chars/token
    const codeBlockRegex = /```[\s\S]*?```/g;
    let codeChars = 0;
    const prose = trimmed.replace(codeBlockRegex, (m) => {
      codeChars += m.length;
      return " ";
    });

    const nonAsciiCount = (prose.match(/[^\x00-\x7F]/g) || []).length;
    const asciiCount = Math.max(0, prose.length - nonAsciiCount);
    const symbolBoost = (prose.match(/[{}[\]()<>:=;,.!?/\\|&*+-]/g) || []).length * 0.14;

    const proseTokens = asciiCount / 4.0 + nonAsciiCount / 2.6 + symbolBoost;
    const codeTokens = codeChars / 3.1;
    return Math.max(1, Math.round(proseTokens + codeTokens));
  }

  function formatCompactNumber(n) {
    const val = Math.max(0, Math.round(Number(n) || 0));
    if (val >= 1000000) return `${(val / 1000000).toFixed(1).replace(/\.0$/, "")}M`;
    if (val >= 10000) return `${Math.round(val / 1000)}k`;
    if (val >= 1000) return `${(val / 1000).toFixed(1).replace(/\.0$/, "")}k`;
    return String(val);
  }

  function formatCountdown(ms) {
    const clamped = Math.max(0, Math.round(ms || 0));
    if (clamped === 0) return "0m";
    const totalMinutes = Math.ceil(clamped / 60000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours > 0 && minutes > 0) return `${hours}h ${minutes}m`;
    if (hours > 0) return `${hours}h`;
    return `${minutes}m`;
  }

  function formatCountdownLive(ms) {
    const clamped = Math.max(0, Math.floor(ms || 0));
    if (clamped <= 0) return "0s";
    const totalSeconds = Math.floor(clamped / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const pad = (n) => String(n).padStart(2, "0");
    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h ${pad(minutes)}m ${pad(seconds)}s`;
    if (minutes > 0) return `${minutes}m ${pad(seconds)}s`;
    return `${seconds}s`;
  }

  function formatRelativeAge(ageMs) {
    const sec = Math.max(0, Math.floor((ageMs || 0) / 1000));
    if (sec < 60) return `${sec}s`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m`;
    return `${Math.floor(min / 60)}h`;
  }

  function parseTimestampMs(raw) {
    if (raw === null || raw === undefined || raw === "") return null;
    if (typeof raw === "number" && Number.isFinite(raw)) {
      // Distinguish Unix seconds from milliseconds
      return raw < 1e12 ? Math.round(raw * 1000) : Math.round(raw);
    }
    if (typeof raw === "string") {
      const parsed = Date.parse(raw);
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  }

  function windowLabelFromSeconds(seconds, fallback) {
    const s = Number(seconds) || 0;
    if (s >= 6 * 86400 && s <= 8 * 86400) return "7d";
    if (s >= 80000 && s <= 90000) return "24h";
    if (s >= 17000 && s <= 19000) return "5h";
    if (s >= 10000 && s <= 11500) return "3h";
    if (s >= 3600) return `${Math.round(s / 3600)}h`;
    return fallback || "win";
  }

  function quotaLevelFromPct(pct, warnAtPct = 75, criticalAtPct = 90) {
    if (pct >= criticalAtPct) return "critical";
    if (pct >= warnAtPct) return "warn";
    return "ok";
  }

  function parseClaudeUsagePayload(payload, nowMs = Date.now(), warnAtPct = 75, criticalAtPct = 90) {
    if (!payload || typeof payload !== "object") return null;
    const specs = [
      { key: "five_hour", id: "5h", label: "5h" },
      { key: "seven_day", id: "7d", label: "7d" },
      { key: "seven_day_sonnet", id: "7d_sonnet", label: "7d Sonnet" },
      { key: "seven_day_opus", id: "7d_opus", label: "7d Opus" },
      { key: "seven_day_oauth_apps", id: "7d_oauth", label: "7d OAuth" }
    ];
    const windows = [];
    for (const spec of specs) {
      const entry = payload[spec.key];
      if (!entry || typeof entry !== "object") continue;
      if (typeof entry.utilization !== "number" || !Number.isFinite(entry.utilization)) continue;
      const pct = Math.max(0, Math.min(100, Math.round(entry.utilization)));
      const resetsAtMs = parseTimestampMs(entry.resets_at);
      windows.push({
        id: spec.id,
        label: spec.label,
        pct,
        resetsAtMs,
        level: quotaLevelFromPct(pct, warnAtPct, criticalAtPct)
      });
    }
    if (windows.length === 0) return null;
    return {
      platform: "claude",
      source: "live",
      plan: null,
      windows,
      fetchedAt: nowMs
    };
  }

  function parseChatGPTUsagePayload(payload, nowMs = Date.now(), warnAtPct = 75, criticalAtPct = 90) {
    if (!payload || typeof payload !== "object") return null;
    const rl = payload.rate_limit && typeof payload.rate_limit === "object" ? payload.rate_limit : null;
    const windows = [];

    const pushWindow = (win, id, fallbackLabel) => {
      if (!win || typeof win !== "object") return;
      if (typeof win.used_percent !== "number" || !Number.isFinite(win.used_percent)) return;
      const pct = Math.max(0, Math.min(100, Math.round(win.used_percent)));
      let resetsAtMs = parseTimestampMs(win.reset_at);
      if (resetsAtMs === null && typeof win.reset_after_seconds === "number" && Number.isFinite(win.reset_after_seconds)) {
        resetsAtMs = nowMs + Math.max(0, win.reset_after_seconds) * 1000;
      }
      const label = windowLabelFromSeconds(win.limit_window_seconds, fallbackLabel);
      windows.push({
        id,
        label,
        pct,
        resetsAtMs,
        level: quotaLevelFromPct(pct, warnAtPct, criticalAtPct)
      });
    };

    if (rl) {
      pushWindow(rl.primary_window, "primary", "5h");
      pushWindow(rl.secondary_window, "secondary", "7d");
      if (Array.isArray(rl.additional_rate_limits)) {
        rl.additional_rate_limits.forEach((extra, idx) => {
          if (!extra || typeof extra !== "object") return;
          const prefix = String(extra.limit_name || extra.metered_feature || `extra-${idx}`).slice(0, 14);
          if (extra.rate_limit) {
            pushWindow(extra.rate_limit.primary_window, `extra_${idx}_p`, prefix);
          }
        });
      }
    }

    if (windows.length === 0) return null;
    return {
      platform: "chatgpt",
      source: "live",
      plan: typeof payload.plan === "string" ? payload.plan : (typeof payload.plan_type === "string" ? payload.plan_type : null),
      windows,
      fetchedAt: nowMs
    };
  }

  /**
   * Extract anti-XSRF token (SNlM0e) & optional build/session params from Gemini page HTML/scripts.
   */
  function extractGeminiWizTokens(html) {
    const src = String(html || "");
    const grab = (key) => {
      const m = src.match(new RegExp(`"${key}"\\s*:\\s*"([^"]+)"`));
      return m ? m[1] : null;
    };
    return {
      at: grab("SNlM0e"),
      bl: grab("cfb2h"),
      fsid: grab("FdrFJe")
    };
  }

  /**
   * Parse Google's batchexecute response for Gemini CheckGeminiQuota (rpcid: qpEbW).
   * Walks nested JSPB arrays defensively to handle minor schema tweaks across regions/tiers.
   */
  function parseGeminiQuotaResponse(rawText, nowMs = Date.now(), warnAtPct = 75, criticalAtPct = 90) {
    if (!rawText || typeof rawText !== "string") return null;
    const cleaned = rawText.replace(/^\)\]\}'\s*\n?/, "");
    const lines = cleaned.split("\n");
    const innerPayloads = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("[")) continue;
      let outer;
      try {
        outer = JSON.parse(trimmed);
      } catch {
        continue;
      }
      if (!Array.isArray(outer)) continue;
      for (const chunk of outer) {
        if (Array.isArray(chunk) && chunk[0] === "wrb.fr" && typeof chunk[2] === "string") {
          try {
            innerPayloads.push({ rpcId: chunk[1], data: JSON.parse(chunk[2]) });
          } catch {
            // Skip malformed inner payload
          }
        }
      }
    }

    if (innerPayloads.length === 0) return null;

    const windows = [];
    const seen = new Set();

    const formatGeminiLabel = (meta, resetAtMs) => {
      const metaText = Array.isArray(meta)
        ? meta.filter((x) => typeof x === "string" || typeof x === "number").join(" ").toLowerCase()
        : String(meta || "").toLowerCase();
      if (metaText.includes("week") || metaText.includes("7d") || metaText.includes("seven")) return "7d";
      if (metaText.includes("5h") || metaText.includes("five") || metaText.includes("hour")) return "5h";
      if (metaText.includes("day") || metaText.includes("24h")) return "24h";
      if (resetAtMs && resetAtMs > nowMs) {
        const diffH = (resetAtMs - nowMs) / 3600000;
        if (diffH > 36) return "7d";
        if (diffH > 6) return "24h";
        return "5h";
      }
      return metaText ? metaText.slice(0, 12).trim() : "Quota";
    };

    const isEpochTuple = (v) =>
      Array.isArray(v) &&
      typeof v[0] === "number" &&
      v[0] >= 1_600_000_000 &&
      v[0] <= 2_200_000_000;

    const walk = (node) => {
      if (!Array.isArray(node)) return;

      // Primary CheckGeminiQuota tuple shape:
      // [ [mode, action, ...], unitType, percentUsed, [resetEpochSec, nanos], remaining?, total? ]
      if (node.length >= 4 && typeof node[2] === "number" && Number.isFinite(node[2]) && isEpochTuple(node[3])) {
        const rawPct = node[2];
        // Handle 0..1 fraction vs 0..100 integer/float percent safely only when unit metadata matches
        const pctVal = rawPct > 0 && rawPct < 1 && typeof node[1] === "string" && node[1].toLowerCase().includes("ratio")
          ? rawPct * 100
          : rawPct;
        const pct = Math.max(0, Math.min(100, Math.round(pctVal)));
        const resetsAtMs = Math.round(node[3][0] * 1000);
        const label = formatGeminiLabel(node[0], resetsAtMs);
        const modeHint = Array.isArray(node[0])
          ? node[0].filter((x) => typeof x === "string").join(" ").trim()
          : "";
        const dedupKey = `${label}:${resetsAtMs}`;
        if (!seen.has(dedupKey)) {
          seen.add(dedupKey);
          windows.push({
            id: windows.length === 0 ? "primary" : `w_${windows.length}`,
            label: modeHint && modeHint.length <= 14 && !/^\d+$/.test(modeHint) ? `${label} · ${modeHint}` : label,
            pct,
            resetsAtMs,
            level: quotaLevelFromPct(pct, warnAtPct, criticalAtPct)
          });
        }
        return;
      }

      // Secondary tuple shape fallback: [ labelStr?, pctNum, [epochSec, nanos] ]
      if (node.length === 3 && typeof node[1] === "number" && node[1] >= 0 && node[1] <= 100 && isEpochTuple(node[2])) {
        const pct = Math.max(0, Math.min(100, Math.round(node[1])));
        const resetsAtMs = Math.round(node[2][0] * 1000);
        const label = formatGeminiLabel(node[0], resetsAtMs);
        const dedupKey = `${label}:${resetsAtMs}`;
        if (!seen.has(dedupKey)) {
          seen.add(dedupKey);
          windows.push({
            id: windows.length === 0 ? "primary" : `w_${windows.length}`,
            label,
            pct,
            resetsAtMs,
            level: quotaLevelFromPct(pct, warnAtPct, criticalAtPct)
          });
        }
        return;
      }

      for (let i = 0; i < node.length; i++) {
        if (Array.isArray(node[i])) walk(node[i]);
      }
    };

    for (const item of innerPayloads) {
      walk(item.data);
    }

    if (windows.length === 0) return null;

    // Sort shorter window first (5h before 7d)
    windows.sort((a, b) => (a.resetsAtMs || Infinity) - (b.resetsAtMs || Infinity));
    // Guarantee first 5h-like window gets id "primary"
    const shortIdx = windows.findIndex((w) => w.label.startsWith("5h") || w.label.startsWith("3h"));
    if (shortIdx >= 0) windows[shortIdx].id = "primary";

    return {
      platform: "gemini",
      source: "live",
      plan: null,
      windows: windows.slice(0, 6),
      fetchedAt: nowMs
    };
  }

  function isLiveQuotaFresh(snapshot, nowMs = Date.now(), maxAgeMs = 15 * 60000) {
    if (!snapshot || snapshot.source !== "live" || !Array.isArray(snapshot.windows) || snapshot.windows.length === 0) {
      return false;
    }
    if (typeof snapshot.fetchedAt !== "number") return false;
    return nowMs - snapshot.fetchedAt <= maxAgeMs;
  }

  function pickPrimaryLiveWindow(snapshot) {
    if (!snapshot || !Array.isArray(snapshot.windows) || snapshot.windows.length === 0) return null;
    // Prefer 5h / primary session window, otherwise highest utilization
    const sessionWin = snapshot.windows.find((w) => w.id === "5h" || w.id === "primary");
    if (sessionWin) return sessionWin;
    return snapshot.windows.slice().sort((a, b) => b.pct - a.pct)[0];
  }

  function pickWorstLiveWindow(snapshot) {
    if (!snapshot || !Array.isArray(snapshot.windows) || snapshot.windows.length === 0) return null;
    return snapshot.windows.slice().sort((a, b) => b.pct - a.pct)[0];
  }

  function computeContextStatus(tokens, limit, warnAtPct = 75, criticalAtPct = 90) {
    const safeLimit = Math.max(1000, Number(limit) || 128000);
    const safeTokens = Math.max(0, Number(tokens) || 0);
    const pct = Math.min(999, Math.round((safeTokens / safeLimit) * 100));
    let level = "ok";
    if (pct >= criticalAtPct) level = "critical";
    else if (pct >= warnAtPct) level = "warn";
    return { tokens: safeTokens, limit: safeLimit, pct, level };
  }

  function computeWindowUsage(events, platform, nowMs, windowHours, messageCap, warnAtPct = 75, criticalAtPct = 90) {
    const safeWindowMs = Math.max(0.5, Number(windowHours) || 5) * 3600000;
    const cutoff = nowMs - safeWindowMs;
    const relevant = (Array.isArray(events) ? events : [])
      .filter((e) => e && e.platform === platform && typeof e.ts === "number" && e.ts >= cutoff && e.ts <= nowMs + 60000)
      .sort((a, b) => a.ts - b.ts);

    const usedMessages = relevant.length;
    const usedTokens = relevant.reduce((sum, e) => sum + (Number(e.tokens) || 0), 0);
    const cap = Math.max(1, Number(messageCap) || 45);
    const pct = Math.min(999, Math.round((usedMessages / cap) * 100));
    const oldestTs = relevant.length > 0 ? relevant[0].ts : null;
    const resetInMs = oldestTs !== null ? Math.max(0, oldestTs + safeWindowMs - nowMs) : 0;

    let level = "ok";
    if (pct >= criticalAtPct) level = "critical";
    else if (pct >= warnAtPct) level = "warn";

    return { usedMessages, usedTokens, cap, pct, resetInMs, level, windowHours };
  }

  function computeTodayTokens(events, platform, nowMs) {
    const d = new Date(nowMs);
    const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    return (Array.isArray(events) ? events : [])
      .filter((e) => e && e.platform === platform && typeof e.ts === "number" && e.ts >= startOfDay)
      .reduce((sum, e) => sum + (Number(e.tokens) || 0), 0);
  }

  function pruneUsageEvents(events, nowMs, maxAgeHours = 48) {
    const cutoff = nowMs - maxAgeHours * 3600000;
    return (Array.isArray(events) ? events : [])
      .filter((e) => e && typeof e.ts === "number" && e.ts >= cutoff && e.platform)
      .slice(-2000);
  }

  function safeUrl(raw) {
    if (!raw || typeof raw !== "string") return null;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== "https:") return null;
      if (!ALLOWED_HOSTS.has(parsed.hostname)) return null;
      return parsed.toString();
    } catch {
      return null;
    }
  }

  function detectPlatformFromHost(hostname) {
    if (!hostname) return null;
    const h = String(hostname).toLowerCase();
    if (h === "chatgpt.com" || h === "chat.openai.com" || h.endsWith(".chatgpt.com")) return "chatgpt";
    if (h === "claude.ai" || h.endsWith(".claude.ai")) return "claude";
    if (h === "gemini.google.com") return "gemini";
    if (h === "chat.deepseek.com") return "deepseek";
    if (h === "perplexity.ai" || h === "www.perplexity.ai") return "perplexity";
    if (h === "grok.com" || h.endsWith(".grok.com")) return "grok";
    return null;
  }

  function extractConversationId(rawUrl, platform) {
    if (!rawUrl || typeof rawUrl !== "string") return `${platform}:new`;
    try {
      const u = new URL(rawUrl);
      const path = u.pathname.replace(/\/+$/, "");
      if (platform === "chatgpt") {
        const m = path.match(/\/c\/([a-zA-Z0-9_-]+)/);
        if (m) return `chatgpt:${m[1]}`;
      } else if (platform === "claude") {
        const m = path.match(/\/chat\/([a-zA-Z0-9_-]+)/);
        if (m) return `claude:${m[1]}`;
      } else if (platform === "gemini") {
        const m = path.match(/\/app\/([a-zA-Z0-9_-]+)/);
        if (m) return `gemini:${m[1]}`;
      } else if (platform === "deepseek") {
        const m = path.match(/\/(?:a\/chat\/s|chat)\/([a-zA-Z0-9_-]+)/);
        if (m) return `deepseek:${m[1]}`;
      } else if (platform === "perplexity") {
        const m = path.match(/\/search\/([a-zA-Z0-9._-]+)/);
        if (m) return `perplexity:${m[1]}`;
      } else if (platform === "grok") {
        const m = path.match(/\/(?:chat|c)\/([a-zA-Z0-9_-]+)/);
        if (m) return `grok:${m[1]}`;
      }
      if (path && path !== "/" && path !== "/new" && path !== "/app") {
        return `${platform}:${path}`;
      }
      return `${platform}:draft`;
    } catch {
      return `${platform}:draft`;
    }
  }

  function normalizeWhitespace(text) {
    return String(text || "")
      .replace(/\r\n/g, "\n")
      .replace(/\u00a0/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function escapeMarkdownFence(code) {
    const matches = String(code || "").match(/`{3,}/g);
    if (!matches) return "```";
    const maxLen = Math.max(...matches.map((m) => m.length));
    return "`".repeat(maxLen + 1);
  }

  function detectCodeLang(el) {
    if (!el || typeof el.getAttribute !== "function") return "";
    const candidates = [
      el.getAttribute("data-lang"),
      el.getAttribute("class"),
      el.parentElement && el.parentElement.getAttribute ? el.parentElement.getAttribute("class") : ""
    ].filter(Boolean).join(" ");
    const match = candidates.match(/(?:language|lang)-([a-zA-Z0-9_+#-]+)/);
    return match ? match[1].toLowerCase() : "";
  }

  /**
   * Convert a live DOM element (cloned or direct read-only traversal) into clean Markdown.
   * Safe against arbitrary HTML; operates purely on node types & textContent.
   */
  function domNodeToMarkdown(node, depth = 0) {
    if (!node) return "";
    if (node.nodeType === 3) {
      return (node.nodeValue || "").replace(/\s+/g, " ");
    }
    if (node.nodeType !== 1) return "";

    const tag = (node.tagName || "").toLowerCase();
    // Skip non-content chrome injected by host apps or TokenBar
    if (
      tag === "script" || tag === "style" || tag === "svg" || tag === "button" ||
      tag === "noscript" || tag === "mat-icon" ||
      (node.getAttribute && (
        node.getAttribute("aria-hidden") === "true" ||
        node.getAttribute("data-tokenbar-ignore") === "true"
      ))
    ) {
      return "";
    }

    if (tag === "br") return "\n";
    if (tag === "hr") return "\n\n---\n\n";

    if (tag === "pre") {
      const codeEl = node.querySelector ? node.querySelector("code") : null;
      const lang = detectCodeLang(codeEl || node);
      const rawCode = ((codeEl ? codeEl.textContent : node.textContent) || "").replace(/\r\n/g, "\n").replace(/\n+$/, "");
      const fence = escapeMarkdownFence(rawCode);
      return `\n\n${fence}${lang}\n${rawCode}\n${fence}\n\n`;
    }

    if (tag === "code") {
      const txt = (node.textContent || "").replace(/\n/g, " ");
      if (!txt) return "";
      const ticks = txt.includes("`") ? "``" : "`";
      return `${ticks}${txt}${ticks}`;
    }

    if (tag === "table") {
      return `\n\n${tableToMarkdown(node)}\n\n`;
    }

    if (tag === "ul" || tag === "ol") {
      const items = Array.from(node.children || []).filter((c) => (c.tagName || "").toLowerCase() === "li");
      const indent = "  ".repeat(depth);
      const lines = items.map((li, idx) => {
        const prefix = tag === "ol" ? `${idx + 1}. ` : "- ";
        const body = childrenToMarkdown(li, depth + 1).trim().replace(/\n+/g, `\n${indent}  `);
        return `${indent}${prefix}${body}`;
      });
      return `\n\n${lines.join("\n")}\n\n`;
    }

    if (tag === "blockquote") {
      const inner = childrenToMarkdown(node, depth).trim();
      if (!inner) return "";
      return `\n\n${inner.split("\n").map((l) => `> ${l}`).join("\n")}\n\n`;
    }

    if (/^h[1-6]$/.test(tag)) {
      const level = Number(tag[1]);
      const inner = childrenToMarkdown(node, depth).trim();
      if (!inner) return "";
      return `\n\n${"#".repeat(level)} ${inner}\n\n`;
    }

    if (tag === "strong" || tag === "b") {
      const inner = childrenToMarkdown(node, depth);
      return inner.trim() ? `**${inner.trim()}**` : "";
    }

    if (tag === "em" || tag === "i") {
      const inner = childrenToMarkdown(node, depth);
      return inner.trim() ? `*${inner.trim()}*` : "";
    }

    if (tag === "a") {
      const inner = childrenToMarkdown(node, depth).trim();
      const href = node.getAttribute ? node.getAttribute("href") : "";
      if (href && /^https?:\/\//i.test(href) && inner) {
        return `[${inner}](${href})`;
      }
      return inner;
    }

    if (tag === "p") {
      const inner = childrenToMarkdown(node, depth).trim();
      return inner ? `\n\n${inner}\n\n` : "";
    }

    const content = childrenToMarkdown(node, depth);
    if (tag === "div" || tag === "section" || tag === "article") {
      return `\n${content}\n`;
    }
    return content;
  }

  function childrenToMarkdown(node, depth) {
    if (!node || !node.childNodes) return "";
    let out = "";
    for (let i = 0; i < node.childNodes.length; i++) {
      out += domNodeToMarkdown(node.childNodes[i], depth);
    }
    return out;
  }

  function tableToMarkdown(tableEl) {
    if (!tableEl || !tableEl.querySelectorAll) return "";
    const rows = Array.from(tableEl.querySelectorAll("tr"));
    if (rows.length === 0) return "";
    const matrix = rows.map((tr) =>
      Array.from(tr.querySelectorAll("th, td")).map((cell) =>
        normalizeWhitespace(childrenToMarkdown(cell, 0)).replace(/\|/g, "\\|").replace(/\n/g, " ")
      )
    );
    const colCount = Math.max(...matrix.map((r) => r.length), 0);
    if (colCount === 0) return "";
    const padRow = (r) => {
      const copy = r.slice();
      while (copy.length < colCount) copy.push("");
      return `| ${copy.join(" | ")} |`;
    };
    const header = padRow(matrix[0]);
    const sep = `| ${Array(colCount).fill("---").join(" | ")} |`;
    const body = matrix.slice(1).map(padRow);
    return [header, sep, ...body].join("\n");
  }

  function elementToMarkdown(el) {
    if (!el) return "";
    return normalizeWhitespace(domNodeToMarkdown(el, 0));
  }

  function slugify(str, fallback = "ai-chat") {
    const trMap = {
      ç: "c", Ç: "c",
      ğ: "g", Ğ: "g",
      ı: "i", İ: "i",
      ö: "o", Ö: "o",
      ş: "s", Ş: "s",
      ü: "u", Ü: "u"
    };
    const ascii = String(str || "")
      .replace(/[çÇğĞıİöÖşŞüÜ]/g, (ch) => trMap[ch] || ch)
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "");
    const s = ascii
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60);
    return s || fallback;
  }

  function buildMarkdownFromTurns(turns, meta = {}) {
    const safeTurns = Array.isArray(turns) ? turns.filter((t) => t && t.content && String(t.content).trim()) : [];
    const title = String(meta.title || "AI Conversation").trim();
    const platform = String(meta.platform || "unknown");
    const url = safeUrl(meta.url) || "";
    const exportedAt = meta.exportedAt || new Date().toISOString();
    const totalText = safeTurns.map((t) => t.content).join("\n\n");
    const tokens = estimateTokens(totalText);

    const frontmatter = [
      "---",
      `title: "${title.replace(/"/g, '\\"')}"`,
      `source: ${platform}`,
      url ? `url: ${url}` : null,
      `messages: ${safeTurns.length}`,
      `estimated_tokens: ${tokens}`,
      `exported_at: ${exportedAt}`,
      `exported_by: TokenBar (local)`,
      "---"
    ].filter(Boolean).join("\n");

    const sections = safeTurns.map((turn, idx) => {
      const heading = turn.role === "user" ? `## ${idx + 1}. User` : `## ${idx + 1}. Assistant (${platform})`;
      return `${heading}\n\n${normalizeWhitespace(turn.content)}`;
    });

    return `${frontmatter}\n\n# ${title}\n\n${sections.join("\n\n---\n\n")}\n`;
  }

  function truncateToTokenBudget(text, maxTokens) {
    const str = normalizeWhitespace(text);
    if (!str) return "";
    if (estimateTokens(str) <= maxTokens) return str;
    // Approximate char limit inversely from token density, then trim cleanly at line/word boundary
    const ratio = str.length / Math.max(1, estimateTokens(str));
    let targetChars = Math.max(80, Math.floor(maxTokens * ratio * 0.96));
    let slice = str.slice(0, targetChars);
    const lastBreak = Math.max(slice.lastIndexOf("\n"), slice.lastIndexOf(" "));
    if (lastBreak > targetChars * 0.7) {
      slice = slice.slice(0, lastBreak);
    }
    return `${slice.trim()}\n[…truncated for budget…]`;
  }

  /**
   * Build a compact, high-signal cross-model handoff prompt so switching
   * from Claude -> ChatGPT -> Gemini preserves decisions, code, and active ask
   * without blowing the target's context budget.
   */
  function buildHandoffPacket(turns, meta = {}, budgetTokens = 4000) {
    const safeTurns = Array.isArray(turns) ? turns.filter((t) => t && t.content && String(t.content).trim()) : [];
    const targetLabel = meta.targetLabel || "the new model";
    const sourceLabel = meta.sourceLabel || meta.platform || "previous AI";
    const title = String(meta.title || "Untitled conversation").trim();
    const budget = Math.max(600, Number(budgetTokens) || 4000);

    const header = [
      `# Context Handoff (from ${sourceLabel} → ${targetLabel})`,
      `Topic: ${title}`,
      `Original turns: ${safeTurns.length}`,
      "",
      "Continue this conversation seamlessly from where it left off. Treat the context below as prior agreed state and answer or continue the latest request directly without re-explaining basics unless needed."
    ].join("\n");

    const reservedHeaderTokens = estimateTokens(header) + 120;
    const available = Math.max(400, budget - reservedHeaderTokens);

    // Always prioritize the most recent turns verbatim (walking backwards)
    const recent = [];
    let usedTokens = 0;
    let splitIdx = safeTurns.length;
    const recentBudget = Math.floor(available * 0.75);

    for (let i = safeTurns.length - 1; i >= 0; i--) {
      const turn = safeTurns[i];
      const formatted = `**${turn.role === "user" ? "User" : sourceLabel}:**\n${normalizeWhitespace(turn.content)}`;
      const tCount = estimateTokens(formatted);
      if (recent.length === 0 || usedTokens + tCount <= recentBudget) {
        if (recent.length === 0 && tCount > recentBudget) {
          recent.unshift(`**${turn.role === "user" ? "User" : sourceLabel}:**\n${truncateToTokenBudget(turn.content, recentBudget)}`);
          usedTokens += recentBudget;
        } else {
          recent.unshift(formatted);
          usedTokens += tCount;
        }
        splitIdx = i;
      } else {
        break;
      }
    }

    // Build an ultra-compact digest of earlier turns if any were skipped
    const earlierTurns = safeTurns.slice(0, splitIdx);
    let earlierSection = "";
    if (earlierTurns.length > 0) {
      const digestBudget = Math.max(120, available - usedTokens);
      const userGoals = earlierTurns
        .filter((t) => t.role === "user")
        .map((t, idx) => `- [U${idx + 1}] ${normalizeWhitespace(t.content).replace(/\n+/g, " ").slice(0, 180)}`)
        .join("\n");
      const rawDigest = truncateToTokenBudget(userGoals, digestBudget);
      earlierSection = `## Earlier Thread Outline (${earlierTurns.length} earlier messages)\n${rawDigest}`;
    }

    // Check if there are code blocks in earlier turns worth flagging by header
    const sections = [header];
    if (earlierSection) sections.push(earlierSection);
    sections.push(`## Recent Conversation (Verbatim)\n\n${recent.join("\n\n---\n\n")}`);
    sections.push("---\nNow please continue cleanly from the latest message above. First confirm any critical missing detail only if blocked; otherwise proceed right away.");

    const text = sections.join("\n\n");
    return {
      text,
      estimatedTokens: estimateTokens(text),
      includedRecentCount: recent.length,
      summarizedEarlierCount: earlierTurns.length
    };
  }

  function makeSnippet(text, query, radius = 70) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (!query) return clean.slice(0, radius * 2);
    const lower = clean.toLowerCase();
    const qLower = query.toLowerCase();
    const idx = lower.indexOf(qLower);
    if (idx === -1) return clean.slice(0, radius * 2);
    const start = Math.max(0, idx - radius);
    const end = Math.min(clean.length, idx + qLower.length + radius);
    return `${start > 0 ? "…" : ""}${clean.slice(start, end)}${end < clean.length ? "…" : ""}`;
  }

  function searchMessages(turns, query, maxResults = 30) {
    const q = String(query || "").trim().toLowerCase();
    if (!q || !Array.isArray(turns)) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    const results = [];

    for (let i = 0; i < turns.length; i++) {
      const turn = turns[i];
      const text = String((turn && turn.content) || "");
      const lower = text.toLowerCase();
      if (!tokens.every((tok) => lower.includes(tok))) continue;
      // Score: exact phrase boost + earlier density
      let score = lower.includes(q) ? 10 : 5;
      score += Math.min(5, lower.split(tokens[0]).length - 1);
      results.push({
        index: i,
        role: turn.role,
        score,
        snippet: makeSnippet(text, tokens[0])
      });
    }

    return results.sort((a, b) => b.score - a.score || b.index - a.index).slice(0, maxResults);
  }

  function sanitizeArchiveEntry(raw, maxBodyChars = 32000) {
    if (!raw || typeof raw !== "object") return null;
    const platform = VALID_PLATFORMS.has(raw.platform) ? raw.platform : null;
    const url = safeUrl(raw.url);
    if (!platform || !url) return null;
    const id = String(raw.id || extractConversationId(url, platform)).slice(0, 180);
    const title = String(raw.title || "Untitled").trim().slice(0, 160) || "Untitled";
    const turns = Array.isArray(raw.turns)
      ? raw.turns
          .filter((t) => t && (t.role === "user" || t.role === "assistant") && t.content)
          .map((t) => ({ role: t.role, content: String(t.content).trim() }))
          .filter((t) => t.content.length > 0)
      : [];
    const fullText = turns.map((t) => `${t.role === "user" ? "User" : "AI"}: ${t.content}`).join("\n\n");
    const body = String(raw.body || fullText).slice(0, maxBodyChars);
    const messageCount = Number.isFinite(raw.messageCount) ? raw.messageCount : turns.length;
    const estimatedTokens = Number.isFinite(raw.estimatedTokens) ? raw.estimatedTokens : estimateTokens(fullText || body);
    const updatedAt = typeof raw.updatedAt === "number" ? raw.updatedAt : Date.now();

    return {
      id,
      platform,
      url,
      title,
      body,
      messageCount,
      estimatedTokens,
      updatedAt
    };
  }

  function mergeArchive(existingList, incomingEntry, maxThreads = 150) {
    const cleanIncoming = sanitizeArchiveEntry(incomingEntry);
    const list = Array.isArray(existingList) ? existingList.slice() : [];
    if (!cleanIncoming) return list;

    const idx = list.findIndex((item) => item && item.id === cleanIncoming.id);
    if (idx >= 0) {
      // Only overwrite if incoming has content and is not weirdly empty compared to existing
      const prev = list[idx];
      if (cleanIncoming.messageCount === 0 && prev.messageCount > 0) {
        return list;
      }
      list[idx] = cleanIncoming;
    } else {
      list.push(cleanIncoming);
    }

    list.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return list.slice(0, Math.max(10, Number(maxThreads) || 150));
  }

  function searchArchive(threads, query, platformFilter = "all", maxResults = 25) {
    const q = String(query || "").trim().toLowerCase();
    const list = (Array.isArray(threads) ? threads : []).filter(
      (th) => th && (platformFilter === "all" || th.platform === platformFilter)
    );

    if (!q) {
      return list
        .slice()
        .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
        .slice(0, maxResults)
        .map((th) => ({
          ...th,
          score: 0,
          snippet: (th.body || "").replace(/\s+/g, " ").trim().slice(0, 140)
        }));
    }

    const terms = q.split(/\s+/).filter(Boolean);
    const matches = [];

    for (const th of list) {
      const titleLower = String(th.title || "").toLowerCase();
      const bodyLower = String(th.body || "").toLowerCase();
      const combined = `${titleLower}\n${bodyLower}`;
      if (!terms.every((tok) => combined.includes(tok))) continue;
      let score = 0;
      if (titleLower.includes(q)) score += 20;
      if (bodyLower.includes(q)) score += 10;
      for (const tok of terms) {
        if (titleLower.includes(tok)) score += 5;
        score += Math.min(4, bodyLower.split(tok).length - 1);
      }
      matches.push({
        ...th,
        score,
        snippet: makeSnippet(th.body || th.title, terms[0])
      });
    }

    return matches.sort((a, b) => b.score - a.score || (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, maxResults);
  }

  /**
   * Merge user settings safely on top of defaults without losing nested keys.
   */
  function mergeSettings(defaults, stored) {
    const s = stored && typeof stored === "object" ? stored : {};
    const out = {
      ...defaults,
      ...s,
      platforms: {}
    };
    for (const pid of Object.keys(defaults.platforms)) {
      const defP = defaults.platforms[pid];
      const usrP = (s.platforms && s.platforms[pid]) || {};
      out.platforms[pid] = {
        contextLimit: Math.max(1000, Number(usrP.contextLimit) || defP.contextLimit),
        windowHours: Math.max(0.5, Number(usrP.windowHours) || defP.windowHours),
        windowMessageCap: Math.max(1, Number(usrP.windowMessageCap) || defP.windowMessageCap)
      };
    }
    out.theme = ["system", "light", "dark"].includes(out.theme) ? out.theme : "system";
    out.showOutline = out.showOutline !== false;
    out.enableSnippets = out.enableSnippets !== false;
    out.warnAtPct = Math.min(99, Math.max(10, Number(out.warnAtPct) || defaults.warnAtPct));
    out.criticalAtPct = Math.min(100, Math.max(out.warnAtPct, Number(out.criticalAtPct) || defaults.criticalAtPct));
    return out;
  }

  const LANG_EXT_MAP = {
    js: "js", javascript: "js", mjs: "mjs", cjs: "cjs", jsx: "jsx",
    ts: "ts", typescript: "ts", tsx: "tsx",
    py: "py", python: "py",
    html: "html", htm: "html", xml: "xml", svg: "svg",
    css: "css", scss: "scss", sass: "sass", less: "less",
    json: "json", jsonc: "jsonc",
    yaml: "yml", yml: "yml", toml: "toml", ini: "ini",
    sh: "sh", bash: "sh", zsh: "sh", shell: "sh",
    ps1: "ps1", powershell: "ps1", bat: "bat", cmd: "cmd",
    sql: "sql", go: "go", rs: "rs", rust: "rs",
    java: "java", kt: "kt", kotlin: "kt", swift: "swift",
    c: "c", cpp: "cpp", cc: "cpp", h: "h", hpp: "hpp",
    cs: "cs", csharp: "cs", php: "php", rb: "rb", ruby: "rb",
    md: "md", markdown: "md", txt: "txt", csv: "csv",
    dockerfile: "Dockerfile", docker: "Dockerfile",
    graphql: "graphql", prisma: "prisma", env: "env"
  };

  function safeExtractFilename(candidate) {
    if (!candidate || typeof candidate !== "string") return null;
    const cleaned = candidate
      .trim()
      .replace(/^["'`]+|["'`]+$/g, "")
      .replace(/\\/g, "/")
      .replace(/^[a-zA-Z]:/, "")
      .replace(/^\/+/, "");
    // Must look like a real filename with extension or Dockerfile/Makefile
    if (/^(?:Dockerfile|Makefile|README)$/i.test(cleaned)) return cleaned;
    if (!/^[a-zA-Z0-9._\-\/]+\.[a-zA-Z0-9]{1,10}$/.test(cleaned)) return null;
    const parts = cleaned.split("/").filter((p) => p && p !== "." && p !== "..");
    if (parts.length === 0 || parts.length > 6) return null;
    return parts.join("/");
  }

  function inferFilenameFromCodeContext(lang, code, precedingLine) {
    const firstLine = String(code || "").split("\n")[0] || "";
    const commentMatch = firstLine.match(
      /^\s*(?:\/\/|#|\/\*|<!--|--)\s*(?:file(?:name|path)?\s*[:=]\s*)?([a-zA-Z0-9._\-\/\\]+\.[a-zA-Z0-9]{1,10}|Dockerfile|Makefile)\s*(?:\*\/|-->)?\s*$/i
    );
    if (commentMatch) {
      const name = safeExtractFilename(commentMatch[1]);
      if (name) return name;
    }

    if (precedingLine) {
      const hintMatches = [
        precedingLine.match(/`([a-zA-Z0-9._\-\/\\]+\.[a-zA-Z0-9]{1,10}|Dockerfile|Makefile)`/),
        precedingLine.match(/\*\*([a-zA-Z0-9._\-\/\\]+\.[a-zA-Z0-9]{1,10}|Dockerfile|Makefile)\*\*/),
        precedingLine.match(/(?:^|\s)([a-zA-Z0-9_\-\/]+\.[a-zA-Z0-9]{1,8})\s*[:\-–]?\s*$/)
      ];
      for (const hm of hintMatches) {
        if (hm) {
          const name = safeExtractFilename(hm[1]);
          if (name) return name;
        }
      }
    }

    return null;
  }

  /**
   * Extract all fenced code blocks from conversation turns with smart filename inference
   * and collision-safe names suitable for packaging into a ZIP archive.
   */
  function extractCodeBlocksFromTurns(turns) {
    const safeTurns = Array.isArray(turns) ? turns : [];
    const rawBlocks = [];
    const regex = /```([a-zA-Z0-9_+#-]*)[ \t]*\n([\s\S]*?)```/g;

    for (const turn of safeTurns) {
      if (!turn || !turn.content) continue;
      const text = String(turn.content);
      let match;
      while ((match = regex.exec(text)) !== null) {
        const lang = (match[1] || "").toLowerCase();
        const code = (match[2] || "").replace(/\r\n/g, "\n");
        if (!code.trim()) continue;
        const before = text.slice(Math.max(0, match.index - 220), match.index).trimEnd();
        const precedingLines = before.split("\n").filter((l) => l.trim().length > 0);
        const precedingLine = precedingLines[precedingLines.length - 1] || "";
        rawBlocks.push({ lang, code, precedingLine, role: turn.role });
      }
    }

    const usedNames = new Set();
    return rawBlocks.map((b, idx) => {
      let name = inferFilenameFromCodeContext(b.lang, b.code, b.precedingLine);
      if (!name) {
        const mapped = LANG_EXT_MAP[b.lang];
        if (mapped === "Dockerfile") {
          name = "Dockerfile";
        } else {
          const ext = mapped || "txt";
          name = `snippet-${String(idx + 1).padStart(2, "0")}.${ext}`;
        }
      }

      let finalName = name;
      let suffix = 2;
      while (usedNames.has(finalName.toLowerCase())) {
        const dot = name.lastIndexOf(".");
        finalName = dot > 0 ? `${name.slice(0, dot)}-${suffix}${name.slice(dot)}` : `${name}-${suffix}`;
        suffix++;
      }
      usedNames.add(finalName.toLowerCase());

      return {
        name: finalName,
        lang: b.lang || "text",
        content: b.code.endsWith("\n") ? b.code : `${b.code}\n`
      };
    });
  }

  function buildCodeZipManifest(blocks, meta = {}) {
    const title = meta.title || "AI Conversation";
    const lines = [
      `# ${title} — Extracted Code`,
      "",
      `- Source: ${meta.platform || "AI"}`,
      meta.url ? `- URL: ${meta.url}` : null,
      `- Files: ${blocks.length}`,
      `- Exported by: TokenBar (100% local)`,
      "",
      "## Files",
      ...blocks.map((b) => `- \`${b.name}\` (${b.lang})`)
    ].filter((l) => l !== null);
    return lines.join("\n") + "\n";
  }

  /**
   * Build compact outline jump items from user prompts in the active conversation.
   */
  function buildOutlineItems(turns, maxLabelLen = 68) {
    if (!Array.isArray(turns)) return [];
    const items = [];
    let num = 0;
    for (let i = 0; i < turns.length; i++) {
      const t = turns[i];
      if (!t || t.role !== "user" || !t.content) continue;
      num++;
      const clean = String(t.content).replace(/\s+/g, " ").trim();
      const label = clean.length > maxLabelLen ? `${clean.slice(0, maxLabelLen - 1).trimEnd()}…` : clean;
      items.push({ index: i, num, label, full: clean });
    }
    return items;
  }

  function normalizeSnippetTrigger(raw) {
    const trMap = {
      ç: "c", Ç: "c",
      ğ: "g", Ğ: "g",
      ı: "i", İ: "i",
      ö: "o", Ö: "o",
      ş: "s", Ş: "s",
      ü: "u", Ü: "u"
    };
    return String(raw || "")
      .trim()
      .replace(/^\/+/, "")
      .replace(/[çÇğĞıİöÖşŞüÜ]/g, (ch) => trMap[ch] || ch)
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "")
      .slice(0, 24);
  }

  function sanitizeSnippet(raw) {
    if (!raw || typeof raw !== "object") return null;
    const trigger = normalizeSnippetTrigger(raw.trigger);
    const content = String(raw.content || "").trim();
    if (!trigger || !content) return null;
    const title = String(raw.title || `/${trigger}`).trim().slice(0, 60) || `/${trigger}`;
    const id = String(raw.id || `sn_${trigger}_${Date.now()}`).slice(0, 64);
    return { id, trigger, title, content };
  }

  /**
   * Match an active `/query` token at the end of the user's composer text.
   * Returns matching snippets or null when no slash trigger is active.
   */
  function findActiveSnippetQuery(text, snippets) {
    if (typeof text !== "string" || !Array.isArray(snippets) || snippets.length === 0) return null;
    const m = text.match(/(?:^|\s)\/([a-zA-Z0-9_-]{0,24})$/);
    if (!m) return null;
    const query = m[1].toLowerCase();
    const matches = snippets.filter((s) => {
      if (!s || !s.trigger) return false;
      if (!query) return true;
      return s.trigger.toLowerCase().startsWith(query) || String(s.title || "").toLowerCase().includes(query);
    });
    return {
      query,
      tokenStart: text.length - (m[1].length + 1), // index of "/"
      matches: matches.slice(0, 6)
    };
  }

  const api = {
    estimateTokens,
    formatCompactNumber,
    formatCountdown,
    formatCountdownLive,
    formatRelativeAge,
    parseTimestampMs,
    parseClaudeUsagePayload,
    parseChatGPTUsagePayload,
    extractGeminiWizTokens,
    parseGeminiQuotaResponse,
    isLiveQuotaFresh,
    pickPrimaryLiveWindow,
    pickWorstLiveWindow,
    quotaLevelFromPct,
    computeContextStatus,
    computeWindowUsage,
    computeTodayTokens,
    pruneUsageEvents,
    safeUrl,
    detectPlatformFromHost,
    extractConversationId,
    normalizeWhitespace,
    domNodeToMarkdown,
    elementToMarkdown,
    slugify,
    buildMarkdownFromTurns,
    truncateToTokenBudget,
    buildHandoffPacket,
    makeSnippet,
    searchMessages,
    sanitizeArchiveEntry,
    mergeArchive,
    searchArchive,
    mergeSettings,
    extractCodeBlocksFromTurns,
    buildCodeZipManifest,
    buildOutlineItems,
    normalizeSnippetTrigger,
    sanitizeSnippet,
    findActiveSnippetQuery
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.TokenBarCore = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
