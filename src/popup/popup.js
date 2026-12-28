(function () {
  "use strict";

  const Defaults = globalThis.TokenBarDefaults;
  const Core = globalThis.TokenBarCore;
  const I18n = globalThis.TokenBarI18n;
  const { STORAGE_KEYS, PLATFORMS, PLATFORM_ORDER } = Defaults;
  const SVG_NS = "http://www.w3.org/2000/svg";

  const ICON_PATHS = {
    search: ["M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z", "m21 21-4.35-4.35"],
    refresh: ["M21 12a9 9 0 1 1-2.64-6.36", "M21 3v6h-6"],
    external: ["M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6", "M15 3h6v6", "M10 14 21 3"],
    sun: ["M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z", "M12 2v2", "M12 20v2", "m4.93 4.93 1.41 1.41", "m17.66 17.66 1.41 1.41", "M2 12h2", "M20 12h2", "m6.34 17.66-1.41 1.41", "m19.07 4.93-1.41 1.41"],
    moon: ["M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"],
    monitor: ["M2 5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5Z", "M8 21h8", "M12 17v4"],
    reset: ["M3 12a9 9 0 1 0 3-6.7L3 8", "M3 3v5h5"]
  };

  let settings = Core.mergeSettings(Defaults.DEFAULT_SETTINGS, {});
  let usageEvents = [];
  let liveQuotaMap = {};
  let archive = [];
  let snippets = Defaults.DEFAULT_SNIPPETS.slice();
  let activePlatformFilter = "all";

  function tr(key, vars) {
    return I18n.t(settings.language, key, vars);
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function svgIcon(name) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "1.9");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("class", "ico");
    for (const d of ICON_PATHS[name] || []) {
      const p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    }
    return svg;
  }

  function themeIconName(theme) {
    if (theme === "light") return "sun";
    if (theme === "dark") return "moon";
    return "monitor";
  }

  function applyTheme() {
    const theme = settings.theme || "system";
    document.documentElement.setAttribute("data-theme", theme);
    const btn = document.getElementById("theme-cycle");
    btn.textContent = "";
    btn.appendChild(svgIcon(themeIconName(theme)));
    btn.title = `${tr("settingTheme")}: ${tr(`theme${theme.charAt(0).toUpperCase() + theme.slice(1)}`)}`;

    document.querySelectorAll(".theme-opt").forEach((opt) => {
      opt.classList.toggle("active", opt.dataset.themeVal === theme);
    });
  }

  function renderHighlighted(container, text, query) {
    const q = String(query || "").trim();
    const term = q.split(/\s+/).filter(Boolean)[0];
    if (!term) {
      container.textContent = text;
      return;
    }
    const lower = text.toLowerCase();
    const target = term.toLowerCase();
    let idx = 0;
    while (idx < text.length) {
      const hit = lower.indexOf(target, idx);
      if (hit === -1) {
        container.appendChild(document.createTextNode(text.slice(idx)));
        break;
      }
      if (hit > idx) container.appendChild(document.createTextNode(text.slice(idx, hit)));
      const mark = document.createElement("mark");
      mark.textContent = text.slice(hit, hit + term.length);
      container.appendChild(mark);
      idx = hit + term.length;
    }
  }

  async function loadAll() {
    const data = await chrome.storage.local.get([
      STORAGE_KEYS.settings,
      STORAGE_KEYS.usageEvents,
      STORAGE_KEYS.archive,
      STORAGE_KEYS.liveQuota,
      STORAGE_KEYS.snippets
    ]);
    settings = Core.mergeSettings(Defaults.DEFAULT_SETTINGS, data[STORAGE_KEYS.settings]);
    usageEvents = Core.pruneUsageEvents(data[STORAGE_KEYS.usageEvents] || [], Date.now());
    archive = Array.isArray(data[STORAGE_KEYS.archive]) ? data[STORAGE_KEYS.archive] : [];
    snippets = Array.isArray(data[STORAGE_KEYS.snippets])
      ? data[STORAGE_KEYS.snippets].map(Core.sanitizeSnippet).filter(Boolean)
      : Defaults.DEFAULT_SNIPPETS.slice();
    liveQuotaMap = data[STORAGE_KEYS.liveQuota] && typeof data[STORAGE_KEYS.liveQuota] === "object"
      ? data[STORAGE_KEYS.liveQuota]
      : {};
  }

  function renderThemeButtons() {
    const defs = [
      { id: "btn-theme-system", val: "system", icon: "monitor", label: tr("themeSystem") },
      { id: "btn-theme-light", val: "light", icon: "sun", label: tr("themeLight") },
      { id: "btn-theme-dark", val: "dark", icon: "moon", label: tr("themeDark") }
    ];
    for (const d of defs) {
      const btn = document.getElementById(d.id);
      btn.textContent = "";
      btn.appendChild(svgIcon(d.icon));
      btn.appendChild(document.createTextNode(d.label));
    }
  }

  function applyTexts() {
    document.getElementById("local-badge").textContent = tr("localOnlyBadge");
    document.getElementById("tab-usage").textContent = tr("popupTabUsage");
    document.getElementById("tab-search").textContent = tr("popupTabSearch");
    document.getElementById("tab-prompts").textContent = tr("popupTabPrompts");
    document.getElementById("tab-settings").textContent = tr("popupTabSettings");
    document.getElementById("snippet-hint").textContent = tr("snippetHint");
    document.getElementById("sn-trigger").placeholder = tr("snippetTriggerPlaceholder");
    document.getElementById("sn-title").placeholder = tr("snippetTitlePlaceholder");
    document.getElementById("sn-body").placeholder = tr("snippetBodyPlaceholder");
    document.getElementById("btn-sn-add").textContent = tr("snippetAdd");
    document.getElementById("lbl-snippets-header").textContent = tr("snippetsHeader");
    document.getElementById("usage-disclaimer").textContent = tr("usageDisclaimer");
    document.getElementById("search-input").placeholder = tr("searchPlaceholder");
    document.getElementById("lbl-theme").textContent = tr("settingTheme");
    document.getElementById("lbl-show-hud").textContent = tr("settingHud");
    document.getElementById("lbl-show-hud-hint").textContent = tr("settingHudHint");
    document.getElementById("lbl-show-outline").textContent = tr("settingOutline");
    document.getElementById("lbl-show-outline-hint").textContent = tr("settingOutlineHint");
    document.getElementById("lbl-enable-snippets").textContent = tr("settingSnippets");
    document.getElementById("lbl-enable-snippets-hint").textContent = tr("settingSnippetsHint");
    document.getElementById("lbl-live-quota").textContent = tr("settingLiveQuota");
    document.getElementById("lbl-live-quota-hint").textContent = tr("settingLiveQuotaHint");
    document.getElementById("lbl-auto-archive").textContent = tr("settingAutoArchive");
    document.getElementById("lbl-auto-archive-hint").textContent = tr("settingAutoArchiveHint");
    document.getElementById("lbl-warn-pct").textContent = tr("settingWarnPct");
    document.getElementById("lbl-crit-pct").textContent = tr("settingCritPct");
    document.getElementById("lbl-handoff-budget").textContent = tr("settingHandoffBudget");
    document.getElementById("opt-budget-short").textContent = tr("budgetShort");
    document.getElementById("opt-budget-balanced").textContent = tr("budgetBalanced");
    document.getElementById("opt-budget-full").textContent = tr("budgetFull");
    document.getElementById("lbl-caps-header").textContent = tr("advancedLimits");
    document.getElementById("btn-save").textContent = tr("settingSave");
    document.getElementById("lbl-data-header").textContent = tr("dataHeader");
    document.getElementById("btn-export-json").textContent = tr("btnExportJson");
    document.getElementById("btn-import-json").textContent = tr("btnImportJson");
    document.getElementById("btn-clear-archive").textContent = tr("btnClearArchive");
    document.getElementById("lang-toggle").textContent = settings.language === "tr" ? "EN" : "TR";

    const searchIconSlot = document.getElementById("search-icon-slot");
    searchIconSlot.textContent = "";
    searchIconSlot.appendChild(svgIcon("search"));

    renderThemeButtons();
    applyTheme();
  }

  function renderUsageCards() {
    const container = document.getElementById("platform-cards");
    container.textContent = "";
    const now = Date.now();

    for (const pid of PLATFORM_ORDER) {
      const meta = PLATFORMS[pid];
      const cfg = settings.platforms[pid];
      const usage = Core.computeWindowUsage(
        usageEvents,
        pid,
        now,
        cfg.windowHours,
        cfg.windowMessageCap,
        settings.warnAtPct,
        settings.criticalAtPct
      );
      const todayTok = Core.computeTodayTokens(usageEvents, pid, now);
      const snap = liveQuotaMap[pid];
      const liveFresh = Core.isLiveQuotaFresh(snap, now);

      const card = el("div", "card");
      const top = el("div", "card-top");
      const title = el("div", "card-title");
      const dot = el("span", "platform-dot");
      dot.style.background = meta.accent;
      title.appendChild(dot);
      title.appendChild(document.createTextNode(meta.label));
      title.appendChild(el("span", liveFresh ? "live-pill" : "est-pill", liveFresh ? tr("liveBadge") : tr("estBadge")));
      top.appendChild(title);

      const rightLabel = liveFresh && snap.fetchedAt
        ? tr("liveQuotaUpdated", { time: Core.formatRelativeAge(now - snap.fetchedAt) })
        : `${tr("windowLabel", { hours: cfg.windowHours })} · ${usage.usedMessages}/${usage.cap}`;
      const rightEl = el("span", "card-window", rightLabel);
      if (liveFresh && snap.fetchedAt) rightEl.dataset.fetchedAt = String(snap.fetchedAt);
      top.appendChild(rightEl);
      card.appendChild(top);

      if (liveFresh) {
        const winList = el("div", "win-list");
        for (const w of snap.windows) {
          const lvl = Core.quotaLevelFromPct(w.pct, settings.warnAtPct, settings.criticalAtPct);
          const row = el("div", "win-row");
          const head = el("div", "win-head");
          head.appendChild(el("span", "", w.label));
          head.appendChild(el("span", "", `${w.pct}%`));
          row.appendChild(head);

          const track = el("div", "bar-track");
          track.style.marginBottom = "0";
          const fill = el("div", `bar-fill${lvl === "warn" ? " warn" : lvl === "critical" ? " critical" : ""}`);
          fill.style.width = `${Math.min(100, w.pct)}%`;
          track.appendChild(fill);
          row.appendChild(track);

          if (w.resetsAtMs) {
            const rem = w.resetsAtMs - now;
            const resetEl = el(
              "span",
              "win-reset",
              rem > 0 ? tr("liveQuotaResetIn", { time: Core.formatCountdownLive(rem) }) : tr("liveQuotaResetNow")
            );
            resetEl.dataset.resetsAtMs = String(w.resetsAtMs);
            row.appendChild(resetEl);
          }
          winList.appendChild(row);
        }
        card.appendChild(winList);
      } else {
        const track = el("div", "bar-track");
        const fill = el("div", `bar-fill${usage.level === "warn" ? " warn" : usage.level === "critical" ? " critical" : ""}`);
        fill.style.width = `${Math.min(100, usage.pct)}%`;
        track.appendChild(fill);
        card.appendChild(track);
      }

      const stats = el("div", "card-stats");
      stats.appendChild(el("span", "", tr("tokensToday", { tokens: Core.formatCompactNumber(todayTok) })));
      stats.appendChild(
        el(
          "span",
          "",
          liveFresh
            ? (snap.plan ? snap.plan.toUpperCase() : `${usage.usedMessages} ${tr("msgsShort")}`)
            : (usage.resetInMs > 0 ? tr("resetsIn", { time: Core.formatCountdown(usage.resetInMs) }) : `${usage.pct}%`)
        )
      );
      card.appendChild(stats);

      const actions = el("div", "card-actions");

      const openBtn = el("button", "mini-btn");
      openBtn.type = "button";
      openBtn.appendChild(svgIcon("external"));
      openBtn.appendChild(document.createTextNode(tr("openSite")));
      openBtn.addEventListener("click", () => chrome.tabs.create({ url: meta.newChatUrl }));
      actions.appendChild(openBtn);

      if (meta.usageUrl) {
        const usageBtn = el("button", "mini-btn", tr("officialUsage"));
        usageBtn.type = "button";
        usageBtn.addEventListener("click", () => chrome.tabs.create({ url: meta.usageUrl }));
        actions.appendChild(usageBtn);
      }

      const supportsLive = pid === "claude" || pid === "chatgpt" || pid === "gemini";
      if (supportsLive) {
        const refreshBtn = el("button", "mini-btn");
        refreshBtn.type = "button";
        refreshBtn.title = tr("liveQuotaRefresh");
        refreshBtn.appendChild(svgIcon("refresh"));
        refreshBtn.addEventListener("click", async () => {
          const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (activeTab && activeTab.id) {
            chrome.tabs.sendMessage(activeTab.id, { type: "TB_REFRESH_LIVE_QUOTA" }).catch(() => {});
          }
          refreshBtn.style.opacity = "0.5";
          setTimeout(() => (refreshBtn.style.opacity = "1"), 900);
        });
        actions.appendChild(refreshBtn);
      }

      const resetBtn = el("button", "mini-btn");
      resetBtn.type = "button";
      resetBtn.title = tr("resetCounter");
      resetBtn.appendChild(svgIcon("reset"));
      resetBtn.addEventListener("click", async () => {
        usageEvents = usageEvents.filter((e) => e.platform !== pid);
        await chrome.storage.local.set({ [STORAGE_KEYS.usageEvents]: usageEvents });
        renderUsageCards();
      });
      actions.appendChild(resetBtn);

      card.appendChild(actions);
      container.appendChild(card);
    }
  }

  function renderFilterChips() {
    const row = document.getElementById("filter-chips");
    row.textContent = "";
    const options = [{ id: "all", label: tr("allPlatforms") }, ...PLATFORM_ORDER.map((id) => ({ id, label: PLATFORMS[id].label }))];
    for (const opt of options) {
      const chip = el("button", `filter-chip${activePlatformFilter === opt.id ? " active" : ""}`, opt.label);
      chip.type = "button";
      chip.addEventListener("click", () => {
        activePlatformFilter = opt.id;
        renderFilterChips();
        renderSearch();
      });
      row.appendChild(chip);
    }
  }

  function renderSearch() {
    const query = document.getElementById("search-input").value;
    const container = document.getElementById("search-results");
    container.textContent = "";

    const matches = Core.searchArchive(archive, query, activePlatformFilter, 30);
    if (matches.length === 0) {
      container.appendChild(
        el("div", "empty-state", archive.length === 0 ? tr("emptyPopupSearch") : tr("noMatches"))
      );
      return;
    }

    for (const item of matches) {
      const btn = el("button", "result-item");
      btn.type = "button";
      const top = el("div", "result-top");
      top.appendChild(el("span", "", item.title));
      top.appendChild(el("span", "result-tag", `${PLATFORMS[item.platform]?.label || item.platform} · ${item.messageCount || 0}`));
      const snip = el("div", "result-snippet");
      renderHighlighted(snip, item.snippet || "", query);
      btn.appendChild(top);
      btn.appendChild(snip);
      btn.addEventListener("click", () => {
        const target = Core.safeUrl(item.url);
        if (target) chrome.tabs.create({ url: target });
      });
      container.appendChild(btn);
    }
  }

  function renderSnippets() {
    const list = document.getElementById("snippet-list");
    list.textContent = "";
    if (snippets.length === 0) {
      list.appendChild(el("div", "empty-state", tr("snippetEmpty")));
      return;
    }
    for (const sn of snippets) {
      const card = el("div", "snippet-card");
      const top = el("div", "snippet-card-top");
      const left = el("div", "snippet-card-left");
      left.appendChild(el("span", "snippet-trig", `/${sn.trigger}`));
      left.appendChild(el("span", "snippet-card-title", sn.title));
      top.appendChild(left);

      const del = el("button", "snippet-del-btn", tr("snippetDelete"));
      del.type = "button";
      del.addEventListener("click", async () => {
        snippets = snippets.filter((item) => item.id !== sn.id);
        await chrome.storage.local.set({ [STORAGE_KEYS.snippets]: snippets });
        renderSnippets();
      });
      top.appendChild(del);
      card.appendChild(top);
      card.appendChild(el("div", "snippet-card-body", sn.content));
      list.appendChild(card);
    }
  }

  function renderSettingsForm() {
    document.getElementById("opt-show-hud").checked = Boolean(settings.showHud);
    document.getElementById("opt-show-outline").checked = settings.showOutline !== false;
    document.getElementById("opt-enable-snippets").checked = settings.enableSnippets !== false;
    document.getElementById("opt-live-quota").checked = settings.enableLiveQuota !== false;
    document.getElementById("opt-auto-archive").checked = Boolean(settings.autoArchive);
    document.getElementById("opt-warn-pct").value = String(settings.warnAtPct);
    document.getElementById("opt-crit-pct").value = String(settings.criticalAtPct);
    document.getElementById("opt-handoff-budget").value = settings.handoffBudget || "balanced";

    const caps = document.getElementById("caps-editor");
    caps.textContent = "";

    const head = el("div", "cap-row cap-row-header");
    head.appendChild(el("span", "", ""));
    head.appendChild(el("span", "", tr("settingWindowHrs")));
    head.appendChild(el("span", "", tr("settingMsgCap")));
    head.appendChild(el("span", "", tr("settingCtxLimit")));
    caps.appendChild(head);

    for (const pid of PLATFORM_ORDER) {
      const cfg = settings.platforms[pid];
      const row = el("div", "cap-row");
      row.appendChild(el("span", "", PLATFORMS[pid].label));

      const hrs = el("input", "input small");
      hrs.type = "number";
      hrs.step = "0.5";
      hrs.min = "0.5";
      hrs.id = `cap-hrs-${pid}`;
      hrs.value = String(cfg.windowHours);

      const msgCap = el("input", "input small");
      msgCap.type = "number";
      msgCap.min = "1";
      msgCap.id = `cap-msg-${pid}`;
      msgCap.value = String(cfg.windowMessageCap);

      const ctxLim = el("input", "input small");
      ctxLim.type = "number";
      ctxLim.step = "1000";
      ctxLim.min = "1000";
      ctxLim.id = `cap-ctx-${pid}`;
      ctxLim.value = String(cfg.contextLimit);

      row.appendChild(hrs);
      row.appendChild(msgCap);
      row.appendChild(ctxLim);
      caps.appendChild(row);
    }
  }

  async function setTheme(nextTheme) {
    settings.theme = nextTheme;
    applyTheme();
    await chrome.storage.local.set({ [STORAGE_KEYS.settings]: settings });
  }

  function bindEvents() {
    document.querySelectorAll(".tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        const target = tab.getAttribute("data-tab");
        document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === tab));
        document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === `panel-${target}`));
        if (target === "search") {
          renderSearch();
          document.getElementById("search-input").focus();
        }
      });
    });

    document.getElementById("theme-cycle").addEventListener("click", () => {
      const order = ["system", "light", "dark"];
      const next = order[(order.indexOf(settings.theme || "system") + 1) % order.length];
      setTheme(next);
    });

    document.querySelectorAll(".theme-opt").forEach((opt) => {
      opt.addEventListener("click", () => setTheme(opt.dataset.themeVal));
    });

    document.getElementById("lang-toggle").addEventListener("click", async () => {
      settings.language = settings.language === "tr" ? "en" : "tr";
      await chrome.storage.local.set({ [STORAGE_KEYS.settings]: settings });
      applyTexts();
      renderUsageCards();
      renderFilterChips();
      renderSearch();
      renderSnippets();
      renderSettingsForm();
    });

    document.getElementById("search-input").addEventListener("input", renderSearch);

    document.getElementById("snippet-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const status = document.getElementById("sn-status");
      const rawTrigger = document.getElementById("sn-trigger").value;
      const rawTitle = document.getElementById("sn-title").value;
      const rawBody = document.getElementById("sn-body").value;
      const clean = Core.sanitizeSnippet({ trigger: rawTrigger, title: rawTitle, content: rawBody });
      if (!clean) {
        status.textContent = tr("snippetInvalid");
        return;
      }
      // Replace existing snippet with same trigger so editing is effortless
      snippets = [clean, ...snippets.filter((s) => s.trigger !== clean.trigger)];
      await chrome.storage.local.set({ [STORAGE_KEYS.snippets]: snippets });
      document.getElementById("sn-trigger").value = "";
      document.getElementById("sn-title").value = "";
      document.getElementById("sn-body").value = "";
      status.textContent = tr("snippetSaved");
      setTimeout(() => (status.textContent = ""), 2000);
      renderSnippets();
    });

    document.getElementById("settings-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const next = {
        ...settings,
        showHud: document.getElementById("opt-show-hud").checked,
        showOutline: document.getElementById("opt-show-outline").checked,
        enableSnippets: document.getElementById("opt-enable-snippets").checked,
        enableLiveQuota: document.getElementById("opt-live-quota").checked,
        autoArchive: document.getElementById("opt-auto-archive").checked,
        warnAtPct: Number(document.getElementById("opt-warn-pct").value),
        criticalAtPct: Number(document.getElementById("opt-crit-pct").value),
        handoffBudget: document.getElementById("opt-handoff-budget").value,
        platforms: {}
      };
      for (const pid of PLATFORM_ORDER) {
        next.platforms[pid] = {
          windowHours: Number(document.getElementById(`cap-hrs-${pid}`).value),
          windowMessageCap: Number(document.getElementById(`cap-msg-${pid}`).value),
          contextLimit: Number(document.getElementById(`cap-ctx-${pid}`).value)
        };
      }
      settings = Core.mergeSettings(Defaults.DEFAULT_SETTINGS, next);
      await chrome.storage.local.set({ [STORAGE_KEYS.settings]: settings });
      renderUsageCards();
      document.getElementById("save-status").textContent = tr("settingSaved");
      setTimeout(() => (document.getElementById("save-status").textContent = ""), 2000);
    });

    document.getElementById("btn-export-json").addEventListener("click", () => {
      const payload = JSON.stringify(
        {
          app: "TokenBar",
          version: "0.5.0",
          exportedAt: new Date().toISOString(),
          archive,
          snippets
        },
        null,
        2
      );
      const blob = new Blob([payload], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `tokenbar-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });

    const fileInput = document.getElementById("import-file-input");
    document.getElementById("btn-import-json").addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", async () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const items = Array.isArray(parsed.archive) ? parsed.archive : (Array.isArray(parsed) ? parsed : null);
        if (!items) throw new Error("Invalid");
        let merged = archive.slice();
        let added = 0;
        for (const raw of items) {
          const clean = Core.sanitizeArchiveEntry(raw);
          if (clean) {
            merged = Core.mergeArchive(merged, clean, settings.maxArchivedThreads);
            added++;
          }
        }
        archive = merged;
        await chrome.storage.local.set({ [STORAGE_KEYS.archive]: archive });
        document.getElementById("data-status").textContent = tr("importedArchive", { count: added });
        renderSearch();
      } catch {
        document.getElementById("data-status").textContent = tr("importError");
      }
      fileInput.value = "";
    });

    document.getElementById("btn-clear-archive").addEventListener("click", async () => {
      if (!window.confirm(tr("confirmClearArchive"))) return;
      archive = [];
      await chrome.storage.local.set({ [STORAGE_KEYS.archive]: [] });
      document.getElementById("data-status").textContent = tr("clearedArchive");
      renderSearch();
    });
  }

  async function init() {
    await loadAll();
    applyTexts();
    renderUsageCards();
    renderFilterChips();
    renderSearch();
    renderSnippets();
    renderSettingsForm();
    bindEvents();

    chrome.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      if (tab && tab.id) {
        chrome.tabs.sendMessage(tab.id, { type: "TB_REFRESH_LIVE_QUOTA" }).catch(() => {});
      }
    }).catch(() => {});

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes[STORAGE_KEYS.liveQuota]) {
        liveQuotaMap = changes[STORAGE_KEYS.liveQuota].newValue && typeof changes[STORAGE_KEYS.liveQuota].newValue === "object"
          ? changes[STORAGE_KEYS.liveQuota].newValue
          : {};
        renderUsageCards();
      }
    });

    setInterval(() => {
      const usageActive = document.getElementById("panel-usage").classList.contains("active");
      if (!usageActive) return;
      const now = Date.now();
      document.querySelectorAll("[data-resets-at-ms]").forEach((node) => {
        const target = Number(node.dataset.resetsAtMs);
        if (!Number.isFinite(target)) return;
        const rem = target - now;
        node.textContent = rem > 0
          ? tr("liveQuotaResetIn", { time: Core.formatCountdownLive(rem) })
          : tr("liveQuotaResetNow");
      });
      document.querySelectorAll("[data-fetched-at]").forEach((node) => {
        const ts = Number(node.dataset.fetchedAt);
        if (!Number.isFinite(ts)) return;
        node.textContent = tr("liveQuotaUpdated", { time: Core.formatRelativeAge(now - ts) });
      });
    }, 1000);
  }

  init();
})();
