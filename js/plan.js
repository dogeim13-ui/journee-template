/* Plan — the trip as a day-by-day, time-blocked planner + a Leaflet route map.
   Two panes (segmented): "Day planner" — an editable, reorderable daily timeline
   that works fully offline; and "Route map" — every stop pinned, tap-to-focus
   (map tiles need a connection; the lists never do).

   Data model: a day starts as a live *seed* computed from the trip's canonical
   itinerary (hotel check-in/out, flights, trains, events) — nothing is written.
   The moment you touch a day (add / edit / reorder / check / delete) it
   "materialises": the seed is snapshotted into ts().plan[date] and becomes yours
   to shape, in your order. "Reset to itinerary" drops back to the live seed. */
import { activeTrip, ts, save, esc, pd, today, fmtShort, tickSVG, onRender } from "./core.js";

/* ---------- date helpers ---------- */
const pad = n => String(n).padStart(2, "0");
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const wd = d => d.toLocaleDateString("en-NZ", { weekday: "short" });
const moShort = d => d.toLocaleDateString("en-NZ", { month: "short" });
const TODAY = iso(today);

/* ---------- module state ---------- */
let map, layer, drawnFor;     // route map (the original spine)
let curPane = "days";         // "days" | "route"
let selDate = null;           // ISO of the day open in the planner
let suppressClick = false;    // set after a drag so the trailing click is ignored

/* ============================================================
   DAY PLANNER
   ============================================================ */

/* every dated day the trip touches (cities, start/end, events) */
function dayRange(t) {
  const ds = [];
  if (t.start) ds.push(pd(t.start));
  if (t.end) ds.push(pd(t.end));
  (t.cities || []).forEach(c => { if (c.in) ds.push(pd(c.in)); if (c.out) ds.push(pd(c.out)); });
  (t.events || []).forEach(e => e.date && ds.push(pd(e.date)));
  if (!ds.length) return [];
  let lo = ds[0], hi = ds[0];
  ds.forEach(d => { if (d < lo) lo = d; if (d > hi) hi = d; });
  const out = [];
  for (let d = lo; d <= hi; d = addDays(d, 1)) out.push(d);
  return out;
}

/* which city are we in on a given day? (the checkout morning still counts as it) */
function cityOn(t, dstr) {
  const cs = t.cities || [];
  return cs.find(c => dstr >= c.in && dstr < c.out) || cs.find(c => c.out === dstr) || null;
}

const CAT_ICON = { Activities: "🎟️", Food: "🍜", "Food & Drinks": "🍜", Transport: "🚆", Shopping: "🛍️" };
const catIcon = c => CAT_ICON[c] || "📌";
const join = (...xs) => xs.filter(Boolean).join(" · ");

const sortByTime = arr => arr
  .map((b, i) => [b, i])
  .sort((a, b) => { const x = a[0].time || "99:99", y = b[0].time || "99:99"; return x < y ? -1 : x > y ? 1 : a[1] - b[1]; })
  .map(p => p[0]);

/* live seed for a day, straight from canonical data — never persisted */
function seedBlocks(t, dstr) {
  const out = [];
  (t.cities || []).forEach((c, i) => {
    if (c.in === dstr) out.push({ id: `s-in-${i}`, time: "15:00", icon: "🏨", title: `Check in · ${c.hotel || c.nm}`, note: c.pay === "due" ? join("Pay at hotel", c.payAmt) : "", src: "hotel" });
    if (c.out === dstr) out.push({ id: `s-out-${i}`, time: "11:00", icon: "🧳", title: `Check out · ${c.hotel || c.nm}`, note: "", src: "hotel" });
  });
  (t.flights || []).forEach((f, i) => { if (f.date === dstr) out.push({ id: `s-fl-${i}`, time: f.dep || "", icon: "✈️", title: `${f.from} → ${f.to}`, note: join(f.fl, f.fare), src: "flight" }); });
  (t.trains || []).forEach((tr, i) => { if (tr.departs === dstr) out.push({ id: `s-tr-${i}`, time: "", icon: "🚄", title: `${tr.from} → ${tr.to}`, note: join(tr.fare, tr.dur, tr.st), src: "train" }); });
  (t.events || []).forEach((ev, i) => { if (ev.date === dstr) out.push({ id: `s-ev-${i}`, time: ev.time || "", icon: catIcon(ev.cat), title: ev.title, note: join(ev.venue, ev.seat, ev.cost, ev.note), src: "event" }); });
  return sortByTime(out);
}

