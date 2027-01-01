// 启动图标 (owner 2026-12-19: 「做一个小的开启图标，只要 App 图标，在加载所有东西之前」): the app icon in the middle of
// the window until the app's first frame replaces it (React clears #root on its first render). A classic script run
// before the bundle: it applies what the last run kept (lib/bootSplash) — the window colour kept for the scheme in
// effect now (the theme setting, or the OS's under 跟随系统) while that scheme's palette is unchanged, and the chosen
// 外观 → 应用图标 style's picture while it is still the chosen style and a real PNG within the limit (the same check as
// lib/bootSplash validBootIcon). Otherwise the page's own colours and the bundled default icon stay; a kept picture
// that fails to decode is dropped and the default comes back. No network use.
(function () {
  var DEFAULT_ICON = "./boot-icon.png";
  var PREFIX = "data:image/png;base64,";
  var MAX = 200000;
  function get(key) {
    try {
      return localStorage.getItem(key);
    } catch (e) {
      return null;
    }
  }
  function drop() {
    try {
      localStorage.removeItem("cutex-desktop.bootIcon");
      localStorage.removeItem("cutex-desktop.bootIconStyle");
    } catch (e) {
      // storage off
    }
  }
  function validIcon(url) {
    if (typeof url !== "string" || url.length > MAX || url.indexOf(PREFIX) !== 0) return false;
    var data = url.slice(PREFIX.length);
    if (data.length < 24 || data.length % 4 !== 0 || !/^[A-Za-z0-9+\/]+={0,2}$/.test(data)) return false;
    var head;
    try {
      head = atob(data.slice(0, 24));
    } catch (e) {
      return false;
    }
    var sig = [137, 80, 78, 71, 13, 10, 26, 10];
    for (var i = 0; i < sig.length; i++) if (head.charCodeAt(i) !== sig[i]) return false;
    return head.slice(12, 16) === "IHDR";
  }
  try {
    var splash = document.getElementById("boot-splash");
    var theme = get("cutex-desktop.theme");
    var scheme = theme === "light" || theme === "dark" ? theme : window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    var kept = /^(#[0-9a-f]{6}) (.*)$/i.exec(get("cutex-desktop.bootBackground." + scheme) || "");
    var palette = get(scheme === "dark" ? "cutex-desktop.darkPalette" : "cutex-desktop.lightPalette") || "";
    if (splash && kept && kept[2] === palette) splash.style.background = kept[1];
    var img = document.getElementById("boot-splash-icon");
    var style = get("cutex-desktop.bootIconStyle");
    var url = get("cutex-desktop.bootIcon");
    if (img && style && style === get("cutex-desktop.appIcon") && validIcon(url)) {
      img.onerror = function () {
        img.onerror = null;
        img.src = DEFAULT_ICON;
        drop();
      };
      img.src = url;
    }
  } catch (e) {
    // storage off: the defaults
  }
})();
