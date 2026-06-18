/* Journal — a day-by-day diary that writes itself from the trip.
   Each dated day (start → the earlier of today and end) is assembled from the
   actual itinerary: arrivals, trains, flights, events, and what you spent. On top
   of that, your own note and photos. Notes live on-device (ts().journal[ISO].note),
   photo blobs in OUR OWN IndexedDB ("atlasJournal") so there's no clash with the
   docs vault ("atlas"). Pure render + offline; works on a plane. Lives on the More tab. */
import { activeTrip, ts, save, esc, today, pd, fmt, toNZD, money, onRender } from "./core.js";

/* ---- our own IndexedDB (separate db from docs.js → no version conflict) ---- */
const DB = "atlasJournal", STORE = "photos";
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE, { keyPath: "id" }); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function tx(mode, fn) {
  return idb().then(db => new Promise((res, rej) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  }));
}
const dbGet = id => tx("readonly", s => s.get(id));
const dbPut = rec => tx("readwrite", s => s.put(rec));
const dbDel = id => tx("readwrite", s => s.delete(id));
const uid = () => "j" + Date.now() + Math.random().toString(36).slice(2, 6);

/* ---- date helpers ---- */
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/* every ISO date from start..end inclusive, but never past today (and skip if not started) */
function dayList(t) {
  if (!t.start) return [];
  const startD = pd(t.start);
  if (today < startD) return [];                       // trip not begun → caller shows empty state
  let endD = today;                                    // never render future days
  if (t.end) { const te = pd(t.end); if (te < endD) endD = te; }
  const out = [];
  for (let d = new Date(startD); d <= endD; d.setDate(d.getDate() + 1)) out.push(iso(d));
  return out.reverse();                                // most-recent first
}
/* cc values that aren't a plain country name → a readable place (matches survive.js) */
const NORM = { SAR: "Hong Kong", Hunan: "China" };
/* which city's [in, out) window contains this ISO date */
const cityOn = (t, d) => (t.cities || []).find(c => c.in && c.out && d >= c.in && d < c.out) || null;
const journalBucket = t => { const b = ts(t.id); b.journal = b.journal || {}; return b.journal; };
const dayJournal = (t, d) => { const j = journalBucket(t); j[d] = j[d] || {}; j[d].photos = j[d].photos || []; return j[d]; };
const loggedDays = t => Object.values(journalBucket(t)).filter(e => e && ((e.note || "").trim() || (e.photos || []).length)).length;

/* ---- More-tab launcher ---- */
function renderLaunch() {
  const el = document.getElementById("more-journal"); if (!el) return;
  const t = activeTrip();
  const n = loggedDays(t);
  el.innerHTML = `<button class="toolCard journal" id="openJournal" type="button">
    <div class="toolIcon">📔</div>
    <div class="toolTxt"><div class="toolT">Journal</div>
      <div class="toolD">${n ? `${n} day${n === 1 ? "" : "s"} logged · auto-written as you travel` : "Auto-written as you travel · offline"}</div></div>
    <div class="toolArrow">→</div></button>`;
}
onRender(renderLaunch);

/* ---- the sheet ---- */
let sheet;
function ensure() {
  if (sheet) return sheet;
  sheet = document.createElement("div");
  sheet.className = "sheet"; sheet.id = "journalSheet";
  sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); sheet.setAttribute("aria-label", "Journal");
  document.body.appendChild(sheet);
  sheet.addEventListener("click", onClick);
  sheet.addEventListener("input", e => {
    if (e.target.classList && e.target.classList.contains("jNote")) {
      dayJournal(activeTrip(), e.target.dataset.date).note = e.target.value;
      save();   // persists + syncs; we don't re-render so the textarea keeps focus
    }
  });
  return sheet;
}

/* assemble the auto-entries for one ISO date, newest-feeling order (arrival → moves → events → spend) */
function autoEntries(t, d) {
  const rows = [];
  // arrival: a city whose in-date is exactly today
  (t.cities || []).forEach(c => {
    if (c.in === d) rows.push({ ic: "🏨", t: `Arrived ${esc(c.nm)}`, dtl: c.hotel ? esc(c.hotel) : "" });
  });
  // trains departing today
  (t.trains || []).forEach(tr => {
    if (tr.departs === d) rows.push({ ic: "🚆", t: `${esc(tr.from)} → ${esc(tr.to)}`, dtl: "" });
  });
  // flights today
  (t.flights || []).forEach(f => {
    if (f.date === d) rows.push({ ic: "✈️", t: `${esc(f.from)} → ${esc(f.to)}`, dtl: f.fl ? esc(f.fl) : "" });
  });
  // events today
  (t.events || []).forEach(ev => {
    if (ev.date === d) rows.push({ ic: "🎟️", t: esc(ev.title), dtl: ev.venue ? esc(ev.venue) : "" });
  });
  // spend today (canonical t.spend + on-device localSpend), summed to NZD
  const spend = [...(t.spend || []), ...(ts(t.id).localSpend || [])];
  const total = spend.reduce((sum, x) => x && x.date === d ? sum + toNZD(t, +x.amt || 0, x.cur) : sum, 0);
  if (total > 0) rows.push({ ic: "💳", t: "Spending", dtl: "", spend: `NZ$ ${money(total)}` });
  return rows;
}