/* the blocks shown for a day: stored (user-owned, manual order) or the live seed */
function dayBlocks(t, dstr) {
  const p = ts(t.id).plan || {};
  return p[dstr] || seedBlocks(t, dstr);
}
const isMine = (t, dstr) => !!(ts(t.id).plan || {})[dstr];

/* Read-only accessor for other views (the Today dashboard) — returns the blocks
   shown for a day WITHOUT materialising it: pure read (seed or stored), so it's
   safe to call on every render. Today and Plan therefore never disagree. */
export const blocksForDate = (t, dstr) => dayBlocks(t, dstr);

/* snapshot the seed into the store so a day becomes editable & ordered by you */
function materialize(t, dstr) {
  const b = ts(t.id); b.plan ||= {};
  if (!b.plan[dstr]) b.plan[dstr] = seedBlocks(t, dstr).map(x => ({ ...x, done: false }));
  return b.plan[dstr];
}
const uid = () => "u" + Math.random().toString(36).slice(2, 9);

function addBlock(t, dstr, data) {
  const arr = materialize(t, dstr);
  const blk = { id: uid(), time: data.time || "", icon: data.icon || "📍", title: data.title || "Untitled", note: data.note || "", done: false, src: "user" };
  let idx = arr.length;                                            // slot a timed block in by time, else append
  if (blk.time) { const f = arr.findIndex(b => (b.time || "99:99") > blk.time); if (f >= 0) idx = f; }
  arr.splice(idx, 0, blk);
  save();
}
function patchBlock(t, dstr, id, patch) { const arr = materialize(t, dstr); const b = arr.find(x => x.id === id); if (b) { Object.assign(b, patch); save(); } }
function removeBlock(t, dstr, id) { const arr = materialize(t, dstr); const i = arr.findIndex(x => x.id === id); if (i >= 0) { arr.splice(i, 1); save(); } }
function toggleDone(t, dstr, id) { const arr = materialize(t, dstr); const b = arr.find(x => x.id === id); if (b) { b.done = !b.done; save(); } }
function reorder(t, dstr, from, to) { const arr = materialize(t, dstr); if (to < 0 || to >= arr.length || from === to) return; const [m] = arr.splice(from, 1); arr.splice(to, 0, m); save(); }
function resetDay(t, dstr) { const p = ts(t.id).plan; if (p && p[dstr]) { delete p[dstr]; save(); } }

function defaultDate(t) {
  const r = dayRange(t); if (!r.length) return null;
  return r.find(d => iso(d) === TODAY) ? TODAY : iso(r[0]);
}

/* ---------- render: the Day planner pane ---------- */
function blockHTML(b, i) {
  const anchor = b.src && b.src !== "user";
  return `<div class="dp-block${b.done ? " done" : ""}${anchor ? " anchor" : ""}" data-id="${esc(b.id)}" data-idx="${i}">
    <button class="dp-check" data-act="done" aria-label="Mark done">${b.done ? tickSVG : ""}</button>
    <div class="dp-time">${b.time ? esc(b.time) : '<span class="dp-untimed">·</span>'}</div>
    <div class="dp-main" data-act="edit">
      <div class="dp-title">${b.icon ? `<span class="dp-ic">${esc(b.icon)}</span>` : ""}${esc(b.title || "Untitled")}</div>
      ${b.note ? `<div class="dp-note">${esc(b.note)}</div>` : ""}
      ${anchor ? `<span class="dp-tag">from itinerary</span>` : ""}
    </div>
    <button class="dp-grip" data-act="drag" aria-label="Reorder — drag, or press arrow keys">⠿</button>
  </div>`;
}

