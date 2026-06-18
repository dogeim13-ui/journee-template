/* Packing & prep — a living, offline check-off checklist.
   The base lists live in the trip data (trip.prep, keyed by category); your ticks
   and custom additions live on-device (ts().prep / prepAdd / prepRem / prepNotes),
   and the co-pilot layers weather- and destination-aware suggestions on top via
   trip.intel (a weather banner now, structured intel.prep suggestions when written).
   Lives on the More tab. */
import { activeTrip, ts, save, esc, tickSVG, onRender } from "./core.js";

const KEY = (cat, item) => `${cat}|${item}`;
const itemsFor = (t, cat) => {
  const b = ts(t.id);
  const base = (t.prep && t.prep[cat]) || [];
  const added = (b.prepAdd && b.prepAdd[cat]) || [];
  return [...base, ...added].filter(it => !(b.prepRem || {})[KEY(cat, it)]);
};
const cats = t => {
  const b = ts(t.id);
  const base = Object.keys(t.prep || {});
  return [...base, ...Object.keys(b.prepAdd || {}).filter(c => !base.includes(c))];
};
const ticked = (t, cat, it) => !!ts(t.id).prep[KEY(cat, it)];
function counts(t) {
  let done = 0, total = 0;
  cats(t).forEach(c => itemsFor(t, c).forEach(it => { total++; if (ticked(t, c, it)) done++; }));
  return { done, total };
}
const hasPrep = t => !!(Object.keys(t.prep || {}).length || Object.keys(ts(t.id).prepAdd || {}).length);

/* ---- More-tab launcher ---- */
function renderLaunch() {
  const el = document.getElementById("more-prep"); if (!el) return;
  const t = activeTrip();
  if (!hasPrep(t)) { el.innerHTML = ""; return; }
  const { done, total } = counts(t);
  el.innerHTML = `<button class="toolCard prep" id="openPrep" type="button">
    <div class="toolIcon">🎒</div>
    <div class="toolTxt"><div class="toolT">Packing &amp; prep</div>
      <div class="toolD">${total ? `${done}/${total} done` : "Your pre-trip checklist"} · weather-aware · offline</div></div>
    <div class="toolArrow">→</div></button>`;
}
onRender(renderLaunch);

/* ---- the sheet ---- */
let sheet;
function ensure() {
  if (sheet) return sheet;
  sheet = document.createElement("div");
  sheet.className = "sheet"; sheet.id = "prepSheet";
  sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); sheet.setAttribute("aria-label", "Packing and prep");
  document.body.appendChild(sheet);
  sheet.addEventListener("click", onClick);
  sheet.addEventListener("input", e => { if (e.target.id === "prepNote") { ts(activeTrip().id).prepNotes = e.target.value; save(); } });
  return sheet;
}
function catBlock(t, c) {
  return `<div class="grouphdr">${esc(c)}</div><div class="group prepGroup">
    ${itemsFor(t, c).map(it => `<div class="prepRow${ticked(t, c, it) ? " on" : ""}" role="button" tabindex="0" aria-pressed="${ticked(t, c, it)}" data-cat="${esc(c)}" data-item="${esc(it)}">
      <div class="prepCheck">${ticked(t, c, it) ? tickSVG : ""}</div>
      <div class="prepText">${esc(it)}</div>
      <button class="prepDel" data-del-cat="${esc(c)}" data-del-item="${esc(it)}" aria-label="Remove">✕</button>
    </div>`).join("")}
    <div class="prepAddRow" data-addto="${esc(c)}">＋ Add an item</div>
  </div>`;
}
function bodyHTML() {
  const t = activeTrip(), b = ts(t.id);
  const wline = (t.intel && t.intel.weather && t.intel.weather.line) || "";
  const sugg = (t.intel && t.intel.prep) || [];   // [{text, why, cat}] — written by the co-pilot
  const { done, total } = counts(t);
  return `<div class="sheet-bar"><div class="ttl">🎒 Packing &amp; prep</div><button id="prepClose">Done</button></div>
    <div class="svBody" id="prepBody">
      ${wline ? `<div class="prepWx">🌤️ ${esc(wline)}</div>` : ""}
      ${sugg.length ? `<div class="grouphdr">Your co-pilot suggests</div>${sugg.map(s => `<div class="prepSugg" data-add-cat="${esc(s.cat || "Suggested")}" data-add-item="${esc(s.text)}"><div class="main"><div class="t">${esc(s.text)}</div>${s.why ? `<div class="d">${esc(s.why)}</div>` : ""}</div><div class="prepAddBtn">＋ Add</div></div>`).join("")}` : ""}
      ${cats(t).map(c => catBlock(t, c)).join("")}
      <div class="grouphdr">Notes</div>
      <textarea id="prepNote" class="prepNote" placeholder="Anything else to remember…">${esc(b.prepNotes || "")}</textarea>
      <div class="svFoot">${total} items · ${done} done · saved on this device, works offline.</div>
    </div>`;
}
function refresh() {
  if (!sheet || !sheet.classList.contains("open")) return;
  const sc = sheet.querySelector("#prepBody") ? sheet.querySelector("#prepBody").scrollTop : 0;
  sheet.innerHTML = bodyHTML();
  const nb = sheet.querySelector("#prepBody"); if (nb) nb.scrollTop = sc;
}

function toggle(cat, it, rowEl) {
  const b = ts(activeTrip().id), k = KEY(cat, it);
  if (b.prep[k]) delete b.prep[k]; else b.prep[k] = true;
  save();
  if (rowEl) { rowEl.classList.toggle("on", !!b.prep[k]); rowEl.querySelector(".prepCheck").innerHTML = b.prep[k] ? tickSVG : ""; }
}
function addItem(cat, it) {
  const b = ts(activeTrip().id);
  b.prepAdd[cat] = b.prepAdd[cat] || [];
  if (!b.prepAdd[cat].includes(it)) b.prepAdd[cat].push(it);
  if (b.prepRem) delete b.prepRem[KEY(cat, it)];
  save(); refresh();
}
function removeItem(cat, it) {
  const b = ts(activeTrip().id), arr = b.prepAdd[cat];
  if (arr && arr.includes(it)) arr.splice(arr.indexOf(it), 1);   // a custom item → drop it
  else { b.prepRem = b.prepRem || {}; b.prepRem[KEY(cat, it)] = true; }   // a default → hide it
  delete b.prep[KEY(cat, it)];
  save(); refresh();
}

function onClick(e) {
  if (e.target.id === "prepClose") { sheet.classList.remove("open"); return; }
  const del = e.target.closest("[data-del-item]");
  if (del) { removeItem(del.dataset.delCat, del.dataset.delItem); return; }
  const addto = e.target.closest("[data-addto]");
  if (addto) { const v = (prompt(`Add to “${addto.dataset.addto}”`) || "").trim(); if (v) addItem(addto.dataset.addto, v); return; }
  const sg = e.target.closest("[data-add-item]");
  if (sg) { addItem(sg.dataset.addCat, sg.dataset.addItem); return; }
  const row = e.target.closest(".prepRow");
  if (row) toggle(row.dataset.cat, row.dataset.item, row);
}

export function openPrep() {
  const s = ensure(); s.innerHTML = bodyHTML();
  s.classList.remove("open"); void s.offsetWidth;   // force reflow so the slide-up runs
  s.classList.add("open");
}
window.openPrep = openPrep;
document.addEventListener("click", e => { if (e.target.closest("#openPrep")) openPrep(); });
