(function () {
  "use strict";

  const Defaults = globalThis.TokenBarDefaults;
  const Core = globalThis.TokenBarCore;
  const I18n = globalThis.TokenBarI18n;
  const Adapters = globalThis.TokenBarAdapters;
  const LiveQuota = globalThis.TokenBarLiveQuota;

  if (!Defaults || !Core || !I18n || !Adapters) return;

  const platform = Core.detectPlatformFromHost(window.location.hostname);
  if (!platform) return;

  const platformMeta = Defaults.PLATFORMS[platform];
  const { STORAGE_KEYS, HANDOFF_BUDGETS, PLATFORM_ORDER } = Defaults;

  let state = {
    settings: Core.mergeSettings(Defaults.DEFAULT_SETTINGS, {}),
    usageEvents: [],
    archive: [],
    liveQuota: null,
    liveQuotaDiag: "",
    liveQuotaInFlight: false,
    turns: [],
    contextTokens: 0,
    draftTokens: 0,
    paletteOpen: false,
    lastPaletteToggleTs: 0,
    lastUrl: window.location.href,
    lastLoggedSendTs: 0,
    lastArchiveHash: "",
    handoffBudget: "balanced"
  };

  let hostEl = null;
  let shadow = null;
  let pillEl = null;
  let backdropEl = null;
  let paletteQuotaStripEl = null;
  let handoffBannerEl = null;
  let toastTimer = null;
  let scanTimer = null;
  let archiveTimer = null;
  let liveRefreshTimer = null;

  function tr(key, vars) {
    return I18n.t(state.settings.language, key, vars);
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function renderHighlightedText(container, snippet, query) {
    const q = String(query || "").trim();
    if (!q) {
      container.textContent = snippet;
      return;
    }
    const firstTerm = q.split(/\s+/).filter(Boolean)[0];
    if (!firstTerm) {
      container.textContent = snippet;
      return;
    }
    const lower = snippet.toLowerCase();
    const target = firstTerm.toLowerCase();
    let cursor = 0;
    while (cursor < snippet.length) {
      const idx = lower.indexOf(target, cursor);
      if (idx === -1) {
        container.appendChild(document.createTextNode(snippet.slice(cursor)));
        break;
      }
      if (idx > cursor) {
        container.appendChild(document.createTextNode(snippet.slice(cursor, idx)));
      }
      const mark = document.createElement("mark");
      mark.textContent = snippet.slice(idx, idx + firstTerm.length);
      container.appendChild(mark);
      cursor = idx + firstTerm.length;
    }
  }

  async function loadStorage() {
    const data = await chrome.storage.local.get([
      STORAGE_KEYS.settings,
      STORAGE_KEYS.usageEvents,
      STORAGE_KEYS.archive,
      STORAGE_KEYS.pendingHandoff,
      STORAGE_KEYS.liveQuota
    ]);
    state.settings = Core.mergeSettings(Defaults.DEFAULT_SETTINGS, data[STORAGE_KEYS.settings]);
    state.handoffBudget = state.settings.handoffBudget || "balanced";
    state.usageEvents = Core.pruneUsageEvents(data[STORAGE_KEYS.usageEvents] || [], Date.now());
    state.archive = Array.isArray(data[STORAGE_KEYS.archive]) ? data[STORAGE_KEYS.archive] : [];
    const liveMap = data[STORAGE_KEYS.liveQuota];
    state.liveQuota = liveMap && typeof liveMap === "object" ? (liveMap[platform] || null) : null;

    const pending = data[STORAGE_KEYS.pendingHandoff];
    if (pending && pending.targetPlatform === platform && Date.now() - (pending.createdAt || 0) < 5 * 60000) {
      showHandoffBanner(pending);
    }
  }

  async function refreshLiveQuota(force = false) {
    if (!LiveQuota || !state.settings.enableLiveQuota) return false;
    if (state.liveQuotaInFlight) return false;
    if (!force && document.visibilityState !== "visible") return false;

    state.liveQuotaInFlight = true;
    try {
      const result = await LiveQuota.fetchLiveQuota(
        platform,
        state.settings.warnAtPct,
        state.settings.criticalAtPct
      );
      const snap = result && result.snapshot ? result.snapshot : null;
      state.liveQuotaDiag = result && result.diag ? String(result.diag) : "unknown";
      if (snap) {
        state.liveQuota = snap;
        const data = await chrome.storage.local.get(STORAGE_KEYS.liveQuota);
        const existing = data[STORAGE_KEYS.liveQuota] && typeof data[STORAGE_KEYS.liveQuota] === "object"
          ? data[STORAGE_KEYS.liveQuota]
          : {};
        await chrome.storage.local.set({
          [STORAGE_KEYS.liveQuota]: {
            ...existing,
            [platform]: snap
          }
        });
        chrome.runtime.sendMessage({ type: "TB_REFRESH_BADGE" }).catch(() => {});
        renderPill();
        if (state.paletteOpen && paletteQuotaStripEl) renderPaletteQuotaStrip(paletteQuotaStripEl);
        return true;
      }
      renderPill();
      if (state.paletteOpen && paletteQuotaStripEl) renderPaletteQuotaStrip(paletteQuotaStripEl);
      return false;
    } finally {
      state.liveQuotaInFlight = false;
    }
  }

  async function initShadowDom() {
    if (hostEl) return;
    hostEl = document.createElement("div");
    hostEl.id = "tokenbar-root";
    hostEl.setAttribute("data-tokenbar-ignore", "true");
    shadow = hostEl.attachShadow({ mode: "open" });

    try {
      const cssUrl = chrome.runtime.getURL("src/content/hud.css");
      const cssText = await fetch(cssUrl).then((r) => r.text());
      const style = document.createElement("style");
      style.textContent = cssText;
      shadow.appendChild(style);
    } catch {
      // Safe fallback minimal style if extension reloaded
      const style = document.createElement("style");
      style.textContent = ":host{all:initial;font-family:sans-serif;} .tb-pill{position:fixed;top:12px;right:16px;z-index:2147483640;background:#0f151e;color:#e6edf3;padding:6px 10px;border-radius:999px;cursor:pointer;}";
      shadow.appendChild(style);
    }

    document.documentElement.appendChild(hostEl);
  }

  function showToast(msg) {
    if (!shadow) return;
    const prev = shadow.querySelector(".tb-toast");
    if (prev) prev.remove();
    const toast = el("div", "tb-toast", msg);
    shadow.appendChild(toast);
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.remove(), 3200);
  }

  function getStatuses() {
    const now = Date.now();
    const pCfg = state.settings.platforms[platform];
    const ctx = Core.computeContextStatus(
      state.contextTokens + state.draftTokens,
      pCfg.contextLimit,
      state.settings.warnAtPct,
      state.settings.criticalAtPct
    );
    const quota = Core.computeWindowUsage(
      state.usageEvents,
      platform,
      now,
      pCfg.windowHours,
      pCfg.windowMessageCap,
      state.settings.warnAtPct,
      state.settings.criticalAtPct
    );
    const liveFresh = Core.isLiveQuotaFresh(state.liveQuota, now);
    const livePrimary = liveFresh ? Core.pickPrimaryLiveWindow(state.liveQuota) : null;
    const liveWorst = liveFresh ? Core.pickWorstLiveWindow(state.liveQuota) : null;
    const effectiveQuotaLevel = liveWorst
      ? Core.quotaLevelFromPct(liveWorst.pct, state.settings.warnAtPct, state.settings.criticalAtPct)
      : quota.level;

    const levelRank = { ok: 0, warn: 1, critical: 2 };
    const overallLevel = levelRank[ctx.level] >= levelRank[effectiveQuotaLevel] ? ctx.level : effectiveQuotaLevel;
    return { ctx, quota, liveFresh, livePrimary, liveWorst, overallLevel };
  }

  function buildPillTooltip(ctx, quota, liveFresh) {
    if (liveFresh && state.liveQuota) {
      const parts = state.liveQuota.windows.map((w) => {
        const rem = w.resetsAtMs ? ` (${Core.formatCountdownLive(w.resetsAtMs - Date.now())})` : "";
        return `${w.label}: ${w.pct}%${rem}`;
      });
      return `${tr("appName")} [${tr("liveBadge")}] — ${parts.join(" · ")} | ~${Core.formatCompactNumber(ctx.tokens)} ${tr("contextShort")}`;
    }
    return `${tr("appName")} [${tr("estBadge")}] (${tr("shortcutHint")}) — ${quota.usedMessages}/${quota.cap} ${tr("msgsShort")} | ${tr("localOnlyBadge")}`;
  }

  function renderPill() {
    if (!shadow) return;
    if (!state.settings.showHud) {
      if (pillEl) {
        pillEl.remove();
        pillEl = null;
      }
      return;
    }

    const { ctx, quota, liveFresh, livePrimary, overallLevel } = getStatuses();
    if (!pillEl) {
      pillEl = el("div", "tb-pill");
      pillEl.setAttribute("role", "button");
      pillEl.setAttribute("tabindex", "0");
      pillEl.addEventListener("click", (e) => {
        if (e.target && e.target.closest(".tb-pill-action")) return;
        openPalette();
      });
      pillEl.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openPalette();
        }
      });
      shadow.appendChild(pillEl);
    }

    pillEl.title = buildPillTooltip(ctx, quota, liveFresh);
    pillEl.className = `tb-pill${overallLevel === "warn" ? " tb-warn" : overallLevel === "critical" ? " tb-critical" : ""}`;
    pillEl.textContent = "";

    pillEl.appendChild(el("span", "tb-dot"));

    if (liveFresh && livePrimary) {
      pillEl.appendChild(el("span", "tb-live-tag", tr("liveBadge")));
      const liveMetric = el("span", "tb-metric");
      liveMetric.appendChild(document.createTextNode(`${livePrimary.pct}%`));
      liveMetric.appendChild(el("span", "tb-metric-sub", ` ${livePrimary.label}`));
      pillEl.appendChild(liveMetric);

      if (livePrimary.resetsAtMs) {
        const remMs = livePrimary.resetsAtMs - Date.now();
        pillEl.appendChild(el("span", "tb-sep"));
        const cdMetric = el("span", "tb-metric");
        cdMetric.appendChild(
          el("span", "tb-metric-sub", remMs > 0 ? `↺ ${Core.formatCountdownLive(remMs)}` : tr("liveQuotaResetNow"))
        );
        pillEl.appendChild(cdMetric);
      }
    } else {
      const quotaMetric = el("span", "tb-metric");
      quotaMetric.appendChild(document.createTextNode(`${quota.usedMessages}/${quota.cap}`));
      quotaMetric.appendChild(el("span", "tb-metric-sub", ` ${tr("msgsShort")}`));
      pillEl.appendChild(quotaMetric);
    }

    pillEl.appendChild(el("span", "tb-sep"));

    const ctxMetric = el("span", "tb-metric");
    ctxMetric.appendChild(document.createTextNode(`~${Core.formatCompactNumber(ctx.tokens)}`));
    ctxMetric.appendChild(el("span", "tb-metric-sub", ` ${ctx.pct}%`));
    pillEl.appendChild(ctxMetric);

    if (state.draftTokens > 0) {
      pillEl.appendChild(el("span", "tb-sep"));
      const dMetric = el("span", "tb-metric");
      dMetric.appendChild(document.createTextNode(`+${Core.formatCompactNumber(state.draftTokens)}`));
      pillEl.appendChild(el("span", "tb-metric-sub", ` ${tr("draftShort")}`));
      pillEl.appendChild(dMetric);
    }

    pillEl.appendChild(el("span", "tb-kbd", tr("shortcutHint")));

    const copyBtn = el("button", "tb-pill-action", "⇩");
    copyBtn.type = "button";
    copyBtn.title = tr("actionExportMd");
    copyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      exportMarkdownFile();
    });
    pillEl.appendChild(copyBtn);
  }

  function renderPaletteQuotaStrip(container) {
    container.textContent = "";
    const now = Date.now();
    const { quota, liveFresh } = getStatuses();

    const head = el("div", "tb-quota-strip-head");
    const titleWrap = el("div", "tb-quota-strip-title");
    titleWrap.appendChild(el("span", "", `${platformMeta.label} · ${tr("liveQuotaTitle")}`));
    titleWrap.appendChild(el("span", liveFresh ? "tb-live-tag" : "tb-est-tag", liveFresh ? tr("liveBadge") : tr("estBadge")));
    if (liveFresh && state.liveQuota && state.liveQuota.fetchedAt) {
      titleWrap.appendChild(
        el("span", "tb-quota-reset", tr("liveQuotaUpdated", { time: Core.formatRelativeAge(now - state.liveQuota.fetchedAt) }))
      );
    }
    head.appendChild(titleWrap);

    const refBtn = el("button", "tb-mini-refresh", state.liveQuotaInFlight ? tr("liveQuotaRefreshing") : tr("liveQuotaRefresh"));
    refBtn.type = "button";
    refBtn.disabled = state.liveQuotaInFlight;
    refBtn.addEventListener("click", async () => {
      refBtn.textContent = tr("liveQuotaRefreshing");
      refBtn.disabled = true;
      await refreshLiveQuota(true);
      if (state.paletteOpen && paletteQuotaStripEl) renderPaletteQuotaStrip(paletteQuotaStripEl);
    });
    head.appendChild(refBtn);
    container.appendChild(head);

    if (liveFresh && state.liveQuota) {
      const grid = el("div", "tb-quota-grid");
      for (const w of state.liveQuota.windows) {
        const lvl = Core.quotaLevelFromPct(w.pct, state.settings.warnAtPct, state.settings.criticalAtPct);
        const card = el("div", "tb-quota-card");
        const top = el("div", "tb-quota-card-top");
        top.appendChild(el("span", "", w.label));
        top.appendChild(el("span", "", `${w.pct}%`));
        card.appendChild(top);

        const track = el("div", "tb-quota-track");
        const fill = el("div", `tb-quota-fill${lvl === "warn" ? " warn" : lvl === "critical" ? " critical" : ""}`);
        fill.style.width = `${Math.min(100, w.pct)}%`;
        track.appendChild(fill);
        card.appendChild(track);

        const remText = w.resetsAtMs
          ? (w.resetsAtMs > now
              ? tr("liveQuotaResetIn", { time: Core.formatCountdownLive(w.resetsAtMs - now) })
              : tr("liveQuotaResetNow"))
          : `${100 - w.pct}% left`;
        card.appendChild(el("div", "tb-quota-reset", remText));
        grid.appendChild(card);
      }
      container.appendChild(grid);
    } else {
      const diagSuffix = state.liveQuotaDiag && state.liveQuotaDiag !== "ok"
        ? ` [${state.liveQuotaDiag}]`
        : "";
      const note = el(
        "div",
        "tb-quota-reset",
        `${tr("windowLabel", { hours: quota.windowHours })}: ${quota.usedMessages}/${quota.cap} ${tr("msgsShort")} (${quota.pct}%) · ${tr("liveQuotaUnavailable")}${diagSuffix}`
      );
      container.appendChild(note);
    }
  }

  function showHandoffBanner(pending) {
    if (!shadow || handoffBannerEl) return;
    handoffBannerEl = el("div", "tb-handoff-banner");
    const title = el(
      "div",
      "tb-handoff-title",
      tr("handoffBannerTitle", {
        source: pending.sourceLabel || pending.sourcePlatform || "AI",
        tokens: Core.formatCompactNumber(pending.estimatedTokens || Core.estimateTokens(pending.text))
      })
    );
    handoffBannerEl.appendChild(title);

    const actions = el("div", "tb-handoff-actions");
    const pasteBtn = el("button", "tb-btn-primary", tr("handoffBannerPaste"));
    pasteBtn.type = "button";
    pasteBtn.addEventListener("click", async () => {
      const ok = Adapters.insertIntoComposer(platform, pending.text || "");
      await chrome.storage.local.remove(STORAGE_KEYS.pendingHandoff);
      if (handoffBannerEl) {
        handoffBannerEl.remove();
        handoffBannerEl = null;
      }
      showToast(ok ? tr("toastPasted") : tr("toastPasteManual"));
    });

    const dismissBtn = el("button", "tb-btn-ghost", tr("handoffBannerDismiss"));
    dismissBtn.type = "button";
    dismissBtn.addEventListener("click", async () => {
      await chrome.storage.local.remove(STORAGE_KEYS.pendingHandoff);
      if (handoffBannerEl) {
        handoffBannerEl.remove();
        handoffBannerEl = null;
      }
    });

    actions.appendChild(pasteBtn);
    actions.appendChild(dismissBtn);
    handoffBannerEl.appendChild(actions);
    shadow.appendChild(handoffBannerEl);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    }
  }

  function currentMeta(extra = {}) {
    return {
      title: Adapters.getTitle(platform),
      platform,
      sourceLabel: platformMeta.label,
      url: window.location.href,
      ...extra
    };
  }

  function refreshThread(forceArchive = false) {
    if (window.location.href !== state.lastUrl) {
      state.lastUrl = window.location.href;
      state.lastArchiveHash = "";
    }
    state.turns = Adapters.scrapeThread(platform);
    const totalText = state.turns.map((t) => t.content).join("\n\n");
    state.contextTokens = Core.estimateTokens(totalText);
    state.draftTokens = Core.estimateTokens(Adapters.readComposerText(platform));
    renderPill();

    if (state.settings.autoArchive && state.turns.length > 0) {
      const signature = `${window.location.href}|${state.turns.length}|${totalText.length}`;
      if (forceArchive || signature !== state.lastArchiveHash) {
        state.lastArchiveHash = signature;
        scheduleArchiveSave();
      }
    }
  }

  function scheduleArchiveSave() {
    if (archiveTimer) clearTimeout(archiveTimer);
    archiveTimer = setTimeout(async () => {
      if (!state.settings.autoArchive || state.turns.length === 0) return;
      const entry = {
        id: Core.extractConversationId(window.location.href, platform),
        platform,
        url: window.location.href,
        title: Adapters.getTitle(platform),
        turns: state.turns.map((t) => ({ role: t.role, content: t.content })),
        updatedAt: Date.now()
      };
      const data = await chrome.storage.local.get(STORAGE_KEYS.archive);
      const next = Core.mergeArchive(data[STORAGE_KEYS.archive] || [], entry, state.settings.maxArchivedThreads);
      state.archive = next;
      await chrome.storage.local.set({ [STORAGE_KEYS.archive]: next });
    }, 1500);
  }

  async function logSentMessage(estimatedMsgTokens) {
    const now = Date.now();
    // Guard against Enter + click double-firing on the same send
    if (now - state.lastLoggedSendTs < 1200) return;
    state.lastLoggedSendTs = now;

    const event = {
      platform,
      ts: now,
      tokens: Math.max(1, Number(estimatedMsgTokens) || 10)
    };
    const data = await chrome.storage.local.get(STORAGE_KEYS.usageEvents);
    const next = Core.pruneUsageEvents([...(data[STORAGE_KEYS.usageEvents] || []), event], now);
    state.usageEvents = next;
    await chrome.storage.local.set({ [STORAGE_KEYS.usageEvents]: next });
    chrome.runtime.sendMessage({ type: "TB_REFRESH_BADGE" }).catch(() => {});
    renderPill();

    // Re-fetch live server usage ~4s after message send so the % updates automatically
    if (liveRefreshTimer) clearTimeout(liveRefreshTimer);
    liveRefreshTimer = setTimeout(() => refreshLiveQuota(true), 4000);
  }

  async function exportMarkdownFile() {
    refreshThread();
    if (state.turns.length === 0) {
      showToast(tr("toastEmptyThread"));
      return;
    }
    const meta = currentMeta();
    const md = Core.buildMarkdownFromTurns(state.turns, meta);
    const filename = `${Core.slugify(meta.title)}-${platform}.md`;
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(tr("toastDownloadedMd"));
  }

  async function copyMarkdown() {
    refreshThread();
    if (state.turns.length === 0) {
      showToast(tr("toastEmptyThread"));
      return;
    }
    const md = Core.buildMarkdownFromTurns(state.turns, currentMeta());
    await copyText(md);
    showToast(tr("toastCopiedMd"));
  }

  async function doHandoff(targetPlatform) {
    refreshThread();
    if (state.turns.length === 0) {
      showToast(tr("toastEmptyThread"));
      return;
    }
    const budget = HANDOFF_BUDGETS[state.handoffBudget] || HANDOFF_BUDGETS.balanced;
    const targetMeta = targetPlatform ? Defaults.PLATFORMS[targetPlatform] : null;
    const packet = Core.buildHandoffPacket(
      state.turns,
      currentMeta({ targetLabel: targetMeta ? targetMeta.label : "Next AI" }),
      budget
    );
    await copyText(packet.text);

    if (!targetMeta) {
      showToast(tr("toastCopiedHandoff", { tokens: Core.formatCompactNumber(packet.estimatedTokens) }));
      closePalette();
      return;
    }

    await chrome.storage.local.set({
      [STORAGE_KEYS.pendingHandoff]: {
        targetPlatform: targetMeta.id,
        sourcePlatform: platform,
        sourceLabel: platformMeta.label,
        text: packet.text,
        estimatedTokens: packet.estimatedTokens,
        createdAt: Date.now()
      }
    });

    showToast(tr("toastOpeningTarget", { platform: targetMeta.label }));
    closePalette();
    chrome.runtime.sendMessage({ type: "TB_OPEN_URL", url: targetMeta.newChatUrl }).catch(() => {
      window.open(targetMeta.newChatUrl, "_blank", "noopener,noreferrer");
    });
  }

  function closePalette() {
    state.paletteOpen = false;
    paletteQuotaStripEl = null;
    if (backdropEl) {
      backdropEl.remove();
      backdropEl = null;
    }
  }

  function renderPaletteResults(container, query) {
    container.textContent = "";
    const q = String(query || "").trim();

    if (!q) {
      container.appendChild(el("div", "tb-section-label", tr("sectionActions")));
      const actions = [
        { title: tr("actionExportMd"), tag: ".md", fn: () => { closePalette(); exportMarkdownFile(); } },
        { title: tr("actionCopyMd"), tag: "Ctrl+C", fn: () => { closePalette(); copyMarkdown(); } },
        ...PLATFORM_ORDER
          .filter((pid) => pid !== platform)
          .map((pid) => ({
            title: tr(`actionHandoff${pid.charAt(0).toUpperCase() + pid.slice(1)}`),
            tag: Defaults.PLATFORMS[pid].label,
            fn: () => doHandoff(pid)
          })),
        { title: tr("actionCopyHandoff"), tag: "Prompt", fn: () => doHandoff(null) },
        {
          title: tr("actionRescan"),
          tag: `${state.turns.length} ${tr("msgsShort")}`,
          fn: () => {
            refreshThread(true);
            showToast(tr("toastRescanned", { count: state.turns.length, tokens: Core.formatCompactNumber(state.contextTokens) }));
            closePalette();
          }
        }
      ];

      if (platform === "claude" && platformMeta.usageUrl) {
        actions.push({
          title: tr("actionOpenUsage"),
          tag: "Official",
          fn: () => {
            closePalette();
            chrome.runtime.sendMessage({ type: "TB_OPEN_URL", url: platformMeta.usageUrl }).catch(() => {
              window.open(platformMeta.usageUrl, "_blank", "noopener,noreferrer");
            });
          }
        });
      }

      actions.push({
        title: tr("actionHideHud"),
        tag: "HUD",
        fn: async () => {
          state.settings.showHud = false;
          await chrome.storage.local.set({ [STORAGE_KEYS.settings]: state.settings });
          renderPill();
          showToast(tr("actionShowHudHint"));
          closePalette();
        }
      });

      for (const act of actions) {
        const btn = el("button", "tb-item");
        btn.type = "button";
        const main = el("div", "tb-item-main");
        main.appendChild(el("div", "tb-item-title", act.title));
        btn.appendChild(main);
        btn.appendChild(el("span", "tb-platform-tag", act.tag));
        btn.addEventListener("click", act.fn);
        container.appendChild(btn);
      }
      return;
    }

    // Current chat search
    const currentMatches = Core.searchMessages(state.turns, q, 20);
    container.appendChild(el("div", "tb-section-label", `${tr("sectionCurrentChat")} (${currentMatches.length})`));
    if (currentMatches.length === 0) {
      container.appendChild(el("div", "tb-empty", tr("noMatches")));
    } else {
      for (const match of currentMatches) {
        const btn = el("button", "tb-item");
        btn.type = "button";
        const main = el("div", "tb-item-main");
        const titleRow = el("div", "tb-item-title");
        titleRow.appendChild(el("span", `tb-role-tag ${match.role === "user" ? "tb-role-user" : "tb-role-assistant"}`, match.role === "user" ? tr("you") : tr("assistant")));
        titleRow.appendChild(el("span", "", `#${match.index + 1}`));
        const snip = el("div", "tb-item-snippet");
        renderHighlightedText(snip, match.snippet, q);
        main.appendChild(titleRow);
        main.appendChild(snip);
        btn.appendChild(main);
        btn.addEventListener("click", () => {
          const turn = state.turns[match.index];
          closePalette();
          if (turn && turn.element) Adapters.highlightAndScrollTo(turn.element);
        });
        container.appendChild(btn);
      }
    }

    // Cross-platform archive search
    const archiveMatches = Core.searchArchive(state.archive, q, "all", 12);
    container.appendChild(el("div", "tb-section-label", `${tr("sectionAllChats")} (${archiveMatches.length})`));
    if (archiveMatches.length === 0) {
      container.appendChild(el("div", "tb-empty", state.archive.length === 0 ? tr("noArchive") : tr("noMatches")));
    } else {
      for (const item of archiveMatches) {
        const btn = el("button", "tb-item");
        btn.type = "button";
        const main = el("div", "tb-item-main");
        main.appendChild(el("div", "tb-item-title", item.title));
        const snip = el("div", "tb-item-snippet");
        renderHighlightedText(snip, item.snippet || "", q);
        main.appendChild(snip);
        btn.appendChild(main);
        btn.appendChild(el("span", "tb-platform-tag", Defaults.PLATFORMS[item.platform]?.label || item.platform));
        btn.addEventListener("click", () => {
          const target = Core.safeUrl(item.url);
          closePalette();
          if (target) {
            chrome.runtime.sendMessage({ type: "TB_OPEN_URL", url: target }).catch(() => {
              window.open(target, "_blank", "noopener,noreferrer");
            });
          }
        });
        container.appendChild(btn);
      }
    }
  }

  function openPalette() {
    if (!shadow) return;
    // Guard against Chrome command + keydown listener double-firing Alt+K
    const now = Date.now();
    if (now - state.lastPaletteToggleTs < 350) return;
    state.lastPaletteToggleTs = now;

    if (state.paletteOpen) {
      closePalette();
      return;
    }
    refreshThread();
    state.paletteOpen = true;

    backdropEl = el("div", "tb-backdrop");
    backdropEl.addEventListener("click", (e) => {
      if (e.target === backdropEl) closePalette();
    });

    const modal = el("div", "tb-modal");
    const { ctx, quota } = getStatuses();

    if (ctx.level !== "ok") {
      modal.appendChild(
        el("div", `tb-warning-bar${ctx.level === "critical" ? " critical" : ""}`, tr("warnHighContext", { pct: ctx.pct }))
      );
    } else if (quota.level !== "ok") {
      modal.appendChild(
        el(
          "div",
          `tb-warning-bar${quota.level === "critical" ? " critical" : ""}`,
          tr("warnHighQuota", {
            used: quota.usedMessages,
            cap: quota.cap,
            pct: quota.pct,
            reset: Core.formatCountdown(quota.resetInMs)
          })
        )
      );
    }

    const searchRow = el("div", "tb-search-row");
    const input = el("input", "tb-search-input");
    input.type = "text";
    input.placeholder = tr("searchPlaceholder");
    searchRow.appendChild(input);
    searchRow.appendChild(el("span", "tb-badge-local", tr("localOnlyBadge")));
    modal.appendChild(searchRow);

    paletteQuotaStripEl = el("div", "tb-quota-strip");
    renderPaletteQuotaStrip(paletteQuotaStripEl);
    modal.appendChild(paletteQuotaStripEl);

    const budgetRow = el("div", "tb-budget-row");
    budgetRow.appendChild(el("span", "", `${tr("budgetLabel")}:`));
    const budgets = [
      { id: "short", label: tr("budgetShort") },
      { id: "balanced", label: tr("budgetBalanced") },
      { id: "full", label: tr("budgetFull") }
    ];
    for (const b of budgets) {
      const chip = el("button", `tb-budget-chip${state.handoffBudget === b.id ? " active" : ""}`, b.label);
      chip.type = "button";
      chip.addEventListener("click", () => {
        state.handoffBudget = b.id;
        budgetRow.querySelectorAll(".tb-budget-chip").forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
      });
      budgetRow.appendChild(chip);
    }
    modal.appendChild(budgetRow);

    const resultsEl = el("div", "tb-results");
    renderPaletteResults(resultsEl, "");
    modal.appendChild(resultsEl);

    const footer = el("div", "tb-footer");
    footer.appendChild(
      el(
        "span",
        "",
        `${platformMeta.label} · ~${Core.formatCompactNumber(ctx.tokens)} / ${Core.formatCompactNumber(ctx.limit)} (${tr("estLabel")}) · ${quota.usedMessages}/${quota.cap} ${tr("msgsShort")}`
      )
    );
    footer.appendChild(el("span", "", tr("escHint")));
    modal.appendChild(footer);

    input.addEventListener("input", () => {
      renderPaletteResults(resultsEl, input.value);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closePalette();
      }
    });

    backdropEl.appendChild(modal);
    shadow.appendChild(backdropEl);
    setTimeout(() => input.focus(), 10);
  }

  function bindGlobalListeners() {
    // Keyboard shortcuts: Alt+K or Ctrl+Shift+K
    document.addEventListener(
      "keydown",
      (e) => {
        if ((e.altKey && e.key.toLowerCase() === "k") || (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "k")) {
          e.preventDefault();
          openPalette();
          return;
        }
        if (e.key === "Escape" && state.paletteOpen) {
          e.preventDefault();
          closePalette();
          return;
        }
        // Detect message submission via Enter (without Shift) inside composer
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
          const composer = Adapters.getComposerElement(platform);
          if (composer && (e.target === composer || composer.contains(e.target))) {
            const text = Adapters.readComposerText(platform).trim();
            if (text.length > 0) {
              logSentMessage(Core.estimateTokens(text));
            }
          }
        }
      },
      true
    );

    // Detect message submission via Send button click
    document.addEventListener(
      "click",
      (e) => {
        if (Adapters.isSendButton(e.target, platform)) {
          const text = Adapters.readComposerText(platform).trim();
          if (text.length > 0) {
            logSentMessage(Core.estimateTokens(text));
          }
        }
      },
      true
    );

    // Live draft token counter updates (lightweight, debounced)
    document.addEventListener(
      "input",
      () => {
        if (scanTimer) clearTimeout(scanTimer);
        scanTimer = setTimeout(() => {
          state.draftTokens = Core.estimateTokens(Adapters.readComposerText(platform));
          renderPill();
        }, 250);
      },
      true
    );

    // Respond to toolbar command or popup updates
    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg || typeof msg !== "object") return;
      if (msg.type === "TB_OPEN_PALETTE") {
        openPalette();
      } else if (msg.type === "TB_SETTINGS_UPDATED") {
        loadStorage().then(() => renderPill());
      } else if (msg.type === "TB_REFRESH_LIVE_QUOTA") {
        refreshLiveQuota(true);
      }
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes[STORAGE_KEYS.settings]) {
        state.settings = Core.mergeSettings(Defaults.DEFAULT_SETTINGS, changes[STORAGE_KEYS.settings].newValue);
        state.handoffBudget = state.settings.handoffBudget || state.handoffBudget;
        renderPill();
      }
      if (changes[STORAGE_KEYS.usageEvents]) {
        state.usageEvents = Core.pruneUsageEvents(changes[STORAGE_KEYS.usageEvents].newValue || [], Date.now());
        renderPill();
      }
      if (changes[STORAGE_KEYS.liveQuota]) {
        const map = changes[STORAGE_KEYS.liveQuota].newValue;
        state.liveQuota = map && typeof map === "object" ? (map[platform] || null) : null;
        renderPill();
        if (state.paletteOpen && paletteQuotaStripEl) renderPaletteQuotaStrip(paletteQuotaStripEl);
      }
      if (changes[STORAGE_KEYS.archive]) {
        state.archive = Array.isArray(changes[STORAGE_KEYS.archive].newValue) ? changes[STORAGE_KEYS.archive].newValue : [];
      }
    });

    // Periodic lightweight thread re-scan (handles streaming responses & SPA navigation)
    setInterval(() => refreshThread(false), 3000);
    // Real-time countdown tick (every second while tab is visible & live data exists)
    setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (Core.isLiveQuotaFresh(state.liveQuota, Date.now())) {
        renderPill();
        if (state.paletteOpen && paletteQuotaStripEl) renderPaletteQuotaStrip(paletteQuotaStripEl);
      }
    }, 1000);
    // Poll live server quota every 60 seconds while tab is active
    setInterval(() => refreshLiveQuota(false), 60000);
  }

  async function boot() {
    await initShadowDom();
    await loadStorage();
    bindGlobalListeners();
    refreshThread(false);
    refreshLiveQuota(true);
  }

  boot();
})();
