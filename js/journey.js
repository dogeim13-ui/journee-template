/* js/journey.js — Flights & Trains editor for user-created trips.
   Reached from a trip's ⋯ manage menu. Lets a traveller hand-enter the legs the
   wizard doesn't cover (flights, trains), writing them into the same userTrips
   record the wizard owns — so they flow straight into the day Planner & Today
   actions, sync across devices, and survive reload. Seed trips are read-only here
   (their legs live in the repo); only user trips get an editor. */
import { trips, isEditableTrip, upsertUserTrip, esc } from "./core.js";

let listSheet = null, formSheet = null;
let curTripId = null;
let curKind = null;     // "flight" | "train"
let curIndex = null;    // index into the trip's array, or null for "add"

function tripById(id) { return trips().find(t => t.id === id) || null; }

/* ---------- list sheet: all flights + trains for the trip ---------- */
function ensureList() {
  if (listSheet) return listSheet;
  listSheet = document.createElement("div");
  listSheet.className = "sheet"; listSheet.id = "journeySheet";
  listSheet.setAttribute("role", "dialog"); listSheet.setAttribute("aria-modal", "true"); listSheet.setAttribute("aria-labelledby", "jyTitle");
  listSheet.innerHTML = `<div class="sheet-bar"><div class="ttl" id="jyTitle">Flights &amp; trains</div><button id="jyClose">Done</button></div>
    <div class="chat" id="jyBody" style="display:block;padding:14px 16px 28px"></div>`;
  document.body.appendChild(listSheet);
  listSheet.addEventListener("click", e => {
    if (e.target.id === "jyClose") { listSheet.classList.remove("open"); return; }
    const add = e.target.closest("[data-add]");
    if (add) { openForm(curTripId, add.dataset.add, null); return; }
    const edit = e.target.closest("[data-edit]");
    if (edit) { openForm(curTripId, edit.dataset.kind, +edit.dataset.edit); return; }
    const del = e.target.closest("[data-del]");
    if (del) { removeLeg(del.dataset.kind, +del.dataset.del); return; }
  });
  return listSheet;
}

function legRow(kind, leg, i) {
  const icon = kind === "flight" ? "✈️" : "🚄";
  const when = kind === "flight" ? leg.date : leg.departs;
  const sub = kind === "flight"
    ? [leg.fl, leg.dep, leg.fare, leg.who].filter(Boolean).join(" · ")
    : [leg.st, leg.dur, leg.fare].filter(Boolean).join(" · ");
  return `<div class="jyRow">
      <div class="jyMain">
        <div class="jyT">${icon} ${esc(leg.from || "?")} → ${esc(leg.to || "?")}</div>
        <div class="jyD">${esc([when, sub].filter(Boolean).join(" · ")) || "No details yet"}</div>
      </div>
      <div class="jyActs">
        <button class="jyBtn" data-edit="${i}" data-kind="${kind}" aria-label="Edit">✏️</button>
        <button class="jyBtn jyDel" data-del="${i}" data-kind="${kind}" aria-label="Remove">✕</button>
      </div>
    </div>`;
}

function renderList() {
  const t = tripById(curTripId); if (!t) return;
  const flights = t.flights || [], trains = t.trains || [];
  document.getElementById("jyTitle").textContent = `${esc(t.title)} · legs`;
  const fl = flights.length ? flights.map((f, i) => legRow("flight", f, i)).join("")
    : `<div class="jyEmpty">No flights yet.</div>`;
  const tr = trains.length ? trains.map((x, i) => legRow("train", x, i)).join("")
    : `<div class="jyEmpty">No trains yet.</div>`;
  document.getElementById("jyBody").innerHTML = `
    <div class="grouphdr" style="margin-top:2px">✈️ Flights</div>${fl}
    <button class="wiz-add-btn" data-add="flight" type="button" style="margin-bottom:18px">＋ Add flight</button>
    <div class="grouphdr">🚄 Trains</div>${tr}
    <button class="wiz-add-btn" data-add="train" type="button">＋ Add train</button>`;
}

export function openJourney(tripId) {
  if (!isEditableTrip(tripId)) return;   // user + shared trips editable; seed legs are repo-owned, read-only
  curTripId = tripId;
  const s = ensureList(); renderList();
  s.classList.remove("open"); void s.offsetWidth; s.classList.add("open");
}
window.openJourney = openJourney;

/* ---------- form sheet: add / edit one flight or train ---------- */
function ensureForm() {
  if (formSheet) return formSheet;
  formSheet = document.createElement("div");
  formSheet.className = "sheet"; formSheet.id = "journeyForm";
  formSheet.setAttribute("role", "dialog"); formSheet.setAttribute("aria-modal", "true"); formSheet.setAttribute("aria-labelledby", "jfTitle");
  formSheet.innerHTML = `<div class="sheet-bar"><button id="jfBack" class="wiz-btn-ghost" type="button">‹ Back</button><div class="ttl" id="jfTitle"></div><button id="jfClose" class="wiz-btn-ghost" type="button" aria-label="Close">✕</button></div>
    <div class="chat" id="jfBody" style="display:block;padding:20px 16px;overflow-y:auto"></div>`;
  document.body.appendChild(formSheet);
  formSheet.addEventListener("click", e => {
    if (e.target.id === "jfClose" || e.target.id === "jfBack") { formSheet.classList.remove("open"); return; }
    if (e.target.id === "jfSave") saveForm();
  });
  return formSheet;
}

