(function () {
  "use strict";

  const Defaults = globalThis.TokenBarDefaults;
  const Core = globalThis.TokenBarCore;
  const I18n = globalThis.TokenBarI18n;
  const Adapters = globalThis.TokenBarAdapters;
  const LiveQuota = globalThis.TokenBarLiveQuota;
  const Zip = globalThis.TokenBarZip;

  if (!Defaults || !Core || !I18n || !Adapters) return;

  const platform = Core.detectPlatformFromHost(window.location.hostname);
  if (!platform) return;

  const platformMeta = Defaults.PLATFORMS[platform];
  const { STORAGE_KEYS, HANDOFF_BUDGETS, PLATFORM_ORDER } = Defaults;
  const SVG_NS = "http://www.w3.org/2000/svg";

  // Crisp stroke-based inline SVG icon paths (zero external dependencies)
  const ICON_PATHS = {
    search: ["M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z", "m21 21-4.35-4.35"],
    download: ["M12 3v12", "m7 10 5 5 5-5", "M5 21h14"],
    copy: ["M9 9h10v10H9z", "M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"],
    send: ["m22 2-7 20-4-9-9-4Z", "M22 2 11 13"],
    refresh: ["M21 12a9 9 0 1 1-2.64-6.36", "M21 3v6h-6"],
    external: ["M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6", "M15 3h6v6", "M10 14 21 3"],
    eyeOff: ["M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94", "M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19", "m1 1 22 22"],
    sun: ["M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z", "M12 2v2", "M12 20v2", "m4.93 4.93 1.41 1.41", "m17.66 17.66 1.41 1.41", "M2 12h2", "M20 12h2", "m6.34 17.66-1.41 1.41", "m19.07 4.93-1.41 1.41"],
    moon: ["M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"],
    monitor: ["M2 5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5Z", "M8 21h8", "M12 17v4"],
    sparkles: ["M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z"],
    archive: ["M21 8v13H3V8", "M1 3h22v5H1z", "M10 12h4"]
  };

  let state = {
    settings: Core.mergeSettings(Defaults.DEFAULT_SETTINGS, {}),
    usageEvents: [],
    archive: [],
    snippets: Defaults.DEFAULT_SNIPPETS.slice(),
    liveQuota: null,
    liveQuotaDiag: "",
    liveQuotaInFlight: false,
    turns: [],
    contextTokens: 0,
    draftTokens: 0,
    paletteOpen: false,
    outlineOpen: false,
    snippetQuery: null,
    snippetActiveIdx: 0,
    lastPaletteToggleTs: 0,
    lastUrl: window.location.href,
    lastLoggedSendTs: 0,
    lastArchiveHash: "",
    handoffBudget: "balanced",
    selectedIdx: 0,
    navItems: []
  };

  let hostEl = null;
  let shadow = null;
  let pillEl = null;
  let outlineEl = null;
  let snippetPopEl = null;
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

  function svgIcon(name, small = false) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.9");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("class", small ? "tb-ico tb-ico-sm" : "tb-ico");
    const paths = ICON_PATHS[name] || [];
    for (const d of paths) {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    }
    return svg;
  }

  function applyTheme() {
    if (!hostEl) return;
    hostEl.setAttribute("data-theme", state.settings.theme || "system");
  }

  function renderHighlightedText(container, snippet, query) {
    const q = String(query || "").trim();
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
      if (idx > cursor) container.appendChild(document.createTextNode(snippet.slice(cursor, idx)));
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
      STORAGE_KEYS.liveQuota,
      STORAGE_KEYS.snippets
    ]);
    state.settings = Core.mergeSettings(Defaults.DEFAULT_SETTINGS, data[STORAGE_KEYS.settings]);
    state.handoffBudget = state.settings.handoffBudget || "balanced";
    state.usageEvents = Core.pruneUsageEvents(data[STORAGE_KEYS.usageEvents] || [], Date.now());
    state.archive = Array.isArray(data[STORAGE_KEYS.archive]) ? data[STORAGE_KEYS.archive] : [];
    state.snippets = Array.isArray(data[STORAGE_KEYS.snippets])
      ? data[STORAGE_KEYS.snippets].map(Core.sanitizeSnippet).filter(Boolean)
      : Defaults.DEFAULT_SNIPPETS.slice();
    const liveMap = data[STORAGE_KEYS.liveQuota];
    state.liveQuota = liveMap && typeof liveMap === "object" ? (liveMap[platform] || null) : null;
    applyTheme();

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
      }
      renderPill();
      if (state.paletteOpen && paletteQuotaStripEl) renderPaletteQuotaStrip(paletteQuotaStripEl);
      return Boolean(snap);
    } finally {
      state.liveQuotaInFlight = false;
    }
  }

  async function initShadowDom() {
    if (hostEl) return;
    hostEl = document.createElement("div");
    hostEl.id = "tokenbar-root";
    hostEl.setAttribute("data-tokenbar-ignore", "true");
    hostEl.setAttribute("data-theme", state.settings.theme || "system");
    shadow = hostEl.attachShadow({ mode: "open" });

    try {
      const cssUrl = chrome.runtime.getURL("src/content/hud.css");
      const cssText = await fetch(cssUrl).then((r) => r.text());
      const style = document.createElement("style");
      style.textContent = cssText;
      shadow.appendChild(style);
    } catch {
      const style = document.createElement("style");
      style.textContent = ":host{all:initial;font-family:sans-serif;} .tb-pill{position:fixed;top:12px;right:16px;z-index:2147483640;background:#14171c;color:#eef1f5;padding:6px 10px;border-radius:999px;cursor:pointer;}";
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
    toastTimer = setTimeout(() => toast.remove(), 3000);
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
    return `${tr("appName")} (${tr("shortcutHint")}) — ${quota.usedMessages}/${quota.cap} ${tr("msgsShort")} · ~${Core.formatCompactNumber(ctx.tokens)} ${tr("contextShort")}`;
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

    const pctForBar = liveFresh && livePrimary ? livePrimary.pct : Math.max(ctx.pct, quota.pct);
    const meter = el("span", "tb-pill-meter");
    const meterFill = el("span", "tb-pill-meter-fill");
    meterFill.style.width = `${Math.min(100, pctForBar)}%`;
    meter.appendChild(meterFill);
    pillEl.appendChild(meter);

    if (liveFresh && livePrimary) {
      const m = el("span", "tb-metric");
      m.appendChild(document.createTextNode(`${livePrimary.pct}%`));
      m.appendChild(el("span", "tb-metric-sub", ` ${livePrimary.label}`));
      pillEl.appendChild(m);
      if (livePrimary.resetsAtMs) {
        const remMs = livePrimary.resetsAtMs - Date.now();
        pillEl.appendChild(el("span", "tb-sep"));
        const cd = el("span", "tb-metric-sub", remMs > 0 ? Core.formatCountdownLive(remMs) : tr("liveQuotaResetNow"));
        pillEl.appendChild(cd);
      }
    } else {
      const m = el("span", "tb-metric");
      m.appendChild(document.createTextNode(`${quota.usedMessages}/${quota.cap}`));
      m.appendChild(el("span", "tb-metric-sub", ` ${tr("msgsShort")}`));
      pillEl.appendChild(m);
      if (ctx.tokens > 0 || state.draftTokens > 0) {
        pillEl.appendChild(el("span", "tb-sep"));
        const cm = el("span", "tb-metric-sub", `~${Core.formatCompactNumber(ctx.tokens)}`);
        pillEl.appendChild(cm);
      }
    }

    const dlBtn = el("button", "tb-pill-action");
    dlBtn.type = "button";
    dlBtn.title = tr("actionExportMd");
    dlBtn.appendChild(svgIcon("download", true));
    dlBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      exportMarkdownFile();
    });
    pillEl.appendChild(dlBtn);
  }

  function renderPaletteQuotaStrip(container) {
    container.textContent = "";
    const now = Date.now();
    const { quota, liveFresh } = getStatuses();

    const head = el("div", "tb-quota-strip-head");
    const titleWrap = el("div", "tb-quota-strip-title");
    const dot = el("span", "tb-brand-dot");
    dot.style.background = platformMeta.accent;
    titleWrap.appendChild(dot);
    titleWrap.appendChild(el("span", "", platformMeta.label));
    titleWrap.appendChild(el("span", liveFresh ? "tb-live-tag" : "tb-est-tag", liveFresh ? tr("liveBadge") : tr("estBadge")));
    if (liveFresh && state.liveQuota && state.liveQuota.fetchedAt) {
      titleWrap.appendChild(
        el("span", "tb-quota-meta", tr("liveQuotaUpdated", { time: Core.formatRelativeAge(now - state.liveQuota.fetchedAt) }))
      );
    }
    head.appendChild(titleWrap);

    const refBtn = el("button", "tb-mini-refresh");
    refBtn.type = "button";
    refBtn.disabled = state.liveQuotaInFlight;
    if (platform === "claude" || platform === "chatgpt" || platform === "gemini") {
      refBtn.appendChild(svgIcon("refresh", true));
      refBtn.appendChild(document.createTextNode(state.liveQuotaInFlight ? tr("liveQuotaRefreshing") : tr("liveQuotaRefresh")));
      refBtn.addEventListener("click", async () => {
        refBtn.disabled = true;
        refBtn.lastChild.textContent = tr("liveQuotaRefreshing");
        await refreshLiveQuota(true);
        if (state.paletteOpen && paletteQuotaStripEl) renderPaletteQuotaStrip(paletteQuotaStripEl);
      });
      head.appendChild(refBtn);
    }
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
          : `${100 - w.pct}%`;
        card.appendChild(el("div", "tb-quota-reset", remText));
        grid.appendChild(card);
      }
      container.appendChild(grid);
    } else {
      const supportsLive = platform === "claude" || platform === "chatgpt" || platform === "gemini";
      const diagSuffix = supportsLive && state.liveQuotaDiag && state.liveQuotaDiag !== "ok" && state.liveQuotaDiag !== "local-only"
        ? ` · ${state.liveQuotaDiag}`
        : "";
      const note = el(
        "div",
        "tb-quota-reset",
        `${tr("windowLabel", { hours: quota.windowHours })}: ${quota.usedMessages}/${quota.cap} ${tr("msgsShort")} (${quota.pct}%)` +
          (supportsLive ? ` · ${tr("liveQuotaUnavailable")}${diagSuffix}` : ` · ${tr("localOnlyBadge")}`)
      );
      container.appendChild(note);
    }
  }

  function showHandoffBanner(pending) {
    if (!shadow || handoffBannerEl) return;
    handoffBannerEl = el("div", "tb-handoff-banner");
    const title = el("div", "tb-handoff-title");
    title.appendChild(svgIcon("send", true));
    title.appendChild(
      document.createTextNode(
        tr("handoffBannerTitle", {
          source: pending.sourceLabel || pending.sourcePlatform || "AI",
          tokens: Core.formatCompactNumber(pending.estimatedTokens || Core.estimateTokens(pending.text))
        })
      )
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

  function renderOutline() {
    if (!shadow) return;
    const items = Core.buildOutlineItems(state.turns);
    if (!state.settings.showOutline || items.length < 2) {
      if (outlineEl) {
        outlineEl.remove();
        outlineEl = null;
      }
      return;
    }

    if (!outlineEl) {
      outlineEl = el("div", "tb-outline-dock");
      shadow.appendChild(outlineEl);
    }
    outlineEl.className = `tb-outline-dock${state.outlineOpen ? " open" : ""}`;
    outlineEl.textContent = "";

    const panel = el("div", "tb-outline-panel");
    const head = el("div", "tb-outline-head");
    head.appendChild(el("span", "", tr("outlineTitle")));
    head.appendChild(el("span", "", `${items.length}`));
    panel.appendChild(head);

    const list = el("div", "tb-outline-list");
    for (const item of items) {
      const btn = el("button", "tb-outline-item");
      btn.type = "button";
      btn.title = item.full;
      btn.appendChild(el("span", "tb-outline-num", String(item.num)));
      btn.appendChild(el("span", "", item.label));
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        state.outlineOpen = false;
        outlineEl.classList.remove("open");
        const turn = state.turns[item.index];
        if (turn && turn.element) Adapters.highlightAndScrollTo(turn.element);
      });
      list.appendChild(btn);
    }
    panel.appendChild(list);
    outlineEl.appendChild(panel);

    const ticks = el("div", "tb-outline-ticks");
    ticks.title = `${tr("outlineTitle")} (${items.length})`;
    ticks.addEventListener("click", () => {
      state.outlineOpen = !state.outlineOpen;
      outlineEl.classList.toggle("open", state.outlineOpen);
    });
    const maxTicks = Math.min(items.length, 24);
    for (let i = 0; i < maxTicks; i++) {
      const tick = el("span", `tb-outline-tick${i === maxTicks - 1 ? " active" : ""}`);
      ticks.appendChild(tick);
    }
    outlineEl.appendChild(ticks);
  }

  function closeSnippetPop() {
    state.snippetQuery = null;
    if (snippetPopEl) {
      snippetPopEl.remove();
      snippetPopEl = null;
    }
  }

  function applySnippetSelection(snippet) {
    if (!snippet) return;
    const rawText = Adapters.readComposerText(platform);
    const active = Core.findActiveSnippetQuery(rawText, state.snippets);
    const nextText = active
      ? `${rawText.slice(0, active.tokenStart)}${snippet.content}`
      : snippet.content;
    Adapters.insertIntoComposer(platform, nextText);
    state.draftTokens = Core.estimateTokens(nextText);
    closeSnippetPop();
    renderPill();
  }

  function renderSnippetPopover() {
    if (!shadow) return;
    if (!state.settings.enableSnippets || state.paletteOpen) {
      closeSnippetPop();
      return;
    }
    const text = Adapters.readComposerText(platform);
    const active = Core.findActiveSnippetQuery(text, state.snippets);
    if (!active || active.matches.length === 0) {
      closeSnippetPop();
      return;
    }
    state.snippetQuery = active;
    if (state.snippetActiveIdx >= active.matches.length) state.snippetActiveIdx = 0;

    if (!snippetPopEl) {
      snippetPopEl = el("div", "tb-snippet-pop");
      shadow.appendChild(snippetPopEl);
    }
    snippetPopEl.textContent = "";
    active.matches.forEach((sn, idx) => {
      const row = el("button", `tb-snippet-row${idx === state.snippetActiveIdx ? " active" : ""}`);
      row.type = "button";
      row.appendChild(el("span", "tb-snippet-trig", `/${sn.trigger}`));
      const body = el("div", "tb-snippet-body");
      body.appendChild(el("div", "tb-snippet-title", sn.title));
      body.appendChild(el("div", "tb-snippet-preview", sn.content));
      row.appendChild(body);
      row.addEventListener("mousedown", (e) => {
        // Prevent composer blur before replacement fires
        e.preventDefault();
        applySnippetSelection(sn);
      });
      snippetPopEl.appendChild(row);
    });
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
    renderOutline();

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

    if (liveRefreshTimer) clearTimeout(liveRefreshTimer);
    liveRefreshTimer = setTimeout(() => refreshLiveQuota(true), 4000);
  }

  async function exportCodeZip() {
    refreshThread();
    if (!Zip) {
      showToast(tr("toastNoCodeBlocks"));
      return;
    }
    const blocks = Core.extractCodeBlocksFromTurns(state.turns);
    if (blocks.length === 0) {
      showToast(tr("toastNoCodeBlocks"));
      return;
    }
    const meta = currentMeta();
    const files = [
      { name: "README.md", content: Core.buildCodeZipManifest(blocks, meta) },
      ...blocks.map((b) => ({ name: b.name, content: b.content }))
    ];
    const zipBytes = Zip.buildZip(files);
    const filename = `${Core.slugify(meta.title)}-code-${platform}.zip`;
    const blob = new Blob([zipBytes], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(tr("toastDownloadedZip", { count: blocks.length }));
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

  async function cycleTheme() {
    const order = ["system", "light", "dark"];
    const nextIdx = (order.indexOf(state.settings.theme || "system") + 1) % order.length;
    state.settings.theme = order[nextIdx];
    applyTheme();
    await chrome.storage.local.set({ [STORAGE_KEYS.settings]: state.settings });
  }

  function themeIconName(theme) {
    if (theme === "light") return "sun";
    if (theme === "dark") return "moon";
    return "monitor";
  }

  function themeLabel(theme) {
    if (theme === "light") return tr("themeLight");
    if (theme === "dark") return tr("themeDark");
    return tr("themeSystem");
  }

  function closePalette() {
    state.paletteOpen = false;
    state.navItems = [];
    paletteQuotaStripEl = null;
    if (backdropEl) {
      backdropEl.remove();
      backdropEl = null;
    }
  }

  function updateSelectionHighlight() {
    state.navItems.forEach((entry, idx) => {
      entry.node.classList.toggle("selected", idx === state.selectedIdx);
      if (idx === state.selectedIdx) {
        entry.node.scrollIntoView({ block: "nearest" });
      }
    });
  }

  function registerNavItem(node, run) {
    const idx = state.navItems.length;
    state.navItems.push({ node, run });
    node.addEventListener("mouseenter", () => {
      state.selectedIdx = idx;
      updateSelectionHighlight();
    });
  }

  function renderPaletteResults(container, query) {
    container.textContent = "";
    state.navItems = [];
    state.selectedIdx = 0;
    const q = String(query || "").trim();

    if (!q) {
      const codeCount = Core.extractCodeBlocksFromTurns(state.turns).length;
      // Top 4 crisp action tiles
      const tiles = el("div", "tb-tiles");
      const tileDefs = [
        { icon: "download", label: tr("exportShort"), sub: ".md", fn: () => { closePalette(); exportMarkdownFile(); } },
        { icon: "copy", label: tr("copyShort"), sub: "Ctrl+C", fn: () => { closePalette(); copyMarkdown(); } },
        { icon: "archive", label: tr("exportCodeZipShort"), sub: `${codeCount} files`, fn: () => { closePalette(); exportCodeZip(); } },
        { icon: "sparkles", label: tr("copyHandoffShort"), sub: "Prompt", fn: () => doHandoff(null) }
      ];
      for (const td of tileDefs) {
        const tile = el("button", "tb-tile");
        tile.type = "button";
        const icoWrap = el("span", "tb-tile-ico");
        icoWrap.appendChild(svgIcon(td.icon));
        tile.appendChild(icoWrap);
        tile.appendChild(el("span", "", td.label));
        tile.appendChild(el("span", "tb-tile-sub", td.sub));
        tile.addEventListener("click", td.fn);
        registerNavItem(tile, td.fn);
        tiles.appendChild(tile);
      }
      container.appendChild(tiles);

      // Compact handoff bar + inline budget selector (clean 2-row layout for 5 targets)
      const handoffRow = el("div", "tb-handoff-row");
      const handoffTop = el("div", "tb-handoff-top");
      handoffTop.appendChild(el("span", "tb-inline-label", `${tr("handoffLabel")}:`));

      const seg = el("div", "tb-seg");
      const budgets = [
        { id: "short", label: tr("budgetShort").split(" ")[0] },
        { id: "balanced", label: tr("budgetBalanced").split(" ")[0] },
        { id: "full", label: tr("budgetFull").split(" ")[0] }
      ];
      for (const b of budgets) {
        const chip = el("button", `tb-seg-btn${state.handoffBudget === b.id ? " active" : ""}`, b.label);
        chip.type = "button";
        chip.title = tr(`budget${b.id.charAt(0).toUpperCase() + b.id.slice(1)}`);
        chip.addEventListener("click", () => {
          state.handoffBudget = b.id;
          seg.querySelectorAll(".tb-seg-btn").forEach((c) => c.classList.remove("active"));
          chip.classList.add("active");
        });
        seg.appendChild(chip);
      }
      handoffTop.appendChild(seg);
      handoffRow.appendChild(handoffTop);

      const targets = el("div", "tb-handoff-targets");
      for (const pid of PLATFORM_ORDER.filter((id) => id !== platform)) {
        const tMeta = Defaults.PLATFORMS[pid];
        const btn = el("button", "tb-target-btn");
        btn.type = "button";
        const bDot = el("span", "tb-brand-dot");
        bDot.style.background = tMeta.accent;
        btn.appendChild(bDot);
        btn.appendChild(document.createTextNode(tMeta.label));
        btn.addEventListener("click", () => doHandoff(pid));
        targets.appendChild(btn);
      }
      handoffRow.appendChild(targets);
      container.appendChild(handoffRow);

      // Secondary list items
      const listItems = [
        {
          icon: "refresh",
          title: tr("rescanShort"),
          meta: `${state.turns.length} ${tr("msgsShort")}`,
          fn: () => {
            refreshThread(true);
            showToast(tr("toastRescanned", { count: state.turns.length, tokens: Core.formatCompactNumber(state.contextTokens) }));
            closePalette();
          }
        },
        ...(platformMeta.usageUrl
          ? [{
              icon: "external",
              title: tr("openOfficialShort"),
              meta: platformMeta.label,
              fn: () => {
                closePalette();
                chrome.runtime.sendMessage({ type: "TB_OPEN_URL", url: platformMeta.usageUrl }).catch(() => {
                  window.open(platformMeta.usageUrl, "_blank", "noopener,noreferrer");
                });
              }
            }]
          : []),
        {
          icon: themeIconName(state.settings.theme),
          title: tr("settingTheme"),
          meta: themeLabel(state.settings.theme),
          fn: async () => {
            await cycleTheme();
            renderPaletteResults(container, "");
          }
        },
        {
          icon: "eyeOff",
          title: tr("hideShort"),
          meta: "HUD",
          fn: async () => {
            state.settings.showHud = false;
            await chrome.storage.local.set({ [STORAGE_KEYS.settings]: state.settings });
            renderPill();
            showToast(tr("actionShowHudHint"));
            closePalette();
          }
        }
      ];

      for (const act of listItems) {
        const btn = el("button", "tb-item");
        btn.type = "button";
        const left = el("div", "tb-item-left");
        const icoWrap = el("span", "tb-item-ico");
        icoWrap.appendChild(svgIcon(act.icon, true));
        left.appendChild(icoWrap);
        left.appendChild(el("span", "tb-item-title", act.title));
        btn.appendChild(left);
        btn.appendChild(el("span", "tb-item-meta", act.meta));
        btn.addEventListener("click", act.fn);
        registerNavItem(btn, act.fn);
        container.appendChild(btn);
      }

      updateSelectionHighlight();
      return;
    }

    if (q.startsWith("/")) {
      const sQuery = q.slice(1).toLowerCase();
      const sHits = state.snippets.filter(
        (s) => !sQuery || s.trigger.startsWith(sQuery) || s.title.toLowerCase().includes(sQuery)
      );
      container.appendChild(el("div", "tb-section-label", `${tr("snippetsHeader")} · ${sHits.length}`));
      if (sHits.length === 0) {
        container.appendChild(el("div", "tb-empty", tr("snippetEmpty")));
      } else {
        for (const sn of sHits) {
          const btn = el("button", "tb-item");
          btn.type = "button";
          const left = el("div", "tb-item-left");
          left.appendChild(el("span", "tb-snippet-trig", `/${sn.trigger}`));
          const body = el("div", "tb-snippet-body");
          body.appendChild(el("div", "tb-snippet-title", sn.title));
          body.appendChild(el("div", "tb-snippet-preview", sn.content));
          left.appendChild(body);
          btn.appendChild(left);
          const run = () => {
            closePalette();
            Adapters.insertIntoComposer(platform, sn.content);
            state.draftTokens = Core.estimateTokens(sn.content);
            renderPill();
          };
          btn.addEventListener("click", run);
          registerNavItem(btn, run);
          container.appendChild(btn);
        }
      }
      updateSelectionHighlight();
      return;
    }

    // Current chat search
    const currentMatches = Core.searchMessages(state.turns, q, 20);
    container.appendChild(el("div", "tb-section-label", `${tr("sectionCurrentChat")} · ${currentMatches.length}`));
    if (currentMatches.length === 0) {
      container.appendChild(el("div", "tb-empty", tr("noMatches")));
    } else {
      for (const match of currentMatches) {
        const btn = el("button", "tb-item search-item");
        btn.type = "button";
        const main = el("div", "tb-item-main");
        const titleRow = el("div", "tb-item-title");
        titleRow.appendChild(
          el("span", `tb-role-tag ${match.role === "user" ? "tb-role-user" : "tb-role-assistant"}`, match.role === "user" ? tr("you") : tr("assistant"))
        );
        titleRow.appendChild(el("span", "", `#${match.index + 1}`));
        const snip = el("div", "tb-item-snippet");
        renderHighlightedText(snip, match.snippet, q);
        main.appendChild(titleRow);
        main.appendChild(snip);
        btn.appendChild(main);
        const run = () => {
          const turn = state.turns[match.index];
          closePalette();
          if (turn && turn.element) Adapters.highlightAndScrollTo(turn.element);
        };
        btn.addEventListener("click", run);
        registerNavItem(btn, run);
        container.appendChild(btn);
      }
    }

    // Cross-platform archive search
    const archiveMatches = Core.searchArchive(state.archive, q, "all", 12);
    container.appendChild(el("div", "tb-section-label", `${tr("sectionAllChats")} · ${archiveMatches.length}`));
    if (archiveMatches.length === 0) {
      container.appendChild(el("div", "tb-empty", state.archive.length === 0 ? tr("noArchive") : tr("noMatches")));
    } else {
      for (const item of archiveMatches) {
        const btn = el("button", "tb-item search-item");
        btn.type = "button";
        const main = el("div", "tb-item-main");
        main.appendChild(el("div", "tb-item-title", item.title));
        const snip = el("div", "tb-item-snippet");
        renderHighlightedText(snip, item.snippet || "", q);
        main.appendChild(snip);
        btn.appendChild(main);
        btn.appendChild(el("span", "tb-item-meta", Defaults.PLATFORMS[item.platform]?.label || item.platform));
        const run = () => {
          const target = Core.safeUrl(item.url);
          closePalette();
          if (target) {
            chrome.runtime.sendMessage({ type: "TB_OPEN_URL", url: target }).catch(() => {
              window.open(target, "_blank", "noopener,noreferrer");
            });
          }
        };
        btn.addEventListener("click", run);
        registerNavItem(btn, run);
        container.appendChild(btn);
      }
    }

    updateSelectionHighlight();
  }

  function openPalette() {
    if (!shadow) return;
    const now = Date.now();
    if (now - state.lastPaletteToggleTs < 350) return;
    state.lastPaletteToggleTs = now;

    if (state.paletteOpen) {
      closePalette();
      return;
    }
    closeSnippetPop();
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
    } else if (quota.level !== "ok" && !Core.isLiveQuotaFresh(state.liveQuota, now)) {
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
    const sIco = el("span", "tb-search-ico");
    sIco.appendChild(svgIcon("search"));
    searchRow.appendChild(sIco);
    const input = el("input", "tb-search-input");
    input.type = "text";
    input.placeholder = tr("searchPlaceholder");
    searchRow.appendChild(input);
    const escChip = el("button", "tb-esc-chip", "ESC");
    escChip.type = "button";
    escChip.addEventListener("click", closePalette);
    searchRow.appendChild(escChip);
    modal.appendChild(searchRow);

    paletteQuotaStripEl = el("div", "tb-quota-strip");
    renderPaletteQuotaStrip(paletteQuotaStripEl);
    modal.appendChild(paletteQuotaStripEl);

    const resultsEl = el("div", "tb-results");
    renderPaletteResults(resultsEl, "");
    modal.appendChild(resultsEl);

    const footer = el("div", "tb-footer");
    const leftMeta = el("span", "tb-footer-brand");
    leftMeta.textContent = `TokenBar · ~${Core.formatCompactNumber(ctx.tokens)} / ${Core.formatCompactNumber(ctx.limit)}`;
    footer.appendChild(leftMeta);
    footer.appendChild(el("span", "", tr("navHint")));
    modal.appendChild(footer);

    input.addEventListener("input", () => {
      renderPaletteResults(resultsEl, input.value);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closePalette();
      } else if (e.key === "ArrowDown" && state.navItems.length > 0) {
        e.preventDefault();
        state.selectedIdx = (state.selectedIdx + 1) % state.navItems.length;
        updateSelectionHighlight();
      } else if (e.key === "ArrowUp" && state.navItems.length > 0) {
        e.preventDefault();
        state.selectedIdx = (state.selectedIdx - 1 + state.navItems.length) % state.navItems.length;
        updateSelectionHighlight();
      } else if (e.key === "Enter" && state.navItems[state.selectedIdx]) {
        e.preventDefault();
        state.navItems[state.selectedIdx].run();
      }
    });

    backdropEl.appendChild(modal);
    shadow.appendChild(backdropEl);
    setTimeout(() => input.focus(), 10);
  }

  function bindGlobalListeners() {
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
        // Handle inline /snippet popover navigation when open
        if (state.snippetQuery && state.snippetQuery.matches.length > 0 && !state.paletteOpen) {
          if (e.key === "Escape") {
            e.preventDefault();
            closeSnippetPop();
            return;
          }
          if (e.key === "ArrowDown") {
            e.preventDefault();
            state.snippetActiveIdx = (state.snippetActiveIdx + 1) % state.snippetQuery.matches.length;
            renderSnippetPopover();
            return;
          }
          if (e.key === "ArrowUp") {
            e.preventDefault();
            state.snippetActiveIdx = (state.snippetActiveIdx - 1 + state.snippetQuery.matches.length) % state.snippetQuery.matches.length;
            renderSnippetPopover();
            return;
          }
          if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) {
            e.preventDefault();
            e.stopPropagation();
            applySnippetSelection(state.snippetQuery.matches[state.snippetActiveIdx]);
            return;
          }
        }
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

    document.addEventListener(
      "input",
      () => {
        if (scanTimer) clearTimeout(scanTimer);
        scanTimer = setTimeout(() => {
          state.draftTokens = Core.estimateTokens(Adapters.readComposerText(platform));
          renderPill();
          renderSnippetPopover();
        }, 120);
      },
      true
    );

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
        applyTheme();
        renderPill();
        renderOutline();
        if (!state.settings.enableSnippets) closeSnippetPop();
      }
      if (changes[STORAGE_KEYS.snippets]) {
        state.snippets = Array.isArray(changes[STORAGE_KEYS.snippets].newValue)
          ? changes[STORAGE_KEYS.snippets].newValue.map(Core.sanitizeSnippet).filter(Boolean)
          : Defaults.DEFAULT_SNIPPETS.slice();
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

    setInterval(() => refreshThread(false), 3000);
    setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (Core.isLiveQuotaFresh(state.liveQuota, Date.now())) {
        renderPill();
        if (state.paletteOpen && paletteQuotaStripEl) renderPaletteQuotaStrip(paletteQuotaStripEl);
      }
    }, 1000);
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