function renderDays() {
  const host = document.getElementById("plan-days");
  if (!host) return;
  const t = activeTrip();
  const range = dayRange(t);
  if (!range.length) {
    host.innerHTML = `<div class="empty">This trip has no dated days yet — give it a start date or some cities and your day-by-day planner appears here.</div>`;
    return;
  }
  if (!selDate || !range.some(d => iso(d) === selDate)) selDate = defaultDate(t);

  const strip = range.map(d => {
    const ds = iso(d), c = cityOn(t, ds), n = dayBlocks(t, ds).length;
    return `<button class="dp-day${ds === selDate ? " on" : ""}${ds === TODAY ? " today" : ""}" data-date="${ds}">
      <span class="dp-wd">${wd(d)}</span><span class="dp-dn">${d.getDate()}</span><span class="dp-mo">${moShort(d)}</span>
      <span class="dp-ct">${c ? esc(c.nm) : "transit"}</span>
      <span class="dp-dots">${n ? "•".repeat(Math.min(n, 4)) : ""}</span>
    </button>`;
  }).join("");

  const c = cityOn(t, selDate), dd = pd(selDate), blocks = dayBlocks(t, selDate);
  const done = blocks.filter(b => b.done).length;
  const head = `<div class="dp-head">
    <div class="dp-h-top">
      <div class="dp-h-date">${wd(dd)} ${dd.getDate()} ${moShort(dd)}</div>
      ${blocks.length ? `<div class="dp-h-prog">${done}/${blocks.length} done</div>` : ""}
    </div>
    <div class="dp-h-city">${c ? `📍 ${esc(c.nm)}${c.hotel ? " · " + esc(c.hotel) : ""}` : "✈️ In transit"}</div>
    ${isMine(t, selDate) ? `<button class="dp-reset" data-reset>↺ Reset to itinerary</button>` : ""}
  </div>`;

  const list = blocks.length
    ? blocks.map(blockHTML).join("")
    : `<div class="empty dp-empty">Nothing planned for this day yet — add your first block below.</div>`;

  host.innerHTML = `<div class="dp-strip" id="dp-strip">${strip}</div>${head}
    <div class="dp-list" id="dp-list" data-date="${selDate}">${list}</div>
    <button class="dp-add" id="dp-add">＋ Add to this day</button>`;

  const on = host.querySelector(".dp-day.on");
  if (on) on.scrollIntoView({ inline: "center", block: "nearest" });
}

/* ---------- the add/edit sheet (built once, reuses .sheet) ---------- */
const ICONS = ["📍", "🍜", "☕", "🥢", "🎟️", "🏞️", "📸", "🛍️", "🚆", "✈️", "🏨", "🌃", "🧭", "💴"];
let editor, editing = null, pickedIcon = "📍";

