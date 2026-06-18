/* ============================================================
   Travel Buddy — core: state, storage, dates, FX, the engine.
   Live state is deltas only, keyed by trip id (the hub's discipline,
   made multi-trip). localStorage is the instant cache; sync.js mirrors it.
   ============================================================ */
import { DATA } from "../data/trips.js";
export { DATA };

/* ---- brand (single source of truth — change the name here and the whole app follows;
   the only spots NOT driven by this are the static manifest.webmanifest + the <meta>
   apple title in index.html, noted there) ---- */
export const BRAND = {
  name: "Journee",
  tagline: "your travel co-pilot",
  copilot: "your co-pilot",        // what the in-app assistant is called
};

const LS = "travelBuddy.v1";
const _raw = localStorage.getItem(LS);
export const store = JSON.parse(_raw || "{}");
// true the very first time the app runs on this device (no prior local state)
export const isFirstRun = !_raw;
store.activeTripId ||= DATA.activeTripId;
store.trips ||= {};
store.sharedTrips ||= [];        // shareIds the user has joined (managed by share.js); included in trips()
store.sharedTripData ||= {};     // shareId → trip structure (cached for offline render)

/* Merge any trips saved under the atlas_user_trips key (written by wizard.js) */
(function mergeUserTrips() {
  try {
    const saved = JSON.parse(localStorage.getItem("atlas_user_trips") || "[]");
    if (!saved.length) return;
    store.userTrips ||= [];
    const existing = new Set(store.userTrips.map(t => t.id));
    saved.forEach(t => { if (!existing.has(t.id)) store.userTrips.push(t); });
  } catch (e) {}
})();

/* per-trip delta bucket, lazily initialised */
export function ts(id = store.activeTripId) {
  const b = (store.trips[id] ||= {});
  b.trains ||= {}; b.paid ||= {}; b.prep ||= {};
  b.prepAdd ||= {}; b.prepRem ||= {}; b.prepCats ||= []; b.prepNotes ||= "";
  b.localSpend ||= []; b.bud ||= {}; b.bud.stages ||= {}; b.cityNotes ||= {};
  b.conv ||= [];   // co-pilot thread (offline cache; the cloud queue is the transport — see sync.js)
  b.plan ||= {};   // day planner — { "YYYY-MM-DD": [ {id,time,title,note,icon,done,src}, … ] }; a day is user-owned once touched (see plan.js)
  b.journal ||= {};   // Journal — per-day { note, photos:[photoId] }; photo blobs live in IndexedDB (journal.js)
  b.borders ||= {};   // Border checklists — { "<crossing>|<task>": true } ticked items (borders.js)
  b.saved ||= {};     // Discovery — { "<suggestionId>": true } picks saved to a day (discovery.js)
  return b;
}

export const save = () => {
  try { localStorage.setItem(LS, JSON.stringify(store)); } catch (e) {}
  if (window.BUDDY_PUSH) window.BUDDY_PUSH();
  // if the active trip is a SHARED one, also push its edits to the shared doc (share.js)
  if (window.BUDDY_SHARE_PUSH && (store.sharedTrips || []).includes(store.activeTripId)) window.BUDDY_SHARE_PUSH(store.activeTripId);
  emitRender();
};
window.BUDDY_STORE = store; window.BUDDY_LS = LS;   // for sync.js (mutated in place, never reassigned)

/* ---- trips ----
   The visible library = curated seed trips (minus any the user has hidden) + the
   user's own trips from the wizard. Seed trips can't be deleted (they live in the
   repo) but can be hidden; user trips are deleted outright. */