function entryHTML(r) {
  return `<div class="jEntry"><div class="jIc">${r.ic}</div>
    <div class="jMain"><div class="jT">${r.t}</div>${r.dtl ? `<div class="jD">${r.dtl}</div>` : ""}</div>
    ${r.spend ? `<div class="jSpend">${r.spend}</div>` : ""}</div>`;
}

function dayCard(t, d) {
  const city = cityOn(t, d);
  const where = city ? `${esc(city.nm)} · ${esc(NORM[city.cc] || city.cc)}` : "In transit";
  const dj = dayJournal(t, d);
  const entries = autoEntries(t, d);
  const thumbs = (dj.photos || []).map(id => `<img data-pid="${esc(id)}" alt="Journal photo" loading="lazy">`).join("");
  return `<div class="jDay" data-date="${esc(d)}">
    <div class="jDayHdr"><div class="jDate">${esc(fmt(d))}</div><div class="jWhere">${where}</div></div>
    ${entries.length ? entries.map(entryHTML).join("") : `<div class="jEntry"><div class="jIc">·</div><div class="jMain"><div class="jD">A quiet day — add a note or photo below.</div></div></div>`}
    <textarea class="jNote" data-date="${esc(d)}" placeholder="What happened today…">${esc(dj.note || "")}</textarea>
    <div class="jThumbs" data-date="${esc(d)}">${thumbs}</div>
    <button class="jAddImg" data-add="${esc(d)}" type="button">＋ Add photo</button>
  </div>`;
}

function bodyHTML() {
  const t = activeTrip();
  const days = dayList(t);
  let inner;
  if (!days.length) {
    inner = `<div class="empty">📔 Your journal writes itself from day one${t.cities && t.cities[0] ? ` in ${esc(t.cities[0].nm)}` : ""}.<br>Come back once the trip starts${t.start ? ` (${esc(fmt(t.start))})` : ""} — each day fills in with where you went, then add your own notes and photos.</div>`;
  } else {
    inner = days.map(d => dayCard(t, d)).join("");
  }
  return `<div class="sheet-bar"><div class="ttl">📔 Journal</div><button id="journalClose">Done</button></div>
    <div class="svBody" id="journalBody">
      ${inner}
      <div class="svFoot">Auto-written from your trip · notes &amp; photos saved on this device · works offline.</div>
    </div>`;
}

/* re-render the body, keeping scroll position (used after photo add/remove) */
function refresh() {
  if (!sheet || !sheet.classList.contains("open")) return;
  const b = sheet.querySelector("#journalBody");
  const sc = b ? b.scrollTop : 0;
  sheet.innerHTML = bodyHTML();
  const nb = sheet.querySelector("#journalBody"); if (nb) nb.scrollTop = sc;
  loadThumbs();
}

/* hydrate <img data-pid> thumbnails from IndexedDB via object URLs */
const urls = [];
function loadThumbs() {
  if (!sheet) return;
  while (urls.length) { try { URL.revokeObjectURL(urls.pop()); } catch (e) {} }
  sheet.querySelectorAll("img[data-pid]").forEach(async img => {
    try {
      const rec = await dbGet(img.dataset.pid);
      if (rec && rec.blob) { const u = URL.createObjectURL(rec.blob); urls.push(u); img.src = u; }
    } catch (e) {}
  });
}

/* ---- hidden file input for photos ---- */
let fileInput, pendingDate = null;
function ensureFileInput() {
  if (fileInput) return fileInput;
  fileInput = document.createElement("input");
  fileInput.type = "file"; fileInput.accept = "image/*"; fileInput.style.display = "none";
  fileInput.addEventListener("change", async () => {
    const f = fileInput.files && fileInput.files[0]; fileInput.value = "";
    if (!f || !pendingDate) return;
    const id = uid();
    try { await dbPut({ id, blob: f, addedAt: Date.now() }); }
    catch (e) { alert("Couldn't save the photo on this device."); return; }
    dayJournal(activeTrip(), pendingDate).photos.push(id);
    save();           // persist the id ref + re-render launcher count
    refresh();        // rebuild the open sheet so the new thumb shows
  });
  document.body.appendChild(fileInput);
  return fileInput;
}

async function delPhoto(date, id) {
  if (!confirm("Remove this photo? It's only on this device.")) return;
  try { await dbDel(id); } catch (e) {}
  const dj = dayJournal(activeTrip(), date);
  dj.photos = (dj.photos || []).filter(x => x !== id);
  save(); refresh();
}

function revokeThumbs() { while (urls.length) { try { URL.revokeObjectURL(urls.pop()); } catch (e) {} } }

function onClick(e) {
  if (e.target.id === "journalClose") { sheet.classList.remove("open"); revokeThumbs(); return; }
  const add = e.target.closest("[data-add]");
  if (add) { pendingDate = add.dataset.add; ensureFileInput().click(); return; }
  const thumb = e.target.closest("img[data-pid]");
  if (thumb) { const day = thumb.closest("[data-date]"); if (day) delPhoto(day.dataset.date, thumb.dataset.pid); }
}

export function openJournal() {
  const s = ensure(); s.innerHTML = bodyHTML();
  s.classList.remove("open"); void s.offsetWidth;   // force reflow so the slide-up runs
  s.classList.add("open");
  loadThumbs();
}
window.openJournal = openJournal;
document.addEventListener("click", e => { if (e.target.closest("#openJournal")) openJournal(); });