function ensureEditor() {
  if (editor) return editor;
  editor = document.createElement("div");
  editor.className = "sheet"; editor.id = "dpSheet";
  editor.setAttribute("role", "dialog"); editor.setAttribute("aria-modal", "true"); editor.setAttribute("aria-labelledby", "dpTtl");
  editor.innerHTML = `<div class="sheet-bar"><div class="ttl" id="dpTtl">Add block</div><button id="dpCancel">Cancel</button></div>
    <div class="chat" style="display:block">
      <div class="dp-field" style="max-width:160px"><label>Time</label><input class="dp-input" type="time" id="dpTime"></div>
      <div class="dp-field"><label>What</label><input class="dp-input" id="dpTitle" placeholder="e.g. Breakfast, then Sensō-ji"></div>
      <div class="dp-field"><label>Notes</label><textarea class="dp-area" id="dpNote" placeholder="address, booking ref, anything to remember"></textarea></div>
      <div class="dp-field"><label>Icon</label><div class="dp-icons" id="dpIcons">${ICONS.map(ic => `<button class="dp-icbtn" data-ic="${ic}">${ic}</button>`).join("")}</div></div>
      <button class="dp-save" id="dpSave">Save block</button>
      <button class="dp-del" id="dpDel">Delete this block</button>
      <div style="height:28px"></div>
    </div>`;
  document.body.appendChild(editor);
  editor.addEventListener("click", e => {
    if (e.target.id === "dpCancel") return closeEditor();
    const ic = e.target.closest("[data-ic]");
    if (ic) { pickedIcon = ic.dataset.ic; editor.querySelectorAll(".dp-icbtn").forEach(b => b.classList.toggle("on", b === ic)); return; }
    if (e.target.id === "dpSave") return saveEditor();
    if (e.target.id === "dpDel") return delEditor();
  });
  return editor;
}
function openEditor(dstr, id) {
  const t = activeTrip();
  const b = id ? dayBlocks(t, dstr).find(x => x.id === id) : null;
  editing = { dstr, id };
  pickedIcon = (b && b.icon) || "📍";
  const s = ensureEditor();
  s.querySelector("#dpTtl").textContent = id ? "Edit block" : "Add block";
  s.querySelector("#dpTime").value = (b && b.time) || "";
  s.querySelector("#dpTitle").value = (b && b.title) || "";
  s.querySelector("#dpNote").value = (b && b.note) || "";
  s.querySelector("#dpDel").style.display = id ? "" : "none";
  s.querySelectorAll(".dp-icbtn").forEach(btn => btn.classList.toggle("on", btn.dataset.ic === pickedIcon));
  s.classList.remove("open"); void s.offsetWidth; s.classList.add("open");   // force the slide-up transition
  setTimeout(() => s.querySelector("#dpTitle").focus(), 320);
}
function closeEditor() { if (editor) editor.classList.remove("open"); editing = null; }
function saveEditor() {
  if (!editing) return;
  const s = editor, t = activeTrip();
  const data = {
    time: s.querySelector("#dpTime").value,
    title: s.querySelector("#dpTitle").value.trim() || "Untitled",
    note: s.querySelector("#dpNote").value.trim(),
    icon: pickedIcon,
  };
  if (editing.id) patchBlock(t, editing.dstr, editing.id, data);
  else addBlock(t, editing.dstr, data);
  closeEditor();   // store mutation → save() → emitRender() → renderDays()
}
function delEditor() { if (editing && editing.id) removeBlock(activeTrip(), editing.dstr, editing.id); closeEditor(); }

/* ---------- drag-to-reorder (pointer-based, works on touch + mouse) ---------- */
let drag = null;   // { el, list, dstr, from, to, py, moved }

function onPointerDown(e) {
  suppressClick = false;                       // any fresh interaction clears a stale post-drag guard
  const grip = e.target.closest(".dp-grip");
  if (!grip) return;
  const el = grip.closest(".dp-block"), list = grip.closest(".dp-list");
  if (!el || !list) return;
  drag = { el, list, dstr: list.dataset.date, from: +el.dataset.idx, to: +el.dataset.idx, py: e.clientY, moved: false };
  try { grip.setPointerCapture(e.pointerId); } catch (_) {}   // not all pointers can be captured
  el.classList.add("dragging");
  document.body.classList.add("dp-dragging");
  e.preventDefault();
}
function onPointerMove(e) {
  if (!drag) return;
  if (!drag.el.isConnected || !drag.list.isConnected || drag.list.dataset.date !== drag.dstr) { drag = null; document.body.classList.remove("dp-dragging"); return; }   // list re-rendered mid-drag
  const dy = e.clientY - drag.py;
  if (Math.abs(dy) > 4) drag.moved = true;
  drag.el.style.transform = `translateY(${dy}px)`;
  const sibs = [...drag.list.querySelectorAll(".dp-block:not(.dragging)")];
  drag.list.querySelectorAll(".dp-drop,.dp-drop-end").forEach(s => s.classList.remove("dp-drop", "dp-drop-end"));
  let idx = sibs.length;
  for (let i = 0; i < sibs.length; i++) { const r = sibs[i].getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { idx = i; break; } }
  drag.to = idx;
  if (idx < sibs.length) sibs[idx].classList.add("dp-drop");
  else if (sibs.length) sibs[sibs.length - 1].classList.add("dp-drop-end");
}
function onPointerUp() {
  if (!drag) return;
  const d = drag; drag = null;
  document.body.classList.remove("dp-dragging");
  if (!d.el.isConnected || !d.list.isConnected || d.list.dataset.date !== d.dstr) return;   // list re-rendered mid-drag → indices stale, bail
  d.el.style.transform = "";
  d.el.classList.remove("dragging");
  d.list.querySelectorAll(".dp-drop,.dp-drop-end").forEach(s => s.classList.remove("dp-drop", "dp-drop-end"));
  if (d.moved) { suppressClick = true; if (d.to !== d.from) reorder(activeTrip(), d.dstr, d.from, d.to); else renderDays(); }
}

