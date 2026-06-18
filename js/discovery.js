/* Discover — surfaces your co-pilot's location/weather/time-aware picks for the
   active trip and lets you drop one straight onto a day in the planner. Two
   sources: trip.intel.suggestions (curated, "when"-tagged), plus the attractions
   for wherever you are right now (or the next city up if the trip hasn't started).
   Saving fires a buddy:plan-add event so the planner stays decoupled (see plan.js).
   Pure render, offline-safe, graceful when a trip has almost no data.
   Lives as the third pane of the PLAN tab (#plan-discover); save() re-renders it. */
import { activeTrip, whereNow, ts, save, today, todayISO, pd, esc, tickSVG, onRender } from "./core.js";

/* the city we mine attractions from: where you are now, else first upcoming city by date */
function focusCity(t) {
  const here = whereNow(t);
  if (here) return { city: here, here: true };
  const upcoming = (t.cities || [])
    .filter(c => c.in && pd(c.in) >= today)
    .sort((a, b) => pd(a.in) - pd(b.in))[0];
  if (upcoming) return { city: upcoming, here: false };
  return (t.cities || [])[0] ? { city: t.cities[0], here: false } : null;
}

/* build the full pick list (attractions first, then intel suggestions) */
function picks(t) {
  const out = { attr: [], intel: [], cityNm: "" };
  const fc = focusCity(t);
  if (fc) {
    out.cityNm = fc.city.nm;
    const info = (t.cityInfo || {})[fc.city.nm];
    const attractions = (info && info.attractions) || [];
    out.attr = attractions.map(a => ({
      id: fc.city.nm + "|" + a.n, city: fc.city.nm, title: a.n, why: a.d || "",
      when: "", icon: "📍", here: fc.here
    }));
  }
  out.intel = ((t.intel && t.intel.suggestions) || []).map(s => ({
    id: s.city + "|" + s.title, city: s.city, title: s.title, why: s.why || "",
    when: s.when || "", icon: "🔭", here: false
  }));
  return out;
}

/* the in-date of the city named `nm`, as an ISO string the planner can key on */
function dateFor(t, p) {
  if (p.here) return todayISO;   // a "right now" pick → land it today (local date, not UTC)
  const c = (t.cities || []).find(x => x.nm === p.city);
  return (c && c.in) || t.start;
}

function card(p, saved) {
  return `<div class="dsCard">
    <div class="dsIc">${p.icon}</div>
    <div class="dsMain">
      <div class="dsT">${esc(p.title)}</div>
      ${p.why ? `<div class="dsWhy">${esc(p.why)}</div>` : ""}
      <div class="dsMeta">${esc(p.city)}${p.when ? " · " + esc(p.when) : ""}</div>
    </div>
    <button class="dsSave${saved ? " saved" : ""}" data-save="${esc(p.id)}">${saved ? tickSVG + " Saved" : "＋ Save to a day"}</button>
  </div>`;
}

/* ---- the Plan tab's "Discover" pane (inline, not a sheet) ---- */
function paneHTML(t) {
  const p = picks(t), b = ts(t.id);
  b.saved = b.saved || {};
  const groups = [];
  if (p.attr.length) {
    const hdr = p.attr[0].here ? `Right now — ${esc(p.cityNm)}` : `Next up — ${esc(p.cityNm)}`;
    groups.push(`<div class="grouphdr">${hdr}</div>${p.attr.map(x => card(x, !!b.saved[x.id])).join("")}`);
  }
  if (p.intel.length) {
    groups.push(`<div class="grouphdr">Curated for this trip</div>${p.intel.map(x => card(x, !!b.saved[x.id])).join("")}`);
  }
  return groups.length
    ? `${groups.join("")}<div class="svFoot">Save a pick to drop it onto that day in your planner. Works offline.</div>`
    : `<div class="empty">No picks yet for this trip. Ask your co-pilot on Today — "what should I do in my first city?" — and they'll land ideas here.</div>`;
}

function renderPane() {
  const el = document.getElementById("plan-discover"); if (!el) return;
  el.innerHTML = paneHTML(activeTrip());
}
onRender(renderPane);

function savePick(id) {
  const t = activeTrip(), p = picks(t);
  const all = [...p.attr, ...p.intel];
  const pick = all.find(x => x.id === id); if (!pick) return;
  const note = pick.why ? (pick.why + (pick.city ? " · " + pick.city : "")) : pick.city;
  window.dispatchEvent(new CustomEvent("buddy:plan-add", {
    detail: { date: dateFor(t, pick), block: { time: "", title: pick.title, note, icon: pick.icon } }
  }));
  const b = ts(t.id); b.saved = b.saved || {}; b.saved[id] = true;
  save();          // persists + syncs + re-renders the pane (flips the button to Saved)
}

document.addEventListener("click", e => {
  const sv = e.target.closest("#plan-discover [data-save]");
  if (sv && !sv.classList.contains("saved")) savePick(sv.dataset.save);
});
