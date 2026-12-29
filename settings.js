(() => {
  "use strict";
  const core = globalThis.BossGreetingCore;
  const keys = core.STORAGE_KEYS;

  // A field belongs to its latest edit until that write succeeds. A notification
  // about a previous snapshot must not undo edits that have already been typed.
  globalThis.BossGreetingSettings = async function connect(storage, render) {
    const initial = await storage.local.get(Object.values(keys));
    let state = core.settingsFromStorage(initial);
    let saveTail = Promise.resolve();
    const pending = new Map();
    const failed = new Set();

    function refresh() {
      render(state, failed.size ? "error" : pending.size ? "saving" : "saved");
    }

    storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      const patch = {};
      for (const [key, storageKey] of Object.entries(keys)) {
        if (changes[storageKey] && !pending.has(key) && !failed.has(key)) {
          patch[key] = changes[storageKey].newValue;
        }
      }
      if (Object.keys(patch).length) {
        state = core.sanitizeSettings({ ...state, ...patch });
        refresh();
      }
    });

    async function save(patch) {
      const fields = Object.keys(patch);
      if (!fields.length) return;
      const ticket = Symbol();
      state = core.sanitizeSettings({ ...state, ...patch });
      const data = {};
      for (const field of fields) {
        data[keys[field]] = state[field];
        pending.set(field, ticket);
        failed.delete(field);
      }
      refresh();
      try {
        // Start the write immediately, even when the popup is about to close.
        const operation = saveTail.then(() => storage.local.set(data));
        // Retain the queue if an earlier storage write rejects.
        saveTail = operation.catch(() => {});
        await operation;
      } catch {
        for (const field of fields) {
          if (pending.get(field) === ticket) failed.add(field);
        }
      } finally {
        for (const field of fields) {
          if (pending.get(field) === ticket) pending.delete(field);
        }
        refresh();
      }
    }

    refresh();
    return {
      get: () => state,
      save,
      retry: () => save(Object.fromEntries([...failed].map(key => [key, state[key]])))
    };
  };
})();
