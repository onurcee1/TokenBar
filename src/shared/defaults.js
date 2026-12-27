(function (root) {
  "use strict";

  const PLATFORMS = Object.freeze({
    chatgpt: {
      id: "chatgpt",
      label: "ChatGPT",
      hosts: ["chatgpt.com", "chat.openai.com"],
      newChatUrl: "https://chatgpt.com/",
      usageUrl: null,
      accent: "#10a37f",
      defaultContextLimit: 128000,
      defaultWindowHours: 3,
      defaultWindowMessageCap: 80
    },
    claude: {
      id: "claude",
      label: "Claude",
      hosts: ["claude.ai"],
      newChatUrl: "https://claude.ai/new",
      usageUrl: "https://claude.ai/settings/usage",
      accent: "#d97757",
      defaultContextLimit: 200000,
      defaultWindowHours: 5,
      defaultWindowMessageCap: 45
    },
    gemini: {
      id: "gemini",
      label: "Gemini",
      hosts: ["gemini.google.com"],
      newChatUrl: "https://gemini.google.com/app",
      usageUrl: "https://gemini.google.com/usage",
      accent: "#4f86f7",
      defaultContextLimit: 128000,
      defaultWindowHours: 5,
      defaultWindowMessageCap: 100
    }
  });

  const PLATFORM_ORDER = Object.freeze(["chatgpt", "claude", "gemini"]);

  const DEFAULT_SETTINGS = Object.freeze({
    language: "en",
    theme: "system", // "system" | "light" | "dark"
    showHud: true,
    enableLiveQuota: true,
    hudPosition: "top-right",
    autoArchive: true,
    warnAtPct: 75,
    criticalAtPct: 90,
    handoffBudget: "balanced", // "short" | "balanced" | "full"
    maxArchivedThreads: 150,
    platforms: {
      chatgpt: {
        contextLimit: 128000,
        windowHours: 3,
        windowMessageCap: 80
      },
      claude: {
        contextLimit: 200000,
        windowHours: 5,
        windowMessageCap: 45
      },
      gemini: {
        contextLimit: 128000,
        windowHours: 24,
        windowMessageCap: 100
      }
    }
  });

  const HANDOFF_BUDGETS = Object.freeze({
    short: 1600,
    balanced: 4000,
    full: 16000
  });

  const STORAGE_KEYS = Object.freeze({
    settings: "tb_settings_v1",
    usageEvents: "tb_usage_events_v1",
    archive: "tb_archive_v1",
    pendingHandoff: "tb_pending_handoff_v1",
    liveQuota: "tb_live_quota_v1"
  });

  const api = {
    PLATFORMS,
    PLATFORM_ORDER,
    DEFAULT_SETTINGS,
    HANDOFF_BUDGETS,
    STORAGE_KEYS
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.TokenBarDefaults = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
