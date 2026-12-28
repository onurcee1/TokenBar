(function (root) {
  "use strict";

  const Core = root.TokenBarCore;
  if (!Core) return;

  function readCookieValue(name) {
    try {
      const prefix = `${name}=`;
      const parts = String(document.cookie || "").split(";");
      for (const raw of parts) {
        const trimmed = raw.trim();
        if (trimmed.startsWith(prefix)) {
          return decodeURIComponent(trimmed.slice(prefix.length));
        }
      }
    } catch {
      // Ignore cookie access errors
    }
    return null;
  }

  async function fetchJsonSameOrigin(url, headers = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const resp = await fetch(url, {
        method: "GET",
        credentials: "include",
        headers: {
          Accept: "application/json",
          ...headers
        },
        signal: controller.signal
      });
      if (!resp.ok) return { ok: false, status: resp.status, data: null, err: `http-${resp.status}` };
      const contentType = (resp.headers.get("content-type") || "").toLowerCase();
      if (!contentType.includes("json")) {
        return { ok: false, status: resp.status, data: null, err: `non-json-${resp.status}` };
      }
      const data = await resp.json();
      return { ok: true, status: resp.status, data, err: null };
    } catch (e) {
      return { ok: false, status: 0, data: null, err: e && e.name === "AbortError" ? "timeout" : "network-err" };
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchClaudeLiveQuota(warnAtPct, criticalAtPct) {
    let orgId = readCookieValue("lastActiveOrg");
    if (!orgId) {
      const orgResp = await fetchJsonSameOrigin("https://claude.ai/api/organizations");
      if (!orgResp.ok) {
        return { snapshot: null, diag: `org:${orgResp.err}` };
      }
      if (!Array.isArray(orgResp.data) || orgResp.data.length === 0) {
        return { snapshot: null, diag: "org:empty" };
      }
      const preferred = orgResp.data.find((o) => o && Array.isArray(o.capabilities) && o.capabilities.includes("chat")) || orgResp.data[0];
      orgId = preferred && preferred.uuid ? String(preferred.uuid) : null;
    }
    if (!orgId) return { snapshot: null, diag: "org:no-uuid" };

    const usageResp = await fetchJsonSameOrigin(
      `https://claude.ai/api/organizations/${encodeURIComponent(orgId)}/usage`
    );
    if (!usageResp.ok) {
      return { snapshot: null, diag: `usage:${usageResp.err}` };
    }

    const snap = Core.parseClaudeUsagePayload(usageResp.data, Date.now(), warnAtPct, criticalAtPct);
    if (!snap) {
      const keys = usageResp.data && typeof usageResp.data === "object"
        ? Object.keys(usageResp.data).slice(0, 8).join(",")
        : typeof usageResp.data;
      return { snapshot: null, diag: `parse:${keys}` };
    }
    return { snapshot: snap, diag: "ok" };
  }

  async function fetchChatGPTLiveQuota(warnAtPct, criticalAtPct) {
    const origin = window.location.origin; // works on chatgpt.com & chat.openai.com
    let usageResp = await fetchJsonSameOrigin(`${origin}/backend-api/wham/usage`);

    // If cookie auth alone returns 401/403, try same-origin session token in memory only (never stored)
    if (!usageResp.ok && (usageResp.status === 401 || usageResp.status === 403)) {
      const sessionResp = await fetchJsonSameOrigin(`${origin}/api/auth/session`);
      const token = sessionResp.ok && sessionResp.data && typeof sessionResp.data.accessToken === "string"
        ? sessionResp.data.accessToken
        : null;
      if (token) {
        usageResp = await fetchJsonSameOrigin(`${origin}/backend-api/wham/usage`, {
          Authorization: `Bearer ${token}`
        });
      } else {
        return { snapshot: null, diag: `wham:${usageResp.err}/sess:${sessionResp.err || "no-tok"}` };
      }
    }

    if (!usageResp.ok) {
      return { snapshot: null, diag: `wham:${usageResp.err}` };
    }

    const snap = Core.parseChatGPTUsagePayload(usageResp.data, Date.now(), warnAtPct, criticalAtPct);
    if (!snap) {
      const keys = usageResp.data && typeof usageResp.data === "object"
        ? Object.keys(usageResp.data).slice(0, 8).join(",")
        : typeof usageResp.data;
      return { snapshot: null, diag: `parse:${keys}` };
    }
    return { snapshot: snap, diag: "ok" };
  }

  function readGeminiTokensFromDom() {
    try {
      const scripts = document.querySelectorAll("script");
      for (const s of scripts) {
        const txt = s.textContent || "";
        if (txt.includes("SNlM0e")) {
          const tokens = Core.extractGeminiWizTokens(txt);
          if (tokens.at) return tokens;
        }
      }
    } catch {
      // Ignore DOM scan issues
    }
    return { at: null, bl: null, fsid: null };
  }

  async function fetchGeminiLiveQuota(warnAtPct, criticalAtPct) {
    let tokens = readGeminiTokensFromDom();
    if (!tokens.at) {
      try {
        const resp = await fetch("https://gemini.google.com/usage", {
          method: "GET",
          credentials: "include"
        });
        if (resp.ok) {
          const html = await resp.text();
          tokens = Core.extractGeminiWizTokens(html);
        } else {
          return { snapshot: null, diag: `page:http-${resp.status}` };
        }
      } catch {
        return { snapshot: null, diag: "page:network-err" };
      }
    }
    if (!tokens.at) return { snapshot: null, diag: "no-snlm0e" };

    const qs = new URLSearchParams({
      rpcids: "qpEbW",
      "source-path": "/usage",
      rt: "c"
    });
    if (tokens.bl) qs.set("bl", tokens.bl);
    if (tokens.fsid) qs.set("f.sid", tokens.fsid);

    const body = new URLSearchParams({
      "f.req": JSON.stringify([[["qpEbW", "[]", null, "generic"]]]),
      at: tokens.at
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    let raw = "";
    let status = 0;
    try {
      const resp = await fetch(`https://gemini.google.com/_/BardChatUi/data/batchexecute?${qs.toString()}`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
          Accept: "*/*"
        },
        body: body.toString(),
        signal: controller.signal
      });
      status = resp.status;
      if (!resp.ok) return { snapshot: null, diag: `rpc:http-${status}` };
      raw = await resp.text();
    } catch (e) {
      return { snapshot: null, diag: e && e.name === "AbortError" ? "rpc:timeout" : "rpc:network-err" };
    } finally {
      clearTimeout(timer);
    }

    const snap = Core.parseGeminiQuotaResponse(raw, Date.now(), warnAtPct, criticalAtPct);
    if (!snap) {
      const preview = raw.replace(/^\)\]\}'\s*\n?/, "").replace(/\s+/g, " ").slice(0, 60);
      return { snapshot: null, diag: `rpc:parse(${preview || status})` };
    }
    return { snapshot: snap, diag: "ok" };
  }

  /**
   * Fetch live same-origin usage limits using the user's existing logged-in tab.
   * Zero external servers, zero extra Chrome permissions, tokens never persisted.
   * Returns { snapshot, diag } where diag contains only safe status/key codes.
   */
  async function fetchLiveQuota(platform, warnAtPct = 75, criticalAtPct = 90) {
    if (platform === "claude") {
      return fetchClaudeLiveQuota(warnAtPct, criticalAtPct);
    }
    if (platform === "chatgpt") {
      return fetchChatGPTLiveQuota(warnAtPct, criticalAtPct);
    }
    if (platform === "gemini") {
      return fetchGeminiLiveQuota(warnAtPct, criticalAtPct);
    }
    // DeepSeek, Perplexity & Grok currently use local rolling estimation cleanly
    return { snapshot: null, diag: "local-only" };
  }

  const api = {
    fetchLiveQuota
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.TokenBarLiveQuota = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
