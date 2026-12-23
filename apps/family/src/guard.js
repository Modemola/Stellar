// Pause must never run inside another site's frame, where a hidden overlay
// could trick a tap on "Let it through" or "Start over". A frame-ancestors
// header depends on the host (GitHub Pages can't send one), so check here,
// before anything else loads.
if (window.top !== window.self) {
  const a = document.createElement("a");
  a.href = location.href; a.target = "_blank"; a.rel = "noopener";
  a.textContent = "Open Pause in its own tab";
  document.documentElement.replaceChildren(a);
  throw new Error("Pause refuses to run inside a frame");
}
