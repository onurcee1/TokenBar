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
      .replace(/\s*[-|–]\s*(ChatGPT|Claude|Google Gemini|Gemini|DeepSeek|Perplexity|Grok)\s*$/i, "")
      .replace(/^(ChatGPT|Claude|Google Gemini|Gemini|DeepSeek|Perplexity|Grok)\s*[-|–]\s*/i, "")
      .trim();
    if (cleaned && !/^(new chat|yeni sohbet|chatgpt|claude|gemini|deepseek|perplexity|grok)$/i.test(cleaned)) {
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

  function sortAndDedupeTurns(items) {
    const unique = items.filter(
      (item) => item.element && !items.some((other) => other !== item && other.element.contains(item.element))
    );
    unique.sort((a, b) => {
      const pos = a.element.compareDocumentPosition(b.element);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING) return -1;
      if (pos & Node.DOCUMENT_POSITION_PRECEDING) return 1;
      return 0;
    });
    return unique
      .map((item) => ({
        role: item.role,
        element: item.element,
        content: Core.elementToMarkdown(item.element) || (item.element.innerText || "").trim()
      }))
      .filter((t) => t.content.length > 0);
  }

  function scrapeDeepSeek() {
    // Primary: explicit role attributes if present
    const roleNodes = Array.from(document.querySelectorAll('[data-role="user"], [data-role="assistant"]'));
    if (roleNodes.length > 0) {
      return sortAndDedupeTurns(
        roleNodes.map((el) => ({
          role: el.getAttribute("data-role") === "user" ? "user" : "assistant",
          element: el
        }))
      );
    }

    // Resilient DeepSeek structure: assistant responses use .ds-markdown; user prompts sit in sibling .ds-message blocks without .ds-markdown
    const assistantEls = removeNested(Array.from(document.querySelectorAll(".ds-markdown.ds-markdown--block, .ds-markdown")));
    const msgWrappers = removeNested(Array.from(document.querySelectorAll(".ds-message")));
    const items = [];

    if (msgWrappers.length > 0) {
      for (const w of msgWrappers) {
        const md = w.querySelector(".ds-markdown");
        if (md) {
          items.push({ role: "assistant", element: md });
        } else {
          items.push({ role: "user", element: w });
        }
      }
      if (items.length > 0) return sortAndDedupeTurns(items);
    }

    // Fallback: pair .ds-markdown blocks with any explicit user message class
    const userCandidates = removeNested(
      Array.from(document.querySelectorAll('[data-testid*="user"], [class*="user-message"]'))
    );
    return sortAndDedupeTurns([
      ...userCandidates.map((el) => ({ role: "user", element: el })),
      ...assistantEls.map((el) => ({ role: "assistant", element: el }))
    ]);
  }

  function scrapePerplexity() {
    const queryEls = Array.from(
      document.querySelectorAll('[data-testid*="query"], main h1, main [class*="group/query"] span, main .break-words h1')
    );
    const answerEls = Array.from(
      document.querySelectorAll('[data-testid*="answer"], main .prose, main .markdown-content')
    );

    const combined = [
      ...removeNested(queryEls).map((el) => ({ role: "user", element: el })),
      ...removeNested(answerEls).map((el) => ({ role: "assistant", element: el }))
    ];
    if (combined.length > 0) {
      return sortAndDedupeTurns(combined);
    }

    // Fallback: any visible .prose answers
    const prose = removeNested(Array.from(document.querySelectorAll(".prose")));
    return sortAndDedupeTurns(prose.map((el) => ({ role: "assistant", element: el })));
  }

  function scrapeGrok() {
    const roleNodes = Array.from(document.querySelectorAll("[data-message-author-role]"));
    if (roleNodes.length > 0) {
      return sortAndDedupeTurns(
        roleNodes.map((el) => ({
          role: (el.getAttribute("data-message-author-role") || "").toLowerCase() === "user" ? "user" : "assistant",
          element: el
        }))
      );
    }

    // Primary Grok structure: .message-bubble wrapping either user text or .response-content-markdown
    const bubbles = removeNested(Array.from(document.querySelectorAll(".message-bubble")));
    if (bubbles.length > 0) {
      return sortAndDedupeTurns(
        bubbles.map((el) => {
          const md = el.querySelector(".response-content-markdown");
          return md ? { role: "assistant", element: md } : { role: "user", element: el };
        })
      );
    }

    const mdBlocks = removeNested(Array.from(document.querySelectorAll(".response-content-markdown, main .prose")));
    return sortAndDedupeTurns(mdBlocks.map((el) => ({ role: "assistant", element: el })));
  }

  function scrapeThread(platform) {
    if (platform === "chatgpt") return scrapeChatGPT();
    if (platform === "claude") return scrapeClaude();
    if (platform === "gemini") return scrapeGemini();
    if (platform === "deepseek") return scrapeDeepSeek();
    if (platform === "perplexity") return scrapePerplexity();
    if (platform === "grok") return scrapeGrok();
    return [];
  }

  function getComposerElement(platform) {
    const selectors = {
      chatgpt: [
        "#prompt-textarea",
        'div[contenteditable="true"][id="prompt-textarea"]',
        "textarea[placeholder]",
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
      ],
      deepseek: [
        "textarea#chat-input",
        "textarea[placeholder]",
        "textarea",
        'div[contenteditable="true"]'
      ],
      perplexity: [
        "[data-ask-input-container] textarea",
        '[data-ask-input-container] div[contenteditable="true"]',
        "#ask-input",
        "textarea[placeholder]",
        'div[contenteditable="true"]',
        "textarea"
      ],
      grok: [
        'div[contenteditable="true"].ProseMirror',
        'div[contenteditable="true"][role="textbox"]',
        "textarea[placeholder]",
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
    const btn = target.closest('button, div[role="button"]');
    if (!btn || btn.disabled || btn.getAttribute("aria-disabled") === "true") return false;
    const testId = (btn.getAttribute("data-testid") || "").toLowerCase();
    const aria = (btn.getAttribute("aria-label") || "").toLowerCase();
    const type = (btn.getAttribute("type") || "").toLowerCase();

    if (platform === "chatgpt" && (testId.includes("send-button") || aria.includes("send prompt") || aria.includes("send message") || aria.includes("gönder"))) {
      return true;
    }
    if (platform === "claude" && (aria.includes("send message") || aria.includes("gönder") || testId.includes("send"))) {
      return true;
    }
    if (platform === "gemini" && (aria.includes("send message") || aria.includes("gönder") || btn.classList.contains("send-button"))) {
      return true;
    }
    if (platform === "deepseek" && (aria.includes("send") || aria.includes("gönder") || btn.classList.contains("ds-icon-button"))) {
      return true;
    }
    if (platform === "perplexity" && (type === "submit" || aria.includes("submit") || aria.includes("ask") || aria.includes("send") || aria.includes("gönder") || aria.includes("ara"))) {
      return true;
    }
    if (platform === "grok" && (type === "submit" || aria.includes("submit") || aria.includes("send") || aria.includes("gönder"))) {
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