export const trips = () => [
  ...DATA.trips.filter(t => !((store.hiddenTrips || []).includes(t.id))),
  ...(store.userTrips || []),
  ...(store.sharedTrips || []).map(id => store.sharedTripData[id]).filter(Boolean),   // shared trips (share.js)
];
export const trip = (id = store.activeTripId) => trips().find(t => t.id === id) || trips()[0] || DATA.trips[0];
export const activeTrip = () => trip(store.activeTripId);
export const isUserTrip = id => (store.userTrips || []).some(t => t.id === id);
export const isSharedTrip = id => (store.sharedTrips || []).includes(id);
export const isEditableTrip = id => isUserTrip(id) || isSharedTrip(id);   // both can be edited/cloned
export function setActiveTrip(id) { if (trips().some(t => t.id === id)) { store.activeTripId = id; save(); window.dispatchEvent(new Event("buddy:tripchange")); } }

/* Insert or update a user trip in both the live store and the atlas_user_trips
   localStorage key (core.js re-merges it on boot; sync.js mirrors it to the cloud).
   The single write path for the wizard AND the flights/trains editor. */
export function upsertUserTrip(trip) {
  if ((store.sharedTrips || []).includes(trip.id)) {        // editing a SHARED trip's structure → goes to the shared doc
    store.sharedTripData[trip.id] = trip;
    if (window.BUDDY_SHARE_PUSH) window.BUDDY_SHARE_PUSH(trip.id);
    save();
    return;
  }
  store.userTrips ||= [];
  const si = store.userTrips.findIndex(t => t.id === trip.id);
  if (si >= 0) store.userTrips[si] = trip; else store.userTrips.push(trip);
  try {
    const ut = JSON.parse(localStorage.getItem("atlas_user_trips") || "[]");
    const li = ut.findIndex(t => t.id === trip.id);
    if (li >= 0) ut[li] = trip; else ut.push(trip);
    localStorage.setItem("atlas_user_trips", JSON.stringify(ut));
  } catch (e) {}
  save();
}

/* Pick a non-colliding "(copy)" title: "Japan" → "Japan (copy)" → "Japan (copy 2)". */
function nextCopyTitle(base) {
  const taken = new Set(trips().map(t => t.title));
  let name = `${base} (copy)`;
  for (let n = 2; taken.has(name); n++) name = `${base} (copy ${n})`;
  return name;
}

/* Clone any trip (seed or user) into a fresh, editable planning copy — the
   "plan my next one" / reuse-packing-&-prep path. We KEEP the structural plan
   (cities, hotels, coords, budget, fx, cityInfo and the prep checklist) so it's a
   real template, and DROP everything time- or trip-specific (dates, bookings,
   spend, intel, briefing, onward) so the copy starts clean. The new id means it
   also inherits ZERO local deltas (ticks/notes/conv) — those are keyed by trip id.
   Returns the new trip, already saved to userTrips. */
export function cloneTrip(id) {
  const src = trips().find(t => t.id === id);
  if (!src) return null;
  const copy = JSON.parse(JSON.stringify(src));   // deep, structural
  copy.id = (crypto.randomUUID && crypto.randomUUID()) || `trip-${Date.now()}-${Math.round(Math.random() * 1e6)}`;
  copy.title = nextCopyTitle(src.title);
  copy.status = "planning";
  copy.start = null; copy.end = null;             // a new trip re-dates itself
  // cities keep their identity (name/country/coords/hotel) but lose dates AND any
  // per-hotel "pay at hotel" state — those are bookings, not part of the template.
  copy.cities = (copy.cities || []).map(c => ({ ...c, in: null, out: null, flag: false, pay: "paid", payAmt: undefined }));
  copy.flights = []; copy.trains = []; copy.hotels = []; // bookings don't carry
  copy.spend = []; copy.deadlines = []; copy.events = [];
  copy.intel = { headline: "", checks: [] };
  copy.briefing = { text: "", date: "" };
  delete copy.onward;
  // Budget: a SEED trip carries the rich engine shape ({pot,cats,stages,committed});
  // flatten it to the simple {total,currency} a fresh trip + the wizard expect, so
  // it round-trips through Edit without being silently wiped. The pot becomes the
  // new total; the original's Asia-specific stages/committed don't belong here.
  if (copy.budget && copy.budget.cats) {
    copy.budget = { total: copy.budget.pot || 0, currency: (copy.fx && copy.fx.base) || "NZD" };
  }
  upsertUserTrip(copy);                            // writes store + atlas_user_trips + save()
  // Reuse the packing & prep list (the roadmap's "reuse packing/prep"): carry the
  // source's custom items / removals / categories / notes, but start UNTICKED — a
  // new trip hasn't been packed. Ticks live in the bucket's `prep`, left empty.
  const srcB = store.trips[id];
  if (srcB) {
    const b = ts(copy.id);
    b.prepAdd = JSON.parse(JSON.stringify(srcB.prepAdd || {}));
    b.prepRem = JSON.parse(JSON.stringify(srcB.prepRem || {}));
    b.prepCats = JSON.parse(JSON.stringify(srcB.prepCats || []));
    b.prepNotes = srcB.prepNotes || "";
    save();
  }
  return copy;
}

