(() => {
  "use strict";

  const PENDING_KEY = "__boss_chat_greeting_pending_v1";
  const PENDING_MAX_AGE_MS = 2 * 60 * 1000;
  const GREETING_ACTION = "立即沟通";
  const core = globalThis.BossGreetingCore;

  if (!core) return;

  function isChatPage(path = location.pathname) {
    return /^\/web\/geek\/chat(?:\/|$)/u.test(path);
  }

  function normalizeText(value) {
    return String(value ?? "").replace(/\s+/gu, " ").trim();
  }

  // Match the visible expectation links, never a job card or the add/edit button.
  const RETURN_KEY = "__boss_greeting_return";
  const preference = core.STORAGE_KEYS.restoreExpectation;
  const jobsPage = () => /^\/web\/geek\/jobs\/?$/.test(location.pathname);
  let restoreEnabled = false;
  let restoreTimer;

  function expectationTabs() {
    const links = [...document.querySelectorAll('a[href="javascript:;"], a[href="javascript:void(0)"], [role="tab"]:not(a)')];
    const start = links.findIndex(a => a.innerText.trim() === "推荐" && isVisible(a));
    if (start < 0) return [];
    const tabs = [];
    for (const link of links.slice(start)) {
      if (!isVisible(link)) continue;
      const label = normalizeText(link.innerText).replace(/([)）]).*…$/, "$1");
      if (link !== links[start] && !/^.{1,80}[(（][^()（）]{1,24}[)）]$/.test(label)) break;
      tabs.push({link, label});
    }
    return tabs;
  }

  function selectedTab(tabs) {
    const marked = tabs.filter(({link}) => link.matches('[aria-selected="true"],[aria-current="true"]') ||
      /(?:^|[\s_-])(active|selected|current|cur|on)(?:$|[\s_-])/i.test(link.className));
    if (marked.length) return marked.length === 1 ? marked[0] : null;
    // The selected link in the dark header is teal, the others are white.
    const colored = tabs.filter(({link}) => {
      const [r,g,b] = getComputedStyle(link).color.match(/\d+/g).map(Number);
      return g > r + 25 && b > r + 25;
    });
    return colored.length === 1 ? colored[0] : null;
  }

  function rememberExpectation() {
    const entry = window.navigation?.currentEntry;
    if (!restoreEnabled || !entry || !jobsPage()) return;
    const tabs = expectationTabs();
    const selected = selectedTab(tabs);
    if (!selected || selected === tabs[0]) return;
    sessionStorage.setItem(RETURN_KEY, JSON.stringify({key: entry.key, label: selected.label}));
  }

  function cancelReturn() {
    clearTimeout(restoreTimer);
    restoreTimer = null;
    try { sessionStorage.removeItem(RETURN_KEY); } catch { /* storage unavailable */ }
  }

  function restoreOnBack() {
    if (!jobsPage()) return;
    const nav = window.navigation;
    const entry = nav.currentEntry;
    const next = nav.entries()[entry.index + 1];
    if (!next?.url || !isChatPage(new URL(next.url).pathname)) return;
    try {
      const saved = JSON.parse(sessionStorage.getItem(RETURN_KEY));
      if (!saved || saved.key !== entry.key) return;
      cancelReturn();
      clearPendingClick();
      stopWatching();
      // A manual click cancels the timer even while the setting is loading.
      const enabled = chrome.storage.local.get(preference).then(data => data[preference] === true, () => false);
      let retries = 20;
      async function check() {
        const timer = restoreTimer;
        if (!(await enabled) || timer !== restoreTimer) return;
        if (!jobsPage() || nav.currentEntry.key !== entry.key) return;
        const tabs = expectationTabs();
        const current = selectedTab(tabs);
        if (current && current !== tabs[0]) return;
        const matches = tabs.slice(1).filter(t => t.label === saved.label);
        if (current && matches.length === 1) {
          restoreTimer = null;
          matches[0].link.click();
        } else if (retries-- > 0) restoreTimer = setTimeout(check, 250);
      }
      restoreTimer = setTimeout(check, 250);
    } catch { /* If the preference cannot be read, leave the site untouched. */ }
  }

  if (window.navigation) {
    chrome.storage.local.get(preference).then(data => {
      restoreEnabled = data[preference] === true;
    }).catch(() => {});
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local" || !changes[preference]) return;
      restoreEnabled = changes[preference].newValue === true;
      if (!restoreEnabled) cancelReturn();
    });
    window.addEventListener("popstate", restoreOnBack);
    window.addEventListener("pageshow", e => { if (e.persisted) restoreOnBack(); });
    window.addEventListener("pagehide", () => clearTimeout(restoreTimer));
  }

  function savePendingClick() {
    try {
      sessionStorage.setItem(PENDING_KEY, JSON.stringify({ createdAt: Date.now() }));
      rememberExpectation();
    } catch {
      // If storage is unavailable, do nothing rather than risk affecting the page.
    }
  }

  function readPendingClick() {
    try {
      const raw = sessionStorage.getItem(PENDING_KEY);
      if (!raw) return false;
      const value = JSON.parse(raw);
      if (!value || !Number.isFinite(value.createdAt) || Date.now() - value.createdAt > PENDING_MAX_AGE_MS) {
        sessionStorage.removeItem(PENDING_KEY);
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  function clearPendingClick() {
    try {
      sessionStorage.removeItem(PENDING_KEY);
    } catch {
      // Ignore storage errors.
    }
  }

  function findActionFromTarget(target) {
    let node = target instanceof Element ? target : target?.parentElement;
    let depth = 0;
    while (node && node !== document.documentElement && depth < 8) {
      const label = normalizeText(node.innerText || node.textContent);
      if (label === GREETING_ACTION) return node;
      if (depth > 0 && label.includes(GREETING_ACTION) && /^(BUTTON|A)$/u.test(node.tagName)) return node;
      node = node.parentElement;
      depth += 1;
    }
    return null;
  }

  document.addEventListener("click", (event) => {
    if (!event.isTrusted || event.button !== 0) return;
    if (jobsPage() && (restoreEnabled || restoreTimer)) cancelReturn();
    if (findActionFromTarget(event.target)) {
      savePendingClick();
      // On the chat page a newly opened conversation may take a moment to
      // switch; wait briefly so we don't fill the previous conversation.
      if (isChatPage()) setTimeout(startWatching, 300);
      else startWatching();
    } else if (readPendingClick()) {
      // A second action cancels a previous, abandoned jump.
      clearPendingClick();
      stopWatching();
    }
  }, true);

  function isVisible(element) {
    if (!(element instanceof HTMLElement)) return false;
    const style = getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
  }

  function hasContext(node, pattern) {
    for (let depth = 0; node && depth < 5; depth += 1, node = node.parentElement) {
      const label = `${node.className ?? ""} ${node.id ?? ""} ${node.getAttribute?.("aria-label") ?? ""}`;
      if (pattern.test(label)) return true;
    }
    return false;
  }

  const hasChatContext = node => hasContext(node, /chat|conversation|contact|boss/iu);
  const hasNameContext = node => hasContext(node, /(^|[-_ ])(name|username|contact-name|user-name|boss-name)([-_ ]|$)/iu);

  function candidateNameScore(element, name) {
    // A nearby job title or button may be the only short text while chat loads.
    if (!hasNameContext(element) || element.closest('button, [role="button"], nav')) return -Infinity;
    const rect = element.getBoundingClientRect();
    const width = Math.max(document.documentElement.clientWidth, window.innerWidth);
    const height = Math.max(document.documentElement.clientHeight, window.innerHeight);
    if (rect.left < width * 0.28 || rect.top < 38 || rect.top > Math.min(height * 0.48, 340)) return -Infinity;

    let score = 4;
    if (rect.left > width * 0.38) score += 2;
    if (rect.top >= 65 && rect.top <= 260) score += 2;
    if (hasChatContext(element)) score += 3;
    if (element.closest("a")) score -= 4;

    const parentText = normalizeText(element.parentElement?.parentElement?.innerText);
    if (/招聘|HR|人事|经理|有限公司|集团/iu.test(parentText)) score += 2;
    if (parentText.length > 100) score -= 1;
    if (name === normalizeText(element.textContent)) score += 1;
    return score;
  }

  function findNameInsideRow(row) {
    const rowRect = row.getBoundingClientRect();
    const rowBottom = rowRect.top + rowRect.height * 0.68;
    const elements = [row, ...row.querySelectorAll("span, div, p, strong, b")];
    const candidates = [];
    const seen = new Set();

    for (const element of elements) {
      if (!isVisible(element)) continue;
      const name = core.normalizeNameCandidate(element.innerText || element.textContent);
      if (!name) continue;
      const rect = element.getBoundingClientRect();
      if (rect.top < rowRect.top || rect.top > rowBottom || rect.left < rowRect.left) continue;
      const key = `${name}:${Math.round(rect.left / 4)}:${Math.round(rect.top / 4)}`;
      if (seen.has(key)) continue;
      seen.add(key);

      let score = 5;
      if (rect.top <= rowRect.top + rowRect.height * 0.42) score += 3;
      if (rect.left <= rowRect.left + rowRect.width * 0.58) score += 2;
      const named = hasNameContext(element);
      if (named) score += 6;
      if (element.closest("a, button, [role=\"button\"]")) score -= 3;
      candidates.push({ name, score, named, top: rect.top, left: rect.left });
    }

    candidates.sort((a, b) => b.score - a.score || a.top - b.top || a.left - b.left);
    return candidates[0] ?? null;
  }

  function findSelectedConversationName() {
    const width = Math.max(document.documentElement.clientWidth, window.innerWidth);
    const marked = document.querySelectorAll(
      '[aria-selected="true"], [aria-current="true"], [aria-current="page"], [class*="active"], [class*="selected"]'
    );
    const rows = [];
    const seen = new Set();

    for (const element of marked) {
      if (!isVisible(element)) continue;
      if (element.closest('[role="tablist"], [role="tab"], nav') ||
          /^(全部|未读|新招呼|仅沟通|更多)(?:\s*\d+)?$/u.test(normalizeText(element.innerText || element.textContent))) continue;
      if (!/(?:^|[\s_-])(?:active|selected)(?:$|[\s_-])/iu.test(element.className) &&
          element.getAttribute("aria-selected") !== "true" &&
          !["true", "page"].includes(element.getAttribute("aria-current"))) continue;
      let row = element;
      for (let depth = 0; row && row !== document.body && depth < 6; depth += 1, row = row.parentElement) {
        const rect = row.getBoundingClientRect();
        if (rect.left > width * 0.42 || rect.width < 160 || rect.width > width * 0.48 || rect.height < 48 || rect.height > 180 || rect.top < 45) continue;

        const candidate = findNameInsideRow(row);
        if (!candidate) continue;
        const {name, named} = candidate;
        const key = `${name}:${Math.round(rect.left / 4)}:${Math.round(rect.top / 4)}:${Math.round(rect.width / 4)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push({ name, score: (named ? 10 : 0) + (hasChatContext(row) ? 3 : 0), top: rect.top });
      }
    }

    rows.sort((a, b) => b.score - a.score || a.top - b.top);
    return rows[0]?.name ?? null;
  }

  function findConversationName() {
    const selectedName = findSelectedConversationName();
    if (selectedName) return selectedName;

    const elements = document.querySelectorAll('[class*="name" i], [id*="name" i], [class*="name" i] > span');
    const candidates = [];
    const seen = new Set();

    for (const element of elements) {
      if (!isVisible(element)) continue;
      const name = core.normalizeNameCandidate(element.innerText || element.textContent);
      if (!name) continue;
      const rect = element.getBoundingClientRect();
      const key = `${name}:${Math.round(rect.left / 4)}:${Math.round(rect.top / 4)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const score = candidateNameScore(element, name);
      if (Number.isFinite(score)) candidates.push({ name, score, top: rect.top, left: rect.left });
    }

    candidates.sort((a, b) => b.score - a.score || a.top - b.top || a.left - b.left);
    return candidates[0]?.name ?? null;
  }

  function getEditorText(element) {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) return element.value;
    return element.innerText || element.textContent || "";
  }

  function hasDraft(editor) {
    return Boolean(normalizeText(getEditorText(editor)) ||
      editor.querySelector?.("img, video, audio, [contenteditable=false]"));
  }

  function findMessageEditor() {
    const editors = document.querySelectorAll(
      'textarea, input[type="text"], [contenteditable="true"], [contenteditable="plaintext-only"], [role="textbox"]'
    );
    const candidates = [];
    const width = Math.max(document.documentElement.clientWidth, window.innerWidth);
    const height = Math.max(document.documentElement.clientHeight, window.innerHeight);

    for (const element of editors) {
      if (!isVisible(element) || element.disabled || element.readOnly) continue;
      if (!(element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement ||
            element.isContentEditable)) continue;
      const rect = element.getBoundingClientRect();
      if (rect.left < width * 0.25 || rect.top < height * 0.45) continue;
      const metadata = `${element.className ?? ""} ${element.id ?? ""} ${element.getAttribute("placeholder") ?? ""} ${element.getAttribute("aria-label") ?? ""}`;
      let score = rect.top / Math.max(height, 1);
      if (/chat|message|editor|input|消息|发送/iu.test(String(metadata))) score += 2;
      if (element.matches("textarea, [contenteditable], [role=\"textbox\"]")) score += 1;
      if (hasChatContext(element)) score += 1;
      candidates.push({ element, score });
    }

    candidates.sort((a, b) => b.score - a.score);
    return candidates[0]?.element ?? null;
  }

  function setEditorText(element, value) {
    element.focus();
    if (!element.isConnected || hasDraft(element)) return false;

    if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
      const prototype = element instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
      if (setter) setter.call(element, value);
      else element.value = value;
    } else {
      element.textContent = value;
    }

    element.dispatchEvent(new InputEvent("input", {
      bubbles: true,
      inputType: "insertText",
      data: value
    }));
    element.dispatchEvent(new Event("change", { bubbles: true }));

    if (element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement) {
      const end = element.value.length;
      element.setSelectionRange(end, end);
      return true;
    }

    if (element.isContentEditable) {
      const range = document.createRange();
      range.selectNodeContents(element);
      range.collapse(false);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    }
    return true;
  }

  function findSendButton(editor) {
    const rect = editor.getBoundingClientRect();
    const candidates = [...document.querySelectorAll(
      'button, [role="button"], input[type="submit"], input[type="button"]'
    )].filter(button => {
      if (!isVisible(button) || button.disabled || button.getAttribute("aria-disabled") === "true") return false;
      const label = normalizeText(button.innerText || button.value || button.getAttribute("aria-label"));
      if (!/^(?:发送|发送消息)$/u.test(label)) return false;
      const bounds = button.getBoundingClientRect();
      return bounds.right >= rect.right - 110 &&
        bounds.left <= rect.right + 130 &&
        bounds.top >= rect.top - 80 &&
        bounds.top <= rect.bottom + 240;
    });
    return candidates.length === 1 ? candidates[0] : null;
  }

  async function deliverIfEnabled(editor, name, message, honorific) {
    // Give the site's own framework one render turn to accept the input event.
    // Add a random jitter so the send timing isn't a fixed, recognizable value.
    const delay = 120 + Math.random() * 120;
    await new Promise(resolve => setTimeout(resolve, delay));
    try {
      const latest = core.settingsFromStorage(
        await chrome.storage.local.get([core.STORAGE_KEYS.deliveryEnabled, core.STORAGE_KEYS.honorific])
      );
      if (!latest.deliveryEnabled || latest.honorific !== honorific) return;
    } catch {
      return;
    }
    if (!isChatPage() || !editor.isConnected || editor !== findMessageEditor() ||
        (editor.isContentEditable ? editor.textContent : editor.value) !== message ||
        name !== findConversationName()) return;
    findSendButton(editor)?.click();
  }

  let retryTimer = null;
  let observer = null;
  let filling = false;

  function stopWatching() {
    clearInterval(retryTimer);
    retryTimer = null;
    observer?.disconnect();
    observer = null;
  }

  async function attemptFill() {
    if (!readPendingClick()) return stopWatching();
    if (!isChatPage() || filling) return;
    const editor = findMessageEditor();
    if (!editor) return;
    if (hasDraft(editor)) {
      clearPendingClick();
      return stopWatching();
    }
    const name = findConversationName();
    if (!name) return;
    // Consume this click once. If the conversation changes while waiting, abort.
    filling = true;
    clearPendingClick();
    stopWatching();
    try {
      let settings = core.defaultSettings();
      try {
        const stored = await chrome.storage.local.get(Object.values(core.STORAGE_KEYS));
        settings = core.settingsFromStorage(stored);
      } catch {
        // If local settings cannot be read, use only the greeting.
      }
      if (!isChatPage() || !editor.isConnected || editor !== findMessageEditor() ||
          hasDraft(editor) || name !== findConversationName()) return;
      const message = core.composeGreeting(name, settings);
      if (!message || !setEditorText(editor, message)) return;
      if (settings.deliveryEnabled) await deliverIfEnabled(editor, name, message, settings.honorific);
    } finally {
      filling = false;
    }
  }

  let scheduled = false;
  function scheduleAttempt() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      attemptFill();
    }, 180);
  }

  function startWatching() {
    if (observer || !document.body || !readPendingClick()) return;
    observer = new MutationObserver(scheduleAttempt);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    retryTimer = setInterval(attemptFill, 900);
    attemptFill();
  }

  if (window.navigation && performance.getEntriesByType("navigation")[0]?.type === "back_forward") restoreOnBack();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", startWatching, { once: true });
  } else {
    startWatching();
  }
})();
