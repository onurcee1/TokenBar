if (typeof importScripts === "function") {
  importScripts("../shared/defaults.js", "../shared/core.js");
}

const Defaults = globalThis.TokenBarDefaults;
const Core = globalThis.TokenBarCore;
const { STORAGE_KEYS, PLATFORM_ORDER } = Defaults;

async function updateBadge() {
  const data = await chrome.storage.local.get([
    STORAGE_KEYS.settings,
    STORAGE_KEYS.usageEvents,
    STORAGE_KEYS.liveQuota
  ]);
  const settings = Core.mergeSettings(Defaults.DEFAULT_SETTINGS, data[STORAGE_KEYS.settings]);
  const now = Date.now();
  const events = Core.pruneUsageEvents(data[STORAGE_KEYS.usageEvents] || [], now);
  const liveMap = data[STORAGE_KEYS.liveQuota] && typeof data[STORAGE_KEYS.liveQuota] === "object"
    ? data[STORAGE_KEYS.liveQuota]
    : {};

  let worstPct = 0;
  let worstLevel = "ok";
  const rank = { ok: 0, warn: 1, critical: 2 };

  for (const pid of PLATFORM_ORDER) {
    const snap = liveMap[pid];
    if (Core.isLiveQuotaFresh(snap, now)) {
      const liveWin = Core.pickWorstLiveWindow(snap);
      if (liveWin) {
        const lvl = Core.quotaLevelFromPct(liveWin.pct, settings.warnAtPct, settings.criticalAtPct);
        if (liveWin.pct > worstPct) worstPct = liveWin.pct;
        if (rank[lvl] > rank[worstLevel]) worstLevel = lvl;
        continue;
      }
    }

    const cfg = settings.platforms[pid];
    const usage = Core.computeWindowUsage(
      events,
      pid,
      now,
      cfg.windowHours,
      cfg.windowMessageCap,
      settings.warnAtPct,
      settings.criticalAtPct
    );
    if (usage.pct > worstPct) worstPct = usage.pct;
    if (rank[usage.level] > rank[worstLevel]) worstLevel = usage.level;
  }

  if (worstPct === 0) {
    await chrome.action.setBadgeText({ text: "" });
    return;
  }

  await chrome.action.setBadgeText({ text: `${Math.min(999, worstPct)}%` });
  const bg = worstLevel === "critical" ? "#ef4444" : worstLevel === "warn" ? "#f59e0b" : "#10b981";
  await chrome.action.setBadgeBackgroundColor({ color: bg });
  if (chrome.action.setBadgeTextColor) {
    await chrome.action.setBadgeTextColor({ color: "#0b1118" });
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("tb-badge-tick", { periodInMinutes: 5 });
  updateBadge();
});

chrome.runtime.onStartup.addListener(() => {
  updateBadge();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "tb-badge-tick") {
    updateBadge();
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (
    area === "local" &&
    (changes[STORAGE_KEYS.usageEvents] || changes[STORAGE_KEYS.settings] || changes[STORAGE_KEYS.liveQuota])
  ) {
    updateBadge();
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== "object") return false;

  if (msg.type === "TB_REFRESH_BADGE") {
    updateBadge().then(() => sendResponse({ ok: true }));
    return true;
  }

  if (msg.type === "TB_OPEN_URL") {
    const safe = Core.safeUrl(msg.url);
    if (safe) {
      chrome.tabs.create({ url: safe });
      sendResponse({ ok: true });
    } else {
      sendResponse({ ok: false, error: "Blocked non-allowlisted URL" });
    }
    return false;
  }

  return false;
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "open-palette") return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab && tab.id) {
    chrome.tabs.sendMessage(tab.id, { type: "TB_OPEN_PALETTE" }).catch(() => {});
  }
});
