/* Documents vault — passports, visas, bookings, insurance — kept OFFLINE and
   ON THIS DEVICE only (IndexedDB). Nothing is ever uploaded; that's the whole
   point — it's private and $0, and it works on a plane and behind the firewall.
   (Trade-off: clearing the browser's data wipes it, so keep cloud backups of the
   originals too.) Lives on the More tab. */
import { esc, onRender } from "./core.js";

const DB = "atlas", STORE = "docs";
const TAGS = ["Passport", "Visa", "Booking", "Insurance", "Other"];

/* ---- tiny IndexedDB helper ---- */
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
const dbAll = () => tx("readonly", s => s.getAll());
const dbGet = id => tx("readonly", s => s.get(id));
const dbPut = rec => tx("readwrite", s => s.put(rec));
const dbDel = id => tx("readwrite", s => s.delete(id));

let docs = [], filter = "All", sheet, fileInput, viewer;
const fmtSize = b => b < 1024 ? b + " B" : b < 1048576 ? Math.round(b / 1024) + " KB" : (b / 1048576).toFixed(1) + " MB";
const iconFor = t => (t || "").startsWith("image/") ? "🖼️" : t === "application/pdf" ? "📄" : "📎";
const uid = () => "d" + Date.now() + Math.random().toString(36).slice(2, 6);

async function refreshDocs() {
  try { docs = (await dbAll()).sort((a, b) => b.addedAt - a.addedAt); } catch (e) { docs = []; }
  renderLaunch();
  if (sheet && sheet.classList.contains("open")) sheet.innerHTML = bodyHTML();
}

/* ---- More-tab launcher ---- */
function renderLaunch() {
  const el = document.getElementById("more-docs"); if (!el) return;
  const n = docs.length;
  el.innerHTML = `<button class="toolCard docs" id="openDocs" type="button">
    <div class="toolIcon">🗂️</div>
    <div class="toolTxt"><div class="toolT">Documents vault</div>
      <div class="toolD">${n ? `${n} document${n === 1 ? "" : "s"} · on this device` : "Passport, visas, bookings"} · offline &amp; private</div></div>
    <div class="toolArrow">→</div></button>`;
}
onRender(renderLaunch);

/* ---- the sheet ---- */
function ensure() {
  if (sheet) return sheet;
  sheet = document.createElement("div");
  sheet.className = "sheet"; sheet.id = "docsSheet";
  sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); sheet.setAttribute("aria-label", "Documents vault");
  document.body.appendChild(sheet);
  sheet.addEventListener("click", onClick);
  return sheet;
}
function docRow(d) {
  return `<div class="docRow" role="button" tabindex="0" aria-label="Open ${esc(d.name || "document")}" data-id="${esc(d.id)}"><div class="docIcon">${iconFor(d.type)}</div>
    <div class="main"><div class="t">${esc(d.name)}</div><div class="d">${esc(d.tag)} · ${fmtSize(d.size)}</div></div>
    <button class="docDel" data-del="${esc(d.id)}" aria-label="Delete">✕</button></div>`;
}
function bodyHTML() {
  const list = docs.filter(d => filter === "All" || d.tag === filter);
  return `<div class="sheet-bar"><div class="ttl">🗂️ Documents</div><button id="docsClose">Done</button></div>
    <div class="svBody" id="docsBody">
      <div class="docPriv">🔒 Stored only on this phone — never uploaded. Offline &amp; private.</div>
      <div class="pbLangs">${["All", ...TAGS].map(t => `<button class="pbLang${t === filter ? " on" : ""}" data-filter="${esc(t)}">${esc(t)}</button>`).join("")}</div>
      ${list.length ? `<div class="group">${list.map(docRow).join("")}</div>` : `<div class="empty dp-empty">No ${filter === "All" ? "" : esc(filter) + " "}documents yet. Add ${filter === "All" ? "your passport, visas or bookings" : "one"} below.</div>`}
      <button class="dp-add" id="docsAdd">＋ Add a document${filter !== "All" ? ` · ${esc(filter)}` : ""}</button>
      <div class="svFoot">Photos &amp; PDFs, kept in this app's on-device storage. Clearing the browser's data removes them — keep cloud backups of the originals too.</div>
    </div>`;
}

function ensureFileInput() {
  if (fileInput) return fileInput;
  fileInput = document.createElement("input");
  fileInput.type = "file"; fileInput.accept = "image/*,application/pdf"; fileInput.style.display = "none";
  fileInput.addEventListener("change", async () => {
    const f = fileInput.files && fileInput.files[0]; fileInput.value = "";
    if (!f) return;
    const tag = filter === "All" ? "Other" : filter;
    try { await dbPut({ id: uid(), name: f.name || "Document", type: f.type, size: f.size, tag, addedAt: Date.now(), blob: f }); }
    catch (e) { alert("Couldn't save the document on this device."); }
    await refreshDocs();
  });
  document.body.appendChild(fileInput);
  return fileInput;
}

/* ---- viewer (full-screen, offline via object URLs) ---- */
async function view(id) {
  let d; try { d = await dbGet(id); } catch (e) { return; }
  if (!d) return;
  const url = URL.createObjectURL(d.blob);
  if (!viewer) {
    viewer = document.createElement("div"); viewer.className = "docViewer"; viewer.id = "docViewer";
    viewer.setAttribute("role", "dialog"); viewer.setAttribute("aria-modal", "true"); viewer.setAttribute("aria-label", "Document viewer");
    document.body.appendChild(viewer);
    viewer.addEventListener("click", e => { if (e.target.id === "docVClose") closeViewer(); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && viewer.classList.contains("on")) closeViewer(); });
  }
  const inner = (d.type || "").startsWith("image/") ? `<img src="${url}" alt="${esc(d.name)}">`
    : d.type === "application/pdf" ? `<iframe src="${url}" title="${esc(d.name)}"></iframe>`
      : `<div class="docFallback">Can't preview this file type.<br><a href="${url}" download="${esc(d.name)}">Download ${esc(d.name)}</a></div>`;
  viewer.innerHTML = `<div class="docVBar"><div class="docVName">${esc(d.name)}</div><button id="docVClose">Done</button></div><div class="docVBody">${inner}</div>`;
  viewer._url = url;
  viewer.classList.add("on");
}
function closeViewer() {
  if (!viewer) return;
  viewer.classList.remove("on");
  if (viewer._url) { URL.revokeObjectURL(viewer._url); viewer._url = null; }
  viewer.innerHTML = "";
}

async function del(id) {
  const d = docs.find(x => x.id === id);
  if (!confirm(`Delete ${d ? d.name : "this document"}? It's only on this device.`)) return;
  try { await dbDel(id); } catch (e) {}
  await refreshDocs();
}

function onClick(e) {
  if (e.target.id === "docsClose") { sheet.classList.remove("open"); return; }
  const f = e.target.closest("[data-filter]"); if (f) { filter = f.dataset.filter; sheet.innerHTML = bodyHTML(); return; }
  if (e.target.closest("#docsAdd")) { ensureFileInput().click(); return; }
  const d = e.target.closest("[data-del]"); if (d) { del(d.dataset.del); return; }
  const row = e.target.closest(".docRow"); if (row) view(row.dataset.id);
}

export function openDocs() {
  const s = ensure(); s.innerHTML = bodyHTML();
  s.classList.remove("open"); void s.offsetWidth;   // force reflow so the slide-up runs
  s.classList.add("open");
  refreshDocs();
}
window.openDocs = openDocs;
document.addEventListener("click", e => { if (e.target.closest("#openDocs")) openDocs(); });

refreshDocs();   // initial load → launcher count
