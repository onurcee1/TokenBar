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
    },
    deepseek: {
      id: "deepseek",
      label: "DeepSeek",
      hosts: ["chat.deepseek.com"],
      newChatUrl: "https://chat.deepseek.com/",
      usageUrl: null,
      accent: "#4d6bfe",
      defaultContextLimit: 64000,
      defaultWindowHours: 24,
      defaultWindowMessageCap: 100
    },
    perplexity: {
      id: "perplexity",
      label: "Perplexity",
      hosts: ["www.perplexity.ai", "perplexity.ai"],
      newChatUrl: "https://www.perplexity.ai/",
      usageUrl: null,
      accent: "#20b8cd",
      defaultContextLimit: 128000,
      defaultWindowHours: 4,
      defaultWindowMessageCap: 50
    },
    grok: {
      id: "grok",
      label: "Grok",
      hosts: ["grok.com"],
      newChatUrl: "https://grok.com/",
      usageUrl: null,
      accent: "#9ca3af",
      defaultContextLimit: 128000,
      defaultWindowHours: 2,
      defaultWindowMessageCap: 40
    }
  });

  const PLATFORM_ORDER = Object.freeze(["chatgpt", "claude", "gemini", "deepseek", "perplexity", "grok"]);

  const DEFAULT_SETTINGS = Object.freeze({
    language: "en",
    theme: "system", // "system" | "light" | "dark"
    showHud: true,
    showOutline: true,
    enableSnippets: true,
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
      },
      deepseek: {
        contextLimit: 64000,
        windowHours: 24,
        windowMessageCap: 100
      },
      perplexity: {
        contextLimit: 128000,
        windowHours: 4,
        windowMessageCap: 50
      },
      grok: {
        contextLimit: 128000,
        windowHours: 2,
        windowMessageCap: 40
      }
    }
  });

  const HANDOFF_BUDGETS = Object.freeze({
    short: 1600,
    balanced: 4000,
    full: 16000
  });

  const DEFAULT_SNIPPETS = Object.freeze([
    {
      id: "builtin-summarize",
      trigger: "ozet",
      title: "Kısa Özet (TR)",
      content: "Yukarıdaki metni/konuyu en fazla 5 net madde hâlinde, gereksiz giriş olmadan Türkçe özetle."
    },
    {
      id: "builtin-code",
      trigger: "kod",
      title: "Üretim Kalitesi Kod",
      content: "Temiz, test edilebilir, yorum satırları kısa ve doğrudan çalıştırılabilir kod yaz. Değişmesi gereken dosya adlarını her kod bloğunun ilk satırında belirt."
    },
    {
      id: "builtin-translate",
      trigger: "cevir",
      title: "Doğal Çeviri (EN↔TR)",
      content: "Aşağıdaki metni anlamı ve tonu bozmadan, akıcı ve doğal bir dille Türkçe ↔ İngilizce çevir."
    },
    {
      id: "builtin-tldr",
      trigger: "tldr",
      title: "TL;DR (EN)",
      content: "Summarize the key points above in 5 crisp bullet points with zero fluff."
    }
  ]);

  const STORAGE_KEYS = Object.freeze({
    settings: "tb_settings_v1",
    usageEvents: "tb_usage_events_v1",
    archive: "tb_archive_v1",
    pendingHandoff: "tb_pending_handoff_v1",
    liveQuota: "tb_live_quota_v1",
    snippets: "tb_snippets_v1"
  });

  const api = {
    PLATFORMS,
    PLATFORM_ORDER,
    DEFAULT_SETTINGS,
    DEFAULT_SNIPPETS,
    HANDOFF_BUDGETS,
    STORAGE_KEYS
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.TokenBarDefaults = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