/* ---------- pane plumbing + route map ---------- */
function planTabActive() { const tab = document.getElementById("tab-plan"); return tab && tab.classList.contains("active"); }
const PANES = { days: "plan-days", route: "plan-route", discover: "plan-discover" };
function applyPane() {
  Object.entries(PANES).forEach(([k, id]) => { const el = document.getElementById(id); if (el) el.style.display = curPane === k ? "" : "none"; });
  const seg = document.getElementById("plan-seg");
  if (seg) [...seg.children].forEach(b => { const sel = b.dataset.pane === curPane; b.classList.toggle("on", sel); b.setAttribute("aria-pressed", String(sel)); });
}

/* (Re)draw the map for the active trip. Only runs when the Route pane is visible —
   Leaflet can't size itself inside a display:none container. */
function drawMap() {
  if (curPane !== "route") return;
  const el = document.getElementById("plan-map");
  if (!el) return;
  const t = activeTrip();
  const cities = (t.cities || []).filter(c => Array.isArray(c.ll) && (c.ll[0] || c.ll[1]));

  if (typeof L === "undefined" || !navigator.onLine) {
    map = null;
    el.innerHTML = `<div class="map-msg">🗺️ The map draws the streets once you're online — your day planner and route below always work offline.</div>`;
    return;
  }
  if (!cities.length) { map = null; el.innerHTML = `<div class="map-msg">No mapped stops yet for ${esc(t.title)}.</div>`; return; }

  if (!map) {
    el.innerHTML = "";
    map = L.map(el, { scrollWheelZoom: false, attributionControl: true });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "&copy; OpenStreetMap" }).addTo(map);
    layer = L.layerGroup().addTo(map);
  }
  layer.clearLayers();
  const pts = [];
  cities.forEach(c => {
    const i = (t.cities || []).indexOf(c);
    L.circleMarker(c.ll, { radius: 7, weight: 2, color: "#fff", fillColor: "#0071e3", fillOpacity: 1 })
      .addTo(layer)
      .bindPopup(`<b>${esc(c.nm)}</b><br>${c.in && c.out ? esc(fmtShort(c.in)) + " – " + esc(fmtShort(c.out)) : (c.in ? esc(fmtShort(c.in)) : "Dates TBD")}<br><span class="lpop-h">${esc(c.hotel || "")}</span><br><button class="lpop" data-city="${i}">View details →</button>`);
    pts.push(c.ll);
  });
  if (pts.length > 1) L.polyline(pts, { color: "#0071e3", weight: 3, opacity: .55, dashArray: "4,8" }).addTo(layer);
  map.fitBounds(pts, { padding: [38, 38], maxZoom: 7 });
  map.invalidateSize();
  drawnFor = t.id;
}

