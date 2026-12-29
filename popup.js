(() => {
  "use strict";
  document.getElementById("manage").addEventListener("click", async () => {
    try {
      await chrome.runtime.openOptionsPage();
      window.close();
    } catch {
      const status = document.getElementById("status");
      status.dataset.state = "error";
      status.textContent = "请从扩展详情打开“扩展选项”";
    }
  });
  globalThis.startGreetingUI();
})();
