(async () => {
  "use strict";
  const core = globalThis.BossGreetingCore;
  const byId = id => document.getElementById(id);
  const list = byId("phrase-list");
  const template = byId("phrase-template");
  const rows = new Map();
  const dialog = byId("remove-dialog");
  let removingId = "";

  byId("cancel-delete").onclick = () => dialog.close();
  // Resolve edits by ID against the current list. Never retain a phrase object
  // in handlers: storage acknowledgments and edits may replace that object.
  function edit(id, patch) {
    const phrases = store.get().phrases.map(item => item.id === id ? {...item, ...patch} : item);
    store.save({phrases});
  }

  function makeRow(id) {
    const row = template.content.firstElementChild.cloneNode(true);
    const enabled = row.querySelector(".enabled");
    const text = row.querySelector("textarea");
    const choice = row.querySelector(".preference");
    enabled.onchange = () => edit(id, {enabled: enabled.checked});
    text.oninput = () => edit(id, {text: text.value});
    choice.onchange = () => edit(id, {weight: Number(choice.value)});
    row.querySelector(".remove").onclick = () => {
      removingId = id;
      byId("to-delete").textContent = text.value.trim() || "这条话术还没有填写内容。";
      dialog.showModal();
    };
    rows.set(id, row);
    list.append(row);
    return row;
  }

  function render(state) {
    const phrases = state.phrases;
    const available = phrases.filter(core.isAvailable);
    const total = core.totalWeight(available);
    const ids = new Set(phrases.map(item => item.id));
    const random = state.mode === "random";
    byId("count").textContent = phrases.length ? available.length + " / " + phrases.length + " 条可用" : "";
    byId("empty").hidden = phrases.length > 0;
    byId("random-tools").hidden = !random || phrases.length === 0;
    byId("equal").disabled = !phrases.some(item => item.weight !== 1);

    for (const [id, row] of rows) {
      if (!ids.has(id)) {
        row.remove();
        rows.delete(id);
      }
    }
    phrases.forEach((item, index) => {
      const row = rows.get(item.id) ?? makeRow(item.id);
      if (list.children[index] !== row) list.insertBefore(row, list.children[index] ?? null);
      const label = "话术 " + String(index + 1).padStart(2, "0");
      const usable = core.isAvailable(item);
      const isFixed = state.mode === "fixed" && item.id === state.fixedPhraseId && usable;
      row.classList.toggle("off", !item.enabled);
      row.classList.toggle("fixed", isFixed);
      row.querySelector(".enabled").checked = item.enabled;
      row.querySelector(".number").textContent = label;
      row.querySelector(".row-note").textContent = isFixed ? "固定使用" :
        !item.enabled ? "已停用" : !usable ? "待填写" : "";
      row.querySelector(".remove").setAttribute("aria-label", "删除" + label);
      const text = row.querySelector("textarea");
      text.setAttribute("aria-label", label + "正文");
      if (text.value !== item.text) text.value = item.text;

      row.querySelector(".row-foot").hidden = !random;
      if (!random) return;
      const choice = row.querySelector(".preference");
      choice.setAttribute("aria-label", label + "抽取偏好");
      choice.disabled = !item.enabled;
      // Preserve arbitrary positive weights from older versions until changed.
      const legacy = choice.querySelector("[data-legacy]");
      if (![1, 2, 3].includes(item.weight)) {
        const option = legacy ?? new Option();
        option.dataset.legacy = "true";
        option.value = String(item.weight);
        option.textContent = "自定义 (" + item.weight + ")";
        if (!legacy) choice.append(option);
      } else {
        legacy?.remove();
      }
      choice.value = String(item.weight);
      const percent = usable && total ? 100 * item.weight / total : 0;
      row.querySelector(".bar span").style.width = percent + "%";
      const output = row.querySelector(".probability");
      output.textContent = percent > 0 && percent < 0.05 ? "<0.1%" : Math.round(percent * 10) / 10 + "%";
      output.title = "预计抽取概率";
    });
  }

  const store = await globalThis.startGreetingUI(render);
  if (!store) return;
  // The phrase list is stored together. A second open page can still preview
  // changes and switch modes, but must not write an outdated copy of the list.
  const library = document.querySelector(".library");
  const notice = byId("editing-elsewhere");
  if (navigator.locks) {
    const waiting = setTimeout(() => { notice.hidden = false; }, 150);
    navigator.locks.request("greeting-phrase-editor", () => {
      clearTimeout(waiting);
      notice.hidden = true;
      library.inert = false;
      return new Promise(release => {
        window.addEventListener("pagehide", () => {
          library.inert = true;
          release();
        }, {once: true});
      });
    }).catch(() => {
      clearTimeout(waiting);
      notice.hidden = false;
      notice.textContent = "暂时无法编辑话术，请关闭其他设置页并刷新。";
    });
    window.addEventListener("pageshow", event => {
      if (event.persisted) location.reload();
    });
  } else {
    library.inert = false;
  }
  byId("add").onclick = () => {
    const item = {id: crypto.randomUUID(), enabled: true, text: "", weight: 1};
    store.save({phrases: [...store.get().phrases, item]});
    rows.get(item.id).querySelector("textarea").focus();
  };
  byId("equal").onclick = () => {
    store.save({phrases: store.get().phrases.map(item => ({...item, weight: 1}))});
  };
  byId("confirm-delete").onclick = () => {
    store.save({phrases: store.get().phrases.filter(item => item.id !== removingId)});
    dialog.close();
  };
})();
