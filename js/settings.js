/* Settings — manage the on-device BYO Anthropic API key (the optional "instant"
   co-pilot) and show About. By default the co-pilot answers asynchronously for
   $0 on your plan; a key you paste here ALSO unlocks instant in-app answers. The
   key lives ONLY in this device's localStorage (see core.js getAiKey/setAiKey) —
   it's never synced or uploaded. No network here; copilot.js consumes the key.
   Lives on the More tab. */
import { BRAND, getAiKey, setAiKey, hasAiKey, esc, onRender } from "./core.js";

/* ---- More-tab launcher ---- */
function renderLaunch() {
  const el = document.getElementById("more-settings"); if (!el) return;
  el.innerHTML = `<button class="toolCard settings" id="openSettings" type="button">
    <div class="toolIcon">⚙️</div>
    <div class="toolTxt"><div class="toolT">Settings</div>
      <div class="toolD">Instant AI · about</div></div>
    <div class="toolArrow">→</div></button>`;
}
onRender(renderLaunch);

/* ---- the sheet ---- */
let sheet;
function ensure() {
  if (sheet) return sheet;
  sheet = document.createElement("div");
  sheet.className = "sheet"; sheet.id = "settingsSheet";
  sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); sheet.setAttribute("aria-label", "Settings");
  document.body.appendChild(sheet);
  sheet.addEventListener("click", onClick);
  return sheet;
}

function bodyHTML() {
  const on = hasAiKey();
  return `<div class="sheet-bar"><div class="ttl">⚙️ Settings</div><button id="setClose">Done</button></div>
    <div class="svBody" id="setBody">
      <div class="grouphdr">Instant co-pilot</div>
      <div class="fHint">By default your co-pilot answers <b>asynchronously for $0</b> on your plan. Add your own Anthropic API key to <b>also</b> get instant, in-app answers. The key is stored only on this device — never synced or uploaded.</div>
      ${on
        ? `<div class="cpInstant"><span class="dot"></span>Instant answers are on</div>`
        : `<div class="fHint">Async only — add a key for instant answers.</div>`}
      <div class="fField">
        <label class="fLabel" for="aiKey">Anthropic API key</label>
        <input class="fInput" type="password" id="aiKey" autocomplete="off" spellcheck="false" placeholder="${on ? "A key is saved · type to replace it" : "sk-ant-…"}">
      </div>
      <button class="fBtn" id="setSave">Save key</button>
      ${on ? `<button class="fBtn danger" id="setRemove">Remove key</button>` : ""}
      <div class="fHint">A key typed into a browser is visible to this device. Only add one on a device you trust.</div>

      <div class="fDivide"></div>

      <div class="grouphdr">About</div>
      <div class="group">
        <div class="row"><div class="main"><div class="t">${esc(BRAND.name)}</div><div class="d">${esc(BRAND.tagline)}</div></div></div>
        <div class="row"><div class="main"><div class="t">Runs on your plan</div><div class="d">$0 / month</div></div></div>
        <div class="row"><div class="main"><div class="t">Offline &amp; installable</div><div class="d">A PWA — add to your home screen; works on a plane.</div></div></div>
        <div class="row"><div class="main"><div class="t">Version</div><div class="d">${esc(BRAND.name)} · v1 — Phase 4</div></div></div>
      </div>
      <div class="svFoot">Your key stays on this device. Works offline.</div>
    </div>`;
}

function refresh() {
  if (!sheet || !sheet.classList.contains("open")) return;
  const sc = sheet.querySelector("#setBody") ? sheet.querySelector("#setBody").scrollTop : 0;
  sheet.innerHTML = bodyHTML();
  const nb = sheet.querySelector("#setBody"); if (nb) nb.scrollTop = sc;
}

function flash(msg) {
  // brief inline confirmation on the (freshly re-rendered) Save button, then restore
  const btn = sheet && sheet.querySelector("#setSave"); if (!btn) return;
  btn.textContent = msg;
  setTimeout(() => { const b = sheet && sheet.querySelector("#setSave"); if (b) b.textContent = "Save key"; }, 1400);
}

function onClick(e) {
  if (e.target.id === "setClose") { sheet.classList.remove("open"); return; }
  if (e.target.id === "setSave") {
    const inp = sheet.querySelector("#aiKey");
    const v = (inp && inp.value || "").trim();
    if (!v) return;            // only save a non-empty key
    setAiKey(v);
    refresh();                 // re-render → status flips to "on", placeholder updates
    flash("Saved ✓");          // confirm on the freshly-rendered button
    return;
  }
  if (e.target.id === "setRemove") { setAiKey(""); refresh(); return; }
}

export function openSettings() {
  const s = ensure(); s.innerHTML = bodyHTML();
  s.classList.remove("open"); void s.offsetWidth;   // force reflow so the slide-up runs
  s.classList.add("open");
}
window.openSettings = openSettings;
document.addEventListener("click", e => { if (e.target.closest("#openSettings")) openSettings(); });
