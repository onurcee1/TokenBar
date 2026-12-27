(function (root) {
  "use strict";

  const Core = root.TokenBarCore;

  /**
   * Filter out nested elements so a parent selector and child selector never double-count the same turn.
   */
  function removeNested(elements) {
    return elements.filter(
      (el) => !elements.some((other) => other !== el && other.contains(el))
    );
  }

  function queryFirstNonEmpty(selectorList) {
    for (const sel of selectorList) {
      const found = Array.from(document.querySelectorAll(sel));
      if (found.length > 0) return { selector: sel, elements: found };
    }
    return { selector: null, elements: [] };
  }

  function getTitle(platform) {
    const raw = (document.title || "").trim();
    const cleaned = raw
      .replace(/\s*[-|–]\s*(ChatGPT|Claude|Google Gemini|Gemini)\s*$/i, "")
      .replace(/^(ChatGPT|Claude|Google Gemini|Gemini)\s*[-|–]\s*/i, "")
      .trim();
    if (cleaned && !/^(new chat|yeni sohbet|chatgpt|claude|gemini)$/i.test(cleaned)) {
      return cleaned;
    }
    return `${platform.charAt(0).toUpperCase() + platform.slice(1)} Chat`;
  }

  function scrapeChatGPT() {
    const roles = Array.from(document.querySelectorAll("[data-message-author-role]"));
    if (roles.length > 0) {
      const filtered = removeNested(roles);
      return filtered.map((el) => {
        const rawRole = (el.getAttribute("data-message-author-role") || "").toLowerCase();
        const role = rawRole === "user" ? "user" : "assistant";
        return { role, element: el, content: Core.elementToMarkdown(el) || (el.innerText || "").trim() };
      }).filter((t) => t.content.length > 0);
    }

    // Fallback: conversation turns
    const turns = removeNested(Array.from(document.querySelectorAll('[data-testid^="conversation-turn-"]')));
    return turns.map((el, idx) => {
      const userNode = el.querySelector('[data-message-author-role="user"], .whitespace-pre-wrap');
      const role = userNode && el.getAttribute("data-testid")?.includes("user")
        ? "user"
        : (idx % 2 === 0 ? "user" : "assistant");
      return { role, element: el, content: Core.elementToMarkdown(el) || (el.innerText || "").trim() };
    }).filter((t) => t.content.length > 0);
  }

  function scrapeClaude() {
    const userEls = Array.from(document.querySelectorAll('[data-testid="user-message"], .font-user-message, .user-message'));
    const assistantEls = Array.from(
      document.querySelectorAll('.font-claude-response, .font-claude-message, [data-is-streaming] .prose, .claude-message')
    );

    const combined = [
      ...removeNested(userEls).map((el) => ({ role: "user", element: el })),
      ...removeNested(assistantEls).map((el) => ({ role: "assistant", element: el }))
    ];

    if (combined.length > 0) {
      // Remove any element contained inside another matched element across roles
      const unique = combined.filter(
        (item) => !combined.some((other) => other !== item && other.element.contains(item.element))
      );
      // Sort by actual DOM order
      unique.sort((a, b) => {
        const pos = a.element.compareDocumentPosition(b.element);
        if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
        if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
        return 0;
      });
      return unique.map((item) => ({
        role: item.role,
        element: item.element,
        content: Core.elementToMarkdown(item.element) || (item.element.innerText || "").trim()
      })).filter((t) => t.content.length > 0);
    }

    // Fallback: data-role attributes if Claude shifts class names
    const roleNodes = removeNested(Array.from(document.querySelectorAll('[data-role="user"], [data-role="assistant"]')));
    return roleNodes.map((el) => ({
      role: el.getAttribute("data-role") === "user" ? "user" : "assistant",
      element: el,
      content: Core.elementToMarkdown(el) || (el.innerText || "").trim()
    })).filter((t) => t.content.length > 0);
  }

  function scrapeGemini() {
    const nodes = removeNested(
      Array.from(document.querySelectorAll("user-query, model-response, [data-message-author]"))
    );
    if (nodes.length > 0) {
      return nodes.map((el) => {
        const tag = el.tagName.toLowerCase();
        const attr = (el.getAttribute("data-message-author") || "").toLowerCase();
        const role = tag === "user-query" || attr === "user" ? "user" : "assistant";
        // For Gemini model-response, prefer message-content to avoid header/button noise
        const contentRoot = role === "assistant"
          ? (el.querySelector("message-content, .model-response-text, .markdown") || el)
          : (el.querySelector(".query-text, .query-content") || el);
        return {
          role,
          element: el,
          content: Core.elementToMarkdown(contentRoot) || (contentRoot.innerText || "").trim()
        };
      }).filter((t) => t.content.length > 0);
    }

    const fallback = removeNested(Array.from(document.querySelectorAll(".query-text, .response-content")));
    return fallback.map((el) => ({
      role: el.classList.contains("query-text") ? "user" : "assistant",
      element: el,
      content: Core.elementToMarkdown(el) || (el.innerText || "").trim()
    })).filter((t) => t.content.length > 0);
  }

  function scrapeThread(platform) {
    if (platform === "chatgpt") return scrapeChatGPT();
    if (platform === "claude") return scrapeClaude();
    if (platform === "gemini") return scrapeGemini();
    return [];
  }

  function getComposerElement(platform) {
    const selectors = {
      chatgpt: [
        "#prompt-textarea",
        'div[contenteditable="true"][id="prompt-textarea"]',
        'textarea[placeholder]',
        'div[contenteditable="true"]'
      ],
      claude: [
        'div[contenteditable="true"].ProseMirror',
        'div[contenteditable="true"][data-placeholder]',
        'div[contenteditable="true"]',
        "textarea"
      ],
      gemini: [
        'rich-textarea div[contenteditable="true"]',
        'div[contenteditable="true"][role="textbox"]',
        'div[contenteditable="true"]',
        "textarea"
      ]
    };
    const { elements } = queryFirstNonEmpty(selectors[platform] || ['div[contenteditable="true"]', "textarea"]);
    return elements.find((el) => el.offsetParent !== null) || elements[0] || null;
  }

  function readComposerText(platform) {
    const el = getComposerElement(platform);
    if (!el) return "";
    if (el.tagName.toLowerCase() === "textarea" || el.tagName.toLowerCase() === "input") {
      return el.value || "";
    }
    return el.innerText || el.textContent || "";
  }

  /**
   * Insert handoff text into the composer without submitting.
   * Uses standard events so React / ProseMirror / Quill states update cleanly.
   */
  function insertIntoComposer(platform, text) {
    const el = getComposerElement(platform);
    if (!el) return false;
    el.focus();

    if (el.tagName.toLowerCase() === "textarea" || el.tagName.toLowerCase() === "input") {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
      if (setter) setter.call(el, text);
      else el.value = text;
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }

    // Contenteditable (ChatGPT ProseMirror, Claude ProseMirror, Gemini rich-textarea)
    try {
      const selection = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      selection.removeAllRanges();
      selection.addRange(range);
      // execCommand triggers native editor state updates in ProseMirror/Quill
      const inserted = document.execCommand("insertText", false, text);
      if (inserted && (el.innerText || "").trim().length > 0) {
        return true;
      }
    } catch {
      // Fallback below
    }

    // Fallback: DataTransfer paste event
    try {
      const dt = new DataTransfer();
      dt.setData("text/plain", text);
      const pasteEvent = new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: dt
      });
      el.dispatchEvent(pasteEvent);
      if ((el.innerText || "").trim().length > 0) return true;
    } catch {
      // Final safe text fallback
    }

    el.textContent = text;
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: text }));
    return (el.textContent || "").trim().length > 0;
  }

  function isSendButton(target, platform) {
    if (!target || typeof target.closest !== "function") return false;
    const btn = target.closest("button");
    if (!btn || btn.disabled) return false;
    const testId = (btn.getAttribute("data-testid") || "").toLowerCase();
    const aria = (btn.getAttribute("aria-label") || "").toLowerCase();

    if (platform === "chatgpt" && (testId.includes("send-button") || aria.includes("send prompt") || aria.includes("send message") || aria.includes("gönder"))) {
      return true;
    }
    if (platform === "claude" && (aria.includes("send message") || aria.includes("gönder") || testId.includes("send"))) {
      return true;
    }
    if (platform === "gemini" && (aria.includes("send message") || aria.includes("gönder") || btn.classList.contains("send-button"))) {
      return true;
    }
    return false;
  }

  function highlightAndScrollTo(element) {
    if (!element || typeof element.scrollIntoView !== "function") return;
    element.scrollIntoView({ behavior: "smooth", block: "center" });
    const prevOutline = element.style.outline;
    const prevRadius = element.style.borderRadius;
    const prevTransition = element.style.transition;
    element.style.transition = "outline 0.2s ease, box-shadow 0.2s ease";
    element.style.outline = "2px solid #10b981";
    element.style.borderRadius = "10px";
    setTimeout(() => {
      element.style.outline = prevOutline;
      element.style.borderRadius = prevRadius;
      element.style.transition = prevTransition;
    }, 1800);
  }

  const api = {
    getTitle,
    scrapeThread,
    getComposerElement,
    readComposerText,
    insertIntoComposer,
    isSendButton,
    highlightAndScrollTo
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.TokenBarAdapters = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
