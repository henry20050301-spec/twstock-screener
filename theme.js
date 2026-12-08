/* 淺色／深色主題：預設淺色，選擇會記在這個瀏覽器。請放在 <head> 內，才不會閃一下錯的顏色。 */
(function () {
  var K = "theme", root = document.documentElement, t = "light";
  try { var s = localStorage.getItem(K); if (s === "dark" || s === "light") t = s; } catch (e) {}
  function apply(v) {
    t = v; root.setAttribute("data-theme", v);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", v === "dark" ? "#171b28" : "#e9e9eb");
    var b = document.querySelector(".tgl");
    if (b) { b.textContent = v === "dark" ? "☀" : "☾"; b.setAttribute("aria-label", v === "dark" ? "切換成淺色模式" : "切換成深色模式"); b.title = b.getAttribute("aria-label"); }
  }
  root.setAttribute("data-theme", t);
  window.setTheme = function (v) { try { localStorage.setItem(K, v); } catch (e) {} apply(v); };
  window.getTheme = function () { return t; };
  document.addEventListener("DOMContentLoaded", function () {
    var host = document.querySelector(".top .in");
    if (host && !host.querySelector(".tgl")) {
      var b = document.createElement("button");
      b.className = "tgl"; b.type = "button";
      b.onclick = function () { window.setTheme(t === "dark" ? "light" : "dark"); };
      host.appendChild(b);
    }
    apply(t);
  });
})();