function field(label, id, val, type) {
  return `<div class="wiz-field"><label>${esc(label)}</label>
    <input class="dp-input" id="${id}" ${type ? `type="${type}"` : ""} value="${esc(val || "")}"></div>`;
}

function openForm(tripId, kind, index) {
  curTripId = tripId; curKind = kind; curIndex = index;
  const t = tripById(tripId); if (!t) return;
  const arr = kind === "flight" ? (t.flights || []) : (t.trains || []);
  const leg = index != null ? (arr[index] || {}) : {};
  const s = ensureForm();
  document.getElementById("jfTitle").textContent =
    `${index != null ? "Edit" : "Add"} ${kind}`;
  const body = document.getElementById("jfBody");
  if (kind === "flight") {
    body.innerHTML =
      field("From", "jf-from", leg.from) +
      field("To", "jf-to", leg.to) +
      field("Date", "jf-date", leg.date, "date") +
      field("Departs (time)", "jf-dep", leg.dep, "time") +
      field("Flight number", "jf-fl", leg.fl) +
      field("Fare (optional)", "jf-fare", leg.fare) +
      field("Who (optional)", "jf-who", leg.who) +
      `<label class="jyChk"><input type="checkbox" id="jf-booked" ${leg.booked === false ? "" : "checked"}> Already booked</label>
       <button class="dp-save wiz-btn" id="jfSave" type="button">✓ Save flight</button>`;
  } else {
    body.innerHTML =
      field("From", "jf-from", leg.from) +
      field("To", "jf-to", leg.to) +
      field("Departs (date)", "jf-departs", leg.departs, "date") +
      field("Station / route (optional)", "jf-st", leg.st) +
      field("Duration (optional)", "jf-dur", leg.dur) +
      field("Fare (optional)", "jf-fare", leg.fare) +
      `<label class="jyChk"><input type="checkbox" id="jf-booked" ${leg.status === "booked" ? "checked" : ""}> Already booked</label>
       <button class="dp-save wiz-btn" id="jfSave" type="button">✓ Save train</button>`;
  }
  s.classList.remove("open"); void s.offsetWidth; s.classList.add("open");
}

function val(id) { return (document.getElementById(id)?.value || "").trim(); }

function saveForm() {
  const t = tripById(curTripId); if (!t) return;
  let leg;
  if (curKind === "flight") {
    leg = {
      from: val("jf-from"), to: val("jf-to"), date: val("jf-date"),
      dep: val("jf-dep"), fl: val("jf-fl"), fare: val("jf-fare"),
      who: val("jf-who"), booked: !!document.getElementById("jf-booked")?.checked,
    };
    if (!leg.booked) leg.self = true;   // unbooked → surfaces as a "book this" action on Today
  } else {
    const booked = !!document.getElementById("jf-booked")?.checked;
    leg = {
      id: Date.now(), from: val("jf-from"), to: val("jf-to"),
      departs: val("jf-departs"), st: val("jf-st"), dur: val("jf-dur"),
      fare: val("jf-fare"), status: booked ? "booked" : "planned",
    };
  }
  if (!leg.from || !leg.to) { alert("Please enter both the From and To locations."); return; }

  const next = JSON.parse(JSON.stringify(t));   // clone so we never mutate the shared list in place
  const key = curKind === "flight" ? "flights" : "trains";
  next[key] = (next[key] || []).slice();
  if (curIndex != null) {
    if (curKind === "train" && next[key][curIndex] && next[key][curIndex].id) leg.id = next[key][curIndex].id;
    next[key][curIndex] = leg;
  } else {
    next[key].push(leg);
  }
  // keep flights in date order, trains in departure order (the planner reads them positionally,
  // but a stable chronological order makes the list & Today timeline read naturally)
  if (curKind === "flight") next.flights.sort((a, b) => (a.date || "").localeCompare(b.date || ""));
  else next.trains.sort((a, b) => (a.departs || "").localeCompare(b.departs || ""));

  upsertUserTrip(next);
  formSheet.classList.remove("open");
  renderList();
}

function removeLeg(kind, index) {
  const t = tripById(curTripId); if (!t) return;
  const key = kind === "flight" ? "flights" : "trains";
  const leg = (t[key] || [])[index]; if (!leg) return;
  if (!confirm(`Remove ${kind} ${leg.from || "?"} → ${leg.to || "?"}?`)) return;
  const next = JSON.parse(JSON.stringify(t));
  next[key] = (next[key] || []).filter((_, i) => i !== index);
  upsertUserTrip(next);
  renderList();
}