function renderRoute() {
  const body = document.getElementById("plan-body");
  if (!body) return;
  const t = activeTrip();
  // need real coordinates — wizard cities carry a [0,0] placeholder until geocoded
  const cities = (t.cities || []).filter(c => Array.isArray(c.ll) && (c.ll[0] || c.ll[1]));
  const stopMeta = c => c.in && c.out ? `${esc(fmtShort(c.in))} – ${esc(fmtShort(c.out))} · ${esc(c.cc)}`
    : c.in ? `${esc(fmtShort(c.in))} · ${esc(c.cc)}`
    : (c.cc ? esc(c.cc) : "Dates TBD");
  body.innerHTML = cities.length
    ? `<div class="grouphdr">Route · ${cities.length} stops</div><div class="group">` + cities.map(c =>
        `<div class="row plan-stop" role="button" tabindex="0" aria-label="Focus ${esc(c.nm)} on the map" data-ll="${c.ll[0]},${c.ll[1]}"><div class="main"><div class="t">${esc(c.nm)}</div><div class="d">${stopMeta(c)}</div></div><div class="r">›</div></div>`
      ).join("") + `</div>`
    : `<div class="empty">No mapped stops yet for ${esc(t.title)} — once its cities have coordinates they'll appear here and on the map.</div>`;
}

/* ---------- main render + wiring ---------- */
export function renderPlan() {
  renderDays();
  renderRoute();
  applyPane();
  if (curPane === "route" && planTabActive()) drawMap();
}
onRender(renderPlan);

/* one delegated click handler for the whole tab */
document.addEventListener("click", e => {
  // ROUTE pane: tap a stop → fly the map there
  const stop = e.target.closest(".plan-stop");
  if (stop && map && stop.dataset.ll) {
    const [la, lo] = stop.dataset.ll.split(",").map(Number);
    window.scrollTo({ top: 0, behavior: "smooth" });
    map.flyTo([la, lo], 10, { duration: .6 });
    return;
  }
  // segmented pane switch
  const seg = e.target.closest("#plan-seg button[data-pane]");
  if (seg) { curPane = seg.dataset.pane; applyPane(); if (curPane === "route") drawMap(); return; }

  // DAY planner
  if (suppressClick) { suppressClick = false; return; }   // swallow the click that trails a drag
  const day = e.target.closest(".dp-day");
  if (day) { selDate = day.dataset.date; renderDays(); return; }
  if (e.target.closest("[data-reset]")) { resetDay(activeTrip(), selDate); return; }
  if (e.target.closest("#dp-add")) { openEditor(selDate, null); return; }
  const block = e.target.closest(".dp-block");
  if (block) {
    const id = block.dataset.id;
    if (e.target.closest(".dp-check")) { toggleDone(activeTrip(), selDate, id); return; }
    if (e.target.closest(".dp-grip")) return;   // drag handle — pointer events own it
    openEditor(selDate, id);
  }
});

document.addEventListener("pointerdown", onPointerDown);
document.addEventListener("pointermove", onPointerMove);
document.addEventListener("pointerup", onPointerUp);
document.addEventListener("pointercancel", onPointerUp);

/* keyboard reorder — this is a touch-first control, but the drag handle is never a dead end:
   Tab to it, then ↑/↓ moves the block (focus follows it). */
document.addEventListener("keydown", e => {
  const grip = e.target.closest && e.target.closest(".dp-grip");
  if (!grip || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
  const block = grip.closest(".dp-block"), list = grip.closest(".dp-list");
  if (!block || !list) return;
  e.preventDefault();
  const len = list.querySelectorAll(".dp-block").length, from = +block.dataset.idx;
  const to = Math.max(0, Math.min(len - 1, from + (e.key === "ArrowUp" ? -1 : 1)));
  if (to === from) return;
  reorder(activeTrip(), list.dataset.date, from, to);                 // save → synchronous re-render
  document.querySelector(`#dp-list .dp-block[data-idx="${to}"] .dp-grip`)?.focus();
});

/* draw the map when the Plan tab opens on the Route pane, and on trip switch */
window.addEventListener("buddy:tabshow", e => { if (e.detail === "plan") { applyPane(); if (curPane === "route") drawMap(); } });
window.addEventListener("buddy:tripchange", () => { selDate = null; renderPlan(); });

/* Discovery → planner: drop a saved pick onto a specific day (see discovery.js).
   addBlock() materialises that day, so the pick becomes an editable, ordered block. */
window.addEventListener("buddy:plan-add", e => {
  const d = e.detail || {};
  if (!d.date || !d.block) return;
  addBlock(activeTrip(), d.date, d.block);
});