/* Remove a trip from the library. User trips are deleted; seed trips are hidden.
   We never remove the last remaining trip (keeps every view backed by a real trip,
   so there's no empty-active edge case to special-case everywhere). */
export function removeTrip(id) {
  if (trips().length <= 1) return false;                       // always keep one
  if (isSharedTrip(id) && window.BUDDY_SHARE) { window.BUDDY_SHARE.leave(id); return true; }  // shared → leave (share.js handles Firestore + local)
  if (isUserTrip(id)) {
    store.userTrips = (store.userTrips || []).filter(t => t.id !== id);
    try {
      const ut = JSON.parse(localStorage.getItem("atlas_user_trips") || "[]").filter(t => t.id !== id);
      localStorage.setItem("atlas_user_trips", JSON.stringify(ut));
    } catch (e) {}
  } else {
    store.hiddenTrips ||= [];
    if (!store.hiddenTrips.includes(id)) store.hiddenTrips.push(id);
  }
  if (store.trips && store.trips[id]) delete store.trips[id];  // drop its local deltas (notes/ticks/spend)
  if (store.activeTripId === id) store.activeTripId = (trips()[0] || DATA.trips[0]).id;
  save();
  window.dispatchEvent(new Event("buddy:tripchange"));
  return true;
}

/* ---- helpers exposed for share.js (multi-user shared trips) ---- */
window.BUDDY_TRIP_BY_ID = id => trips().find(t => t.id === id) || null;
window.BUDDY_FIRST_TRIP_ID = () => (trips().find(t => t.id !== store.activeTripId) || trips()[0] || DATA.trips[0]).id;
/* remove a trip from the personal library WITHOUT touching its deltas — share.js
   migrates those to the shareId. userTrip → spliced; seed → hidden. */
window.BUDDY_HIDE_TRIP = id => {
  if (isUserTrip(id)) {
    store.userTrips = (store.userTrips || []).filter(t => t.id !== id);
    try { const ut = JSON.parse(localStorage.getItem("atlas_user_trips") || "[]").filter(t => t.id !== id); localStorage.setItem("atlas_user_trips", JSON.stringify(ut)); } catch (e) {}
  } else { store.hiddenTrips ||= []; if (!store.hiddenTrips.includes(id)) store.hiddenTrips.push(id); }
};
/* stop-sharing: re-adopt a (formerly shared) trip as a personal user trip + its deltas.
   Writes userTrips directly (not via upsertUserTrip) so it can't be re-routed to the
   shared path — the caller has already cleared the shared state. */
window.BUDDY_KEEP_AS_USER_TRIP = (trip, deltas) => {
  if (!trip) return;
  store.userTrips ||= [];
  const i = store.userTrips.findIndex(t => t.id === trip.id);
  if (i >= 0) store.userTrips[i] = trip; else store.userTrips.push(trip);
  try { const ut = JSON.parse(localStorage.getItem("atlas_user_trips") || "[]"); const li = ut.findIndex(t => t.id === trip.id); if (li >= 0) ut[li] = trip; else ut.push(trip); localStorage.setItem("atlas_user_trips", JSON.stringify(ut)); } catch (e) {}
  if (deltas) store.trips[trip.id] = deltas;
  store.activeTripId = trip.id;
  save();
};

