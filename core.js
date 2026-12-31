(() => {
  "use strict";

  const nonPersonLabels = new Set([
    "查看职位",
    "职位详情",
    "查看更多",
    "立即沟通",
    "收藏",
    "举报",
    "更多",
    "在线",
    "消息",
    "不合适",
    "全部", "未读", "新招呼", "仅沟通", "联系人", "常用语",
    "招聘经理", "招聘专员", "人事经理", "人事专员", "在线客服",
    "发简历", "换电话", "换微信", "发送", "已读", "已送达"
  ]);
  const validModes = new Set(["greetingOnly", "fixed", "random"]);
  const DEFAULT_HONORIFIC = "经理";
  const STORAGE_KEYS = Object.freeze({
    mode: "bossGreetingMode",
    fixedPhraseId: "bossGreetingFixedPhraseId",
    phrases: "bossGreetingPhrases",
    deliveryEnabled: "bossGreetingAutoSend",
    restoreExpectation: "bossGreetingRestoreExpectation",
    honorific: "bossGreetingHonorific"
  });

  function defaultSettings() {
    return sanitizeSettings({});
  }

  function sanitizeSettings(value) {
    const source = value && typeof value === "object" ? value : {};
    const phrases = Array.isArray(source.phrases)
      ? source.phrases
          .filter((phrase) => phrase && typeof phrase === "object")
          .map((phrase) => {
            const weight = Number(phrase.weight);
            return {
              id: String(phrase.id ?? "").trim(),
              text: typeof phrase.text === "string" ? phrase.text : "",
              enabled: phrase.enabled === true,
              weight: Number.isFinite(weight) && weight > 0 ? weight : 1
            };
          })
          .filter((phrase) => phrase.id)
      : [];

    return {
      mode: validModes.has(source.mode) ? source.mode : "greetingOnly",
      fixedPhraseId: String(source.fixedPhraseId ?? "").trim(),
      phrases,
      deliveryEnabled: source.deliveryEnabled === true,
      restoreExpectation: source.restoreExpectation === true,
      honorific: normalizeHonorific(source.honorific)
    };
  }

  function settingsFromStorage(value) {
    const source = value && typeof value === "object" ? value : {};
    return sanitizeSettings({
      mode: source[STORAGE_KEYS.mode],
      fixedPhraseId: source[STORAGE_KEYS.fixedPhraseId],
      phrases: source[STORAGE_KEYS.phrases],
      deliveryEnabled: source[STORAGE_KEYS.deliveryEnabled],
      restoreExpectation: source[STORAGE_KEYS.restoreExpectation],
      honorific: source[STORAGE_KEYS.honorific]
    });
  }

  function normalizeHonorific(value) {
    if (typeof value !== "string") return DEFAULT_HONORIFIC;
    return Array.from(value.replace(/\s+/gu, "")).slice(0, 12).join("").replace(/[,，]+$/u, "");
  }

  function normalizeNameCandidate(value) {
    const text = String(value ?? "").replace(/\s+/gu, " ").trim();
    return /^\p{Script=Han}{2,4}$/u.test(text) && !nonPersonLabels.has(text) ? text : null;
  }

  function salutation(initial, honorific) {
    return initial + normalizeHonorific(honorific) + "，";
  }

  function greetingForName(name, honorific) {
    const candidate = normalizeNameCandidate(name);
    return candidate ? salutation(Array.from(candidate)[0], honorific) : null;
  }

  function isAvailable(phrase) {
    return phrase.enabled && phrase.text.trim().length > 0;
  }

  function choosePhrase(settingsValue, randomValue = Math.random()) {
    const settings = sanitizeSettings(settingsValue);
    const enabled = settings.phrases.filter(isAvailable);

    if (settings.mode === "fixed") {
      return enabled.find((phrase) => phrase.id === settings.fixedPhraseId) ?? null;
    }
    if (settings.mode !== "random" || enabled.length === 0) return null;

    const value = Number.isFinite(Number(randomValue))
      ? Math.min(Math.max(Number(randomValue), 0), 1)
      : 0;
    const target = value * totalWeight(enabled);
    let cumulativeWeight = 0;
    for (const phrase of enabled) {
      cumulativeWeight += phrase.weight;
      if (target < cumulativeWeight) return phrase;
    }
    return enabled[enabled.length - 1] ?? null;
  }

  function totalWeight(phrases) {
    return phrases.reduce((sum, phrase) => sum + phrase.weight, 0);
  }

  function composeGreeting(name, settingsValue, randomValue = Math.random()) {
    const greeting = greetingForName(name, settingsValue?.honorific);
    if (!greeting) return null;
    return greeting + (choosePhrase(settingsValue, randomValue)?.text ?? "");
  }

  function previewGreeting(settings, randomValue) {
    return salutation("X", settings?.honorific) + (choosePhrase(settings, randomValue)?.text ?? "");
  }

  globalThis.BossGreetingCore = Object.freeze({
    normalizeNameCandidate,
    greetingForName,
    STORAGE_KEYS,
    defaultSettings,
    sanitizeSettings,
    settingsFromStorage,
    normalizeHonorific,
    isAvailable,
    previewGreeting,
    choosePhrase,
    totalWeight,
    composeGreeting
  });
})();
