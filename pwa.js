/* 註冊 Service Worker，並提供「安裝成 App」功能 */
(function () {
  let dp = null;
  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); dp = e; document.dispatchEvent(new Event("pwa-ready")) });
  window.addEventListener("appinstalled", () => { dp = null; document.dispatchEvent(new Event("pwa-installed")) });
  window.canInstall = () => !!dp;
  window.isStandalone = () => (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  window.installApp = async () => { if (!dp) return false; dp.prompt(); const r = await dp.userChoice; dp = null; return r.outcome === "accepted" };
  if ("serviceWorker" in navigator && /^https?:/.test(location.protocol)) {
    window.addEventListener("load", async () => {
      try {
        const registration = await navigator.serviceWorker.register("sw.js");
        await registration.update();
      } catch (_) {}
    });
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && navigator.serviceWorker.controller)
        navigator.serviceWorker.controller.postMessage({ type: "UPDATE" });
    });
    navigator.serviceWorker.addEventListener("controllerchange", () => location.reload());
  }
})();