/* ---- live-state readers ---- */
export const booked = (t, id) => !!ts(t.id).trains[id];
export const paidCity = (t, city) => !!ts(t.id).paid[city];
export const ticked = (t, k) => !!ts(t.id).prep[k];

/* ---- dates ---- */
export const pd = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
export const today = (() => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); })();
/* local-date ISO ("YYYY-MM-DD") from parts — NOT toISOString(), which converts to UTC and
   lands on the previous day for UTC+ users (e.g. NZ). pd() parses these back as local midnight. */
export const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const todayISO = iso(today);
export const days = (a, b) => Math.round((pd(b) - a) / 864e5);
export const fmt = s => pd(s).toLocaleDateString("en-NZ", { weekday: "short", day: "numeric", month: "short" });
export const fmtShort = s => pd(s).toLocaleDateString("en-NZ", { day: "numeric", month: "short" });
export const rel = n => n === 0 ? "today" : n === 1 ? "tomorrow" : n > 0 ? `in ${n} days` : `${-n}d ago`;
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* where are we, by date, in a given trip? (null if not currently in it) */
export const whereNow = t => (t.cities || []).find(c => c.in && c.out && today >= pd(c.in) && today < pd(c.out)) || null;
export const tripPhase = t => {
  if (!t.start) return "planning";
  if (today < pd(t.start)) return "upcoming";
  if (t.end && today >= pd(t.end)) return "past";
  return "active";
};
export const daysToStart = t => t.start ? days(today, t.start) : null;

/* ---- FX (per-trip rates) ---- */
export const fxRates = t => (t.fx && t.fx.rates) || { NZD: 1 };
export const toNZD = (t, amt, cur) => amt * (fxRates(t)[cur] || 0);
export const convFx = (t, amt, from, to) => amt * (fxRates(t)[from] || 0) / (fxRates(t)[to] || 1);
export const money = n => (isFinite(n) ? n : 0).toLocaleString("en-NZ", { maximumFractionDigits: 0 });
export const money2 = n => (isFinite(n) ? n : 0).toLocaleString("en-NZ", { maximumFractionDigits: 2 });

/* great-circle km between two [lat,lng] points — for Journal/Wrapped distance stats */
export const haversine = (a, b) => {
  if (!a || !b) return 0;
  const R = 6371, r = Math.PI / 180;
  const dLat = (b[0] - a[0]) * r, dLng = (b[1] - a[1]) * r;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.min(1, Math.sqrt(s))));
};

/* ---- on-device AI key (BYO-key "instant" co-pilot). Lives OUTSIDE the synced store on
   purpose: it's a secret, stays on this device, never mirrored to Firebase (see settings.js). ---- */
const KEY_LS = "travelBuddy.aiKey";
export const getAiKey = () => { try { return localStorage.getItem(KEY_LS) || ""; } catch (e) { return ""; } };
export const setAiKey = k => { try { k ? localStorage.setItem(KEY_LS, k) : localStorage.removeItem(KEY_LS); } catch (e) {} };
export const hasAiKey = () => !!getAiKey();

/* ---- tiny render bus (views subscribe; save()/sync trigger a re-render) ---- */
const listeners = new Set();
export const onRender = fn => listeners.add(fn);
export const emitRender = () => listeners.forEach(fn => { try { fn(); } catch (e) { console.warn(e); } });
window.addEventListener("buddy:sync", emitRender);

/* shared SVG snippets */
export const tickSVG = `<svg viewBox="0 0 16 16" width="15" height="15"><path d="M3 8.5l3.2 3.2L13 5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
