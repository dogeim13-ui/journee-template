/* App — router + orchestration. Imports the feature modules (which self-register
   their renderers and handlers), wires the tab bar, does the first paint. */
import { emitRender, BRAND } from "./core.js";
import "./today.js";
import "./trips.js";
import "./money.js";
import "./copilot.js";
import "./survive.js";
import "./plan.js";
import "./phrasebook.js";
import "./prep.js";
import "./docs.js";
import "./push.js";
/* Ported More-tab tools (each self-registers a launcher card + a sheet) */
import "./discovery.js";
import "./borders.js";
import "./journal.js";
import "./wrapped.js";
import "./settings.js";

const tabs = document.getElementById("tabs");
const sections = [...document.querySelectorAll("section.tab")];

function show(name) {
  sections.forEach(s => s.classList.toggle("active", s.id === "tab-" + name));
  [...tabs.children].forEach(b => { const on = b.dataset.tab === name; b.classList.toggle("active", on); if (b.dataset.tab) b.setAttribute("aria-current", on ? "page" : "false"); });
  window.scrollTo(0, 0);
  window.dispatchEvent(new CustomEvent("buddy:tabshow", { detail: name }));
}

tabs.addEventListener("click", e => { const b = e.target.closest("button[data-tab]"); if (b) show(b.dataset.tab); });
window.addEventListener("buddy:switchtab-today", () => { emitRender(); show("today"); });

/* ───────── Global accessibility behaviours (applied once, app-wide) ───────── */

// Enter/Space activates any div given role="button" (cards, list rows, etc.)
document.addEventListener("keydown", e => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const t = e.target;
  if (t && t.matches && t.matches('div[role="button"]')) { e.preventDefault(); t.click(); }
});

// Escape closes the top-most open overlay via its dismiss control (so each
// module's own teardown runs); overlays (z60) win over slide-up sheets (z50).
document.addEventListener("keydown", e => {
  if (e.key !== "Escape") return;
  const open = document.querySelector(".ptsOverlay.on, .docViewer.on") || document.querySelector(".sheet.open");
  if (!open) return;
  const close = open.querySelector(".sheet-bar button:last-of-type, .docVBar button:last-of-type");
  if (close) close.click(); else open.classList.remove("open", "on");
});

/* Modal focus management: when an overlay opens, make the page chrome `inert`
   (Tab/AT can't reach controls hidden behind it — WCAG 2.4.3), move focus into
   the overlay, and restore it to the opener on close. One global hook; the
   overlays are body-level siblings of the chrome, so they stay interactive. */
const overlaySel = ".sheet.open, .docViewer.on, .ptsOverlay.on";
let _openOverlay = null, _prevFocus = null;
const setChromeInert = on => document.querySelectorAll("section.tab, nav.tabs, .foot")
  .forEach(el => on ? el.setAttribute("inert", "") : el.removeAttribute("inert"));
function syncOverlay() {
  const cur = document.querySelector(overlaySel);
  if (cur && cur !== _openOverlay) {
    _prevFocus = document.activeElement;
    _openOverlay = cur;
    setChromeInert(true);
    const f = cur.querySelector(".sheet-bar button, .docVBar button");
    if (f) requestAnimationFrame(() => { try { f.focus({ preventScroll: true }); } catch (_) {} });
  } else if (!cur && _openOverlay) {
    _openOverlay = null;
    setChromeInert(false);
    if (_prevFocus && _prevFocus.isConnected) { try { _prevFocus.focus({ preventScroll: true }); } catch (_) {} }
    _prevFocus = null;
  }
}
new MutationObserver(syncOverlay).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["class"] });

/* apply the brand name everywhere it's referenced (title + any [data-brand] node) */
function applyBrand() {
  document.title = BRAND.name;
  document.querySelectorAll('[data-brand="name"]').forEach(el => el.textContent = BRAND.name);
  document.querySelectorAll('[data-brand="tagline"]').forEach(el => el.textContent = BRAND.tagline);
}
applyBrand();

emitRender();   // first paint of Today / Trips / Money / More

/* PWA: register the service worker (offline + installable). Quietly no-ops on file://. */
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(e => console.warn("[pwa] SW failed", e)));
}
