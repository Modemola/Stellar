// Written into the top of every page (vite.config.js), so it runs even when
// nothing else arrives. A host can refuse one of our files (some answer busy
// visitors with a security check a script can't pass), or a connection can
// drop it. The page would then say "Checking…" for ever, under a "Live" sign.
// So: load the page once more, and if that doesn't help, say so and offer the
// other copy of the app.
(() => {
  const MAIN = "https://stellar-pause.vercel.app/", BACKUP = "https://modemola.github.io/Stellar/";
  const KEY = "pause.reloaded", SLOW = 25_000, PAUSE = 1500;
  let done = false, bar;

  /** Reload, unless we just did. (Storage may be blocked: then never.) */
  const again = () => {
    try {
      if (!navigator.onLine || Date.now() - Number(sessionStorage.getItem(KEY)) < 60_000) return false;
      sessionStorage.setItem(KEY, Date.now());
      return true;
    } catch { return false; }
  };

  const tell = (broken) => {
    if (done) return;
    if (document.readyState === "loading") { setTimeout(tell, 100, broken); return; }
    if (broken) { // nothing on the page has been checked: take back every "live"
      document.body.classList.add("offline");
      for (const e of document.querySelectorAll("[data-unloaded]")) e.textContent = e.dataset.unloaded;
    }
    bar?.remove();
    const button = "display:inline-block;margin:10px 8px 0 0;padding:12px 16px;border:0;border-radius:12px;font:inherit;text-decoration:none;cursor:pointer;";
    bar = document.createElement("div");
    bar.id = "unloaded";
    bar.setAttribute("role", "alert");
    bar.style.cssText = "position:fixed;left:16px;right:16px;bottom:16px;z-index:60;max-width:560px;margin:0 auto;padding:16px;border-radius:16px;background:#8f2416;color:#fff;font:600 15px/1.45 system-ui,sans-serif";
    bar.textContent = broken ? "Part of this page didn't load, so it can't work yet." : "This page is taking unusually long to load.";
    const retry = document.createElement("button");
    retry.style.cssText = button + "background:#fff;color:#141414";
    retry.textContent = "Try again";
    retry.onclick = () => location.reload();
    const copy = document.createElement("a");
    copy.style.cssText = button + "color:#fff;box-shadow:inset 0 0 0 1.5px #fff";
    copy.textContent = "Open another copy";
    copy.href = (location.href.startsWith(BACKUP) ? MAIN : BACKUP) + location.pathname.split("/").pop() + location.search;
    bar.append(document.createElement("br"), retry, copy);
    document.body.append(bar);
  };

  const slow = setTimeout(tell, SLOW, false);
  let failed = false;
  addEventListener("error", ({ target: t }) => {
    if (failed || !(t.tagName === "SCRIPT" || (t.tagName === "LINK" && t.rel === "stylesheet"))) return;
    failed = true;
    clearTimeout(slow);
    if (again()) setTimeout(() => location.reload(), PAUSE); else tell(true);
  }, true);
  // By now every script and style of the page has run, or has failed.
  addEventListener("DOMContentLoaded", () => {
    if (failed) return;
    done = true;
    clearTimeout(slow);
    bar?.remove();
    try { sessionStorage.removeItem(KEY); } catch { /* storage is blocked */ }
  });
})();
