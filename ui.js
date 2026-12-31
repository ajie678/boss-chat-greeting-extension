(() => {
  "use strict";
  const core = globalThis.BossGreetingCore;
  const byId = id => document.getElementById(id);

  // Keep the popup's SVG paths inline. External <use> references can hold
  // Edge's native popup at readyState "interactive" while it is still hidden.
  const randomIcon = '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M3 6h2c5 0 7 12 12 12h4m-3-3 3 3-3 3M3 18h2c2 0 3-1 4.5-3M14 9c1.5-2 2-3 4-3h3m-3-3 3 3-3 3"/></svg>';

  // Only static controls go into this template. All user text uses textContent or value.
  byId("controls").innerHTML = `<section class="panel modes" aria-labelledby="mode-title">
        <h2 id="mode-title">开场方式</h2>
        <div class="choices" role="radiogroup" aria-labelledby="mode-title">
          <label><svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.5 6 0 0 1 15 0"/></svg>仅称呼<input type="radio" name="mode" value="greetingOnly"></label>
          <label><svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M20 11c0 4-3 7-7 7H9l-5 3v-9C4 7 7 4 12 4s8 3 8 7Zm-12 0h8"/></svg>固定一句<input type="radio" name="mode" value="fixed"></label>
          <label>${randomIcon}随机一句<input type="radio" name="mode" value="random"></label>
        </div>
        <div id="fixed-wrap" hidden><label for="fixed-phrase">固定使用</label><select id="fixed-phrase"></select></div>
        <p class="small" id="hint"></p>
        <label class="honorific-choice" for="honorific"><span>称呼后缀</span><input id="honorific" type="text" maxlength="12" autocomplete="off" placeholder="仅姓氏"><span class="small">留空只称姓</span></label>
        <label class="delivery-choice"><input type="checkbox" id="delivery-enabled"><span>点击「立即沟通」后自动发送</span></label>
        <p class="small delivery-warning" id="delivery-status"></p>
        <label class="delivery-choice"><input type="checkbox" id="restore-expectation" aria-describedby="return-hint"><span>返回时恢复求职期望</span></label>
        <p class="small" id="return-hint">从聊天页后退时，若回到「推荐」，自动切回沟通前选中的求职期望。</p>
      </section>
      <section class="panel preview" aria-labelledby="preview-title">
        <div class="row-head"><h2 id="preview-title">草稿预览</h2><button class="link" type="button" id="next" hidden>${randomIcon}换一句</button></div>
        <div class="sample"><p id="preview-text" aria-live="polite"></p></div>
        <p class="small">X 代表联系人姓名的第一个字。</p>
      </section>
      <dialog id="send-confirm" aria-labelledby="send-title">
        <h2 id="send-title">启用自动发送？</h2>
        <p>以后点击「立即沟通」时，扩展将尝试直接发送开场消息。即使只填称呼，也可能发出。请先核对预览。</p>
        <label class="confirm-ack"><input id="send-ack" type="checkbox">我了解这会向招聘方发送消息</label>
        <div class="actions"><button id="cancel-auto-send" type="button">暂不开启</button><button id="confirm-auto-send" class="danger" type="button" disabled>启用自动发送</button></div>
      </dialog>`;
  const status = byId("status");
  const retry = byId("retry");
  const fixed = byId("fixed-phrase");
  const modes = document.querySelectorAll('input[name="mode"]');
  const preview = byId("preview-text");
  const honorific = byId("honorific");
  let composing = false;
  const sendDialog = byId("send-confirm");
  const sendAck = byId("send-ack");
  const sendConfirm = byId("confirm-auto-send");
  let sample = Math.random();

  function renderControls(state) {
    const available = state.phrases.filter(core.isAvailable);
    const isFixed = state.mode === "fixed";
    const random = state.mode === "random";
    const active = available.find(item => item.id === state.fixedPhraseId);
    for (const radio of modes) radio.checked = state.mode === radio.value;
    if (!composing && honorific.value !== state.honorific) honorific.value = state.honorific;
    byId("delivery-enabled").checked = state.deliveryEnabled;
    byId("restore-expectation").checked = state.restoreExpectation;
    byId("delivery-status").textContent = state.deliveryEnabled
      ? "已开启，符合条件时会直接发送给招聘方。"
      : "当前只填草稿，由你确认发送。";
    byId("fixed-wrap").hidden = !isFixed;
    if (isFixed) {
      const placeholder = new Option(available.length ? "请选择固定话术" : "没有可用话术", "");
      placeholder.disabled = true;
      const options = [];
      state.phrases.forEach((phrase, index) => {
        if (!core.isAvailable(phrase)) return;
        const text = Array.from(phrase.text.trim().replace(/\s+/gu, " "));
        const label = (index + 1) + ". " + text.slice(0, 32).join("") + (text.length > 32 ? "…" : "");
        options.push(new Option(label, phrase.id));
      });
      fixed.replaceChildren(placeholder, ...options);
      fixed.disabled = !available.length;
      fixed.value = active?.id ?? "";
    }
    let hint = "保留已写好的话术，只填入称呼。";
    if (isFixed || random) {
      if (!available.length) hint = "没有已启用的非空话术，当前只填称呼。";
      else if (isFixed) hint = active ? "每次都追加选中的这一句。" : "请选择一条可用话术，当前只填称呼。";
      else hint = "每次从 " + available.length + " 条可用话术中抽取一句。";
    }
    byId("hint").textContent = hint;
    byId("next").hidden = !random || available.length < 2;
    const message = core.previewGreeting(state, sample);
    if (preview.textContent !== message) preview.textContent = message;
  }

  globalThis.startGreetingUI = async function start(renderList = () => {}) {
    let store;
    try {
      store = await globalThis.BossGreetingSettings(chrome.storage, (state, phase) => {
        renderControls(state);
        renderList(state);
        status.dataset.state = phase;
        status.textContent = {saved: "已保存到本机", saving: "正在保存…", error: "保存失败，请重试"}[phase];
        retry.hidden = phase !== "error";
      });
    } catch (error) {
      status.dataset.state = "error";
      status.textContent = "设置读取失败";
      retry.hidden = false;
      retry.onclick = () => location.reload();
      console.error(error);
      return null;
    }
    retry.onclick = () => store.retry();
    for (const radio of modes) {
      radio.addEventListener("change", () => {
        if (radio.checked) store.save({mode: radio.value});
      });
    }
    fixed.addEventListener("change", () => store.save({fixedPhraseId: fixed.value}));
    function saveHonorific() {
      if (composing) return;
      const value = core.normalizeHonorific(honorific.value);
      if (value !== honorific.value) honorific.value = value;
      if (value !== store.get().honorific) store.save({honorific: value});
    }
    honorific.addEventListener("compositionstart", () => { composing = true; });
    honorific.addEventListener("compositionend", () => { composing = false; saveHonorific(); });
    honorific.addEventListener("input", saveHonorific);
    byId("restore-expectation").onchange = event => store.save({restoreExpectation: event.target.checked});
    byId("delivery-enabled").addEventListener("change", event => {
      const checkbox = event.currentTarget;
      if (!checkbox.checked) {
        store.save({deliveryEnabled: false});
        return;
      }
      checkbox.checked = false;
      sendAck.checked = false;
      sendConfirm.disabled = true;
      sendDialog.showModal();
    });
    sendAck.addEventListener("change", () => {
      sendConfirm.disabled = !sendAck.checked;
    });
    byId("cancel-auto-send").addEventListener("click", () => sendDialog.close());
    sendDialog.addEventListener("close", () => {
      sendAck.checked = false;
      sendConfirm.disabled = true;
      byId("delivery-enabled").checked = store.get().deliveryEnabled;
    });
    sendConfirm.addEventListener("click", () => {
      if (!sendAck.checked) return;
      store.save({deliveryEnabled: true});
      sendDialog.close();
    });
    byId("next").addEventListener("click", () => {
      // Cycle through examples without changing the actual random draw for a chat.
      const state = store.get();
      const choices = state.phrases.filter(core.isAvailable);
      const last = core.choosePhrase(state, sample);
      const next = (choices.findIndex(item => item.id === last?.id) + 1) % choices.length;
      const prior = core.totalWeight(choices.slice(0, next));
      sample = (prior + choices[next].weight / 2) / core.totalWeight(choices);
      renderControls(state);
    });
    byId("app").inert = false;
    return store;
  };
})();
