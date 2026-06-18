/* Trips — the multi-trip library (switch active trip) + the active trip's
   cities, with a slide-up city detail (weather, attractions, tips, notes). */
import { DATA, store, trips, activeTrip, setActiveTrip, removeTrip, cloneTrip, isUserTrip, isSharedTrip, isFirstRun, tripPhase, whereNow, ts, save, pd, today, fmt, fmtShort, esc, paidCity, onRender } from "./core.js";
import { openWizard } from "./wizard.js";
import { openJourney } from "./journey.js";

const $ = id => document.getElementById(id);
const PHASE_BADGE = { active: ["Active", "b-green"], upcoming: ["Upcoming", "b-blue"], planning: ["Planning", "b-orange"], past: ["Past", "b-grey"] };

function tripCards() {
  const activeId = activeTrip().id;
  return trips().map(t => {
    const [lab, cls] = PHASE_BADGE[tripPhase(t)] || ["", "b-grey"];
    const span = t.start ? `${fmtShort(t.start)}${t.end ? " – " + fmtShort(t.end) : " · open-ended"}` : "Dates open";
    const n = (t.cities || []).length;
    const active = t.id === activeId;
    const meta = [t.subtitle, span, n ? n + " cities" : ""].filter(Boolean).join(" · ");
    return `<div class="tripcard" role="button" tabindex="0" aria-label="Switch to ${esc(t.title)}" data-trip="${t.id}" style="${active ? "outline:3px solid var(--accent);outline-offset:-3px" : ""}">
      ${t.cover ? `<img src="${esc(t.cover)}" alt="" onerror="this.style.display='none'">` : ""}
      <div class="grad"></div>
      <div class="tr">${isSharedTrip(t.id) ? `<span class="badge b-grey" style="margin-right:6px">👥 Shared</span>` : ""}<span class="badge ${cls}">${lab}</span><button class="trip-menu" data-menu="${t.id}" aria-label="Manage ${esc(t.title)}">⋯</button></div>
      <div class="body"><div class="nm">${esc(t.title)}</div><div class="meta">${esc(meta)}</div></div>
    </div>`;
  }).join("");
}

function cityCards(t) {
  const here = whereNow(t);
  if (!(t.cities || []).length) return `<div class="empty">No cities yet — this trip is still open. Ask your co-pilot to start shaping it.</div>`;
  return t.cities.map((c, i) => {
    const cur = here && here.nm === c.nm;
    const nights = c.in && c.out ? Math.round((pd(c.out) - pd(c.in)) / 864e5) : null;
    const payBadge = c.pay === "due" ? `<span class="badge b-orange">Pay at hotel</span>` : (c.flag ? `<span class="badge b-red">!</span>` : "");
    const dateMeta = c.in && c.out ? `${fmtShort(c.in)} – ${fmtShort(c.out)} · ${nights}n` : c.in ? fmtShort(c.in) : "Dates TBD";
    return `<div class="city ${cur ? "current" : ""}" role="button" tabindex="0" aria-label="${esc(c.nm)} details" data-city="${i}">
      <img src="${esc(c.img)}" alt="" onerror="this.style.display='none'">
      <div class="grad"></div>
      <div class="tr">${payBadge}</div>
      <div class="body"><div class="nm">${esc(c.nm)}<span class="cc">${esc(c.cc)}</span></div>
        <div class="meta">${dateMeta}${c.hotel ? " · " + esc(c.hotel) : ""}</div></div>
    </div>`;
  }).join("");
}

/* ---- city detail sheet (built on demand, reuses .sheet) ---- */
let sheet;
function ensureSheet() {
  if (sheet) return sheet;
  sheet = document.createElement("div");
  sheet.className = "sheet"; sheet.id = "citySheet";
  sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); sheet.setAttribute("aria-labelledby", "csTitle");
  sheet.innerHTML = `<div class="sheet-bar"><div class="ttl" id="csTitle"></div><button id="csClose">Done</button></div><div class="chat" id="csBody" style="display:block"></div>`;
  document.body.appendChild(sheet);
  sheet.addEventListener("click", e => { if (e.target.id === "csClose") sheet.classList.remove("open"); });
  sheet.addEventListener("input", e => { if (e.target.id === "csNote") { const t = activeTrip(); ts(t.id).cityNotes[e.target.dataset.city] = e.target.value; save(); } });
  return sheet;
}
function openCity(i) {
  const t = activeTrip(), c = t.cities[i]; if (!c) return;
  const info = (t.cityInfo || {})[c.nm] || {};
  const s = ensureSheet();
  $("csTitle").textContent = c.nm;
  const nights = c.in && c.out ? Math.round((pd(c.out) - pd(c.in)) / 864e5) : null;
  const note = ts(t.id).cityNotes[c.nm] || "";
  const att = (info.attractions || []).map(a => `<div class="row"><div class="main"><div class="t">${esc(a.n)}</div><div class="d">${esc(a.d)}</div></div></div>`).join("");
  const tips = (info.tips || []).map(x => `<div class="row"><div class="main"><div class="d" style="color:var(--ink)">💡 ${esc(x)}</div></div></div>`).join("");
  $("csBody").innerHTML = `
    <div class="city" style="min-height:170px;margin-bottom:12px"><img src="${esc(c.img)}" alt="" onerror="this.style.display='none'"><div class="grad"></div>
      <div class="body"><div class="nm" style="font-size:26px">${esc(c.nm)}</div><div class="meta">${c.in && c.out ? `${fmt(c.in)} – ${fmt(c.out)} · ${nights} nights` : (c.in ? fmt(c.in) : "Dates TBD")}${c.hotel ? " · " + esc(c.hotel) : ""}</div></div></div>
    ${info.weather ? `<div class="copilot" style="box-shadow:none;margin-bottom:12px"><div class="cop-msg" style="margin:0">☀️ ${esc(info.weather)}</div></div>` : ""}
    ${c.pay === "due" ? `<div class="group" style="margin-bottom:12px"><div class="row"><div class="main"><div class="t">Pay at hotel</div><div class="d">${esc(c.payAmt || "")}</div></div></div></div>` : ""}
    ${att ? `<div class="grouphdr">Don't miss</div><div class="group" style="margin-bottom:12px">${att}</div>` : ""}
    ${tips ? `<div class="grouphdr">Local know-how</div><div class="group" style="margin-bottom:12px">${tips}</div>` : ""}
    <div class="grouphdr">Your notes</div>
    <textarea id="csNote" data-city="${esc(c.nm)}" placeholder="Anything you want to remember about ${esc(c.nm)}…" style="width:100%;border:0;background:var(--surface);border-radius:14px;padding:13px 15px;color:var(--ink);font-size:14.5px;line-height:1.55;box-shadow:var(--shadow);resize:vertical;min-height:80px;font-family:inherit">${esc(note)}</textarea>
    <div style="height:30px"></div>`;
  s.classList.remove("open"); void s.offsetWidth;   // force reflow so the slide-up transition runs (no rAF dependency)
  s.classList.add("open");
}
/* expose the city-detail sheet so other views (the Today "Tonight" card) can open
   a city by its index into activeTrip().cities — the sheet is tab-independent. */
window.BUDDY_OPEN_CITY = openCity;

/* ---- trip manage sheet (set active / edit / remove) ---- */
let manageSheet;
function ensureManageSheet() {
  if (manageSheet) return manageSheet;
  manageSheet = document.createElement("div");
  manageSheet.className = "sheet"; manageSheet.id = "tripManage";
  manageSheet.setAttribute("role", "dialog"); manageSheet.setAttribute("aria-modal", "true"); manageSheet.setAttribute("aria-labelledby", "mgTitle");
  manageSheet.innerHTML = `<div class="sheet-bar"><div class="ttl" id="mgTitle"></div><button id="mgClose">Done</button></div><div class="chat" id="mgBody" style="display:block;padding:10px 16px 26px"></div>`;
  document.body.appendChild(manageSheet);
  manageSheet.addEventListener("click", e => {
    if (e.target.id === "mgClose") { manageSheet.classList.remove("open"); return; }
    const act = e.target.closest("[data-act]"); if (!act) return;
    const id = manageSheet.dataset.trip, action = act.dataset.act;
    const t = trips().find(x => x.id === id); if (!t) return;
    if (action === "activate") {
      setActiveTrip(id); manageSheet.classList.remove("open");
      window.dispatchEvent(new Event("buddy:switchtab-today"));
    } else if (action === "edit") {
      manageSheet.classList.remove("open"); openWizard(null, t);
    } else if (action === "legs") {
      manageSheet.classList.remove("open"); openJourney(id);
    } else if (action === "duplicate") {
      // Add a fresh planning copy to the library WITHOUT switching away from the
      // trip you're on (cloneTrip's save() re-renders the list, so the new "(copy)"
      // card appears). Rename / re-date it via its own ⋯ → Edit when you're ready.
      cloneTrip(id);
      manageSheet.classList.remove("open");
    } else if (action === "share") {
      manageSheet.classList.remove("open");
      if (!window.BUDDY_SHARE || !window.BUDDY_SHARE.signedIn()) { alert("Sign in on Today first — sharing needs your account so your companion can sync with you."); return; }
      window.BUDDY_SHARE.create(id).then(r => {
        if (r && r.shareId) openShare(r.shareId);
        else if (r && r.error === "signin") alert("Sign in on Today first to share.");
        else alert("Couldn't start sharing" + (r && r.message ? `:\n${r.message}` : ".\nCheck you're online and the sharedTrips rules are published (SETUP.md)."));
      });
    } else if (action === "sharing") {
      manageSheet.classList.remove("open"); openShare(id);
    } else if (action === "remove") {
      const msg = isUserTrip(id)
        ? `Delete “${t.title}”? This removes the trip and its notes on this device.`
        : `Remove “${t.title}” from your trip list?`;
      if (confirm(msg)) { removeTrip(id); manageSheet.classList.remove("open"); }
    }
  });
  return manageSheet;
}
function openManage(id) {
  const t = trips().find(x => x.id === id); if (!t) return;
  const s = ensureManageSheet();
  s.dataset.trip = id;
  $("mgTitle").textContent = t.title;
  const isActive = t.id === activeTrip().id;
  const isUser = isUserTrip(id);
  const isShared = isSharedTrip(id);
  const editable = isUser || isShared;          // shared trips are full co-plan → editable
  const isLast = trips().length <= 1;
  const rows = [];
  if (!isActive) rows.push(`<button class="mg-row" data-act="activate"><span class="mg-ic">📍</span><div><div class="mg-t">Make active</div><div class="mg-d">Show this trip across the app</div></div></button>`);
  if (editable) rows.push(`<button class="mg-row" data-act="edit"><span class="mg-ic">✏️</span><div><div class="mg-t">Edit trip</div><div class="mg-d">Name, dates, budget &amp; cities</div></div></button>`);
  if (editable) rows.push(`<button class="mg-row" data-act="legs"><span class="mg-ic">✈️</span><div><div class="mg-t">Flights &amp; trains</div><div class="mg-d">Add your booked legs &amp; transfers</div></div></button>`);
  rows.push(`<button class="mg-row" data-act="duplicate"><span class="mg-ic">📋</span><div><div class="mg-t">Duplicate as new trip</div><div class="mg-d">Reuse cities, budget &amp; packing</div></div></button>`);
  rows.push(isShared
    ? `<button class="mg-row" data-act="sharing"><span class="mg-ic">👥</span><div><div class="mg-t">Sharing &amp; members</div><div class="mg-d">See who's in, copy the link, or leave</div></div></button>`
    : `<button class="mg-row" data-act="share"><span class="mg-ic">👥</span><div><div class="mg-t">Share trip — plan together</div><div class="mg-d">Invite a companion to co-plan in real time</div></div></button>`);
  if (!isShared) rows.push(isLast
    ? `<div class="mg-row mg-disabled"><span class="mg-ic">🗑️</span><div><div class="mg-t">Remove trip</div><div class="mg-d">Add another trip first — you need at least one.</div></div></div>`
    : `<button class="mg-row mg-danger" data-act="remove"><span class="mg-ic">🗑️</span><div><div class="mg-t">${isUser ? "Delete trip" : "Remove from list"}</div><div class="mg-d">${isUser ? "Deletes it on this device" : "Hides this trip"}</div></div></button>`);
  $("mgBody").innerHTML = rows.join("");
  s.classList.remove("open"); void s.offsetWidth;
  s.classList.add("open");
}

/* ---- share sheet (invite link + members + leave/stop) ---- */
let shareSheet;
function ensureShareSheet() {
  if (shareSheet) return shareSheet;
  shareSheet = document.createElement("div");
  shareSheet.className = "sheet"; shareSheet.id = "shareSheet";
  shareSheet.setAttribute("role", "dialog"); shareSheet.setAttribute("aria-modal", "true"); shareSheet.setAttribute("aria-labelledby", "shTitle");
  shareSheet.innerHTML = `<div class="sheet-bar"><div class="ttl" id="shTitle">Share trip</div><button id="shClose">Done</button></div><div class="chat" id="shBody" style="display:block;padding:14px 16px 26px"></div>`;
  document.body.appendChild(shareSheet);
  shareSheet.addEventListener("click", e => {
    if (e.target.id === "shClose") { shareSheet.classList.remove("open"); return; }
    if (e.target.id === "shCopy") {
      const inp = $("shLink");
      if (inp) { inp.focus(); inp.select(); try { navigator.clipboard.writeText(inp.value); } catch (_) { try { document.execCommand("copy"); } catch (_) {} } e.target.textContent = "Copied ✓"; setTimeout(() => { e.target.textContent = "Copy link"; }, 1600); }
      return;
    }
    const act = e.target.closest("[data-sh]"); if (!act) return;
    const id = shareSheet.dataset.trip, action = act.dataset.sh;
    if (action === "leave") { if (confirm("Leave this shared trip? It stays for the others. You can rejoin with the link.")) { window.BUDDY_SHARE && window.BUDDY_SHARE.leave(id); shareSheet.classList.remove("open"); } }
    else if (action === "stop") { if (confirm("Stop sharing for everyone? You'll keep a personal copy; the others lose access.")) { window.BUDDY_SHARE && window.BUDDY_SHARE.stop(id); shareSheet.classList.remove("open"); } }
  });
  return shareSheet;
}
function openShare(id) {
  const s = ensureShareSheet(); s.dataset.trip = id;
  const t = trips().find(x => x.id === id);
  $("shTitle").textContent = t ? t.title : "Share trip";
  const SH = window.BUDDY_SHARE;
  const link = SH ? SH.link(id) : "";
  const meta = SH ? SH.meta(id) : {};
  const members = SH ? SH.members(id) : [];
  const owner = SH ? SH.isOwner(id) : false;
  const canManage = !!(SH && SH.signedIn());   // signed-out leave()/stop() would desync membership
  const info = meta.memberInfo || {};
  const memRows = members.length
    ? members.map(uid => { const mi = info[uid] || {}; const nm = mi.name || mi.email || "Traveller"; const own = meta.owner === uid; return `<div class="row"><div class="main"><div class="t">${esc(nm)}${own ? " · owner" : ""}</div>${mi.email && mi.email !== nm ? `<div class="d">${esc(mi.email)}</div>` : ""}</div></div>`; }).join("")
    : `<div class="row"><div class="main"><div class="d">Just you so far — send the link to add a companion.</div></div></div>`;
  $("shBody").innerHTML = `
    <div class="fField"><div class="fLabel">Invite link</div>
      <div class="fRow"><input class="fInput" id="shLink" readonly value="${esc(link)}" style="flex:1;min-width:0"><button class="fBtn" id="shCopy" style="width:auto;margin-top:0;padding:0 16px;white-space:nowrap">Copy link</button></div>
      <div class="fHint">Anyone you send this to can join and co-plan once they sign in. Share it yourself (text/email) — it's not posted anywhere.</div>
    </div>
    <div class="grouphdr">Members</div>
    <div class="group">${memRows}</div>
    <div style="height:16px"></div>
    ${!canManage
      ? `<div class="fHint">Sign in on Today to manage sharing (leave or stop sharing).</div>`
      : owner
        ? `<button class="fBtn danger" data-sh="stop">Stop sharing for everyone</button>`
        : `<button class="fBtn danger" data-sh="leave">Leave this trip</button>`}`;
  s.classList.remove("open"); void s.offsetWidth;
  s.classList.add("open");
}

/* ---- first-run welcome (shown once to a brand-new user) ---- */
let welcomeDismissed = !!localStorage.getItem("atlas_welcomed");
function maybeShowWelcome() {
  if (welcomeDismissed) return;
  const hasOwn = (store.userTrips || []).length > 0;
  if (hasOwn) {
    welcomeDismissed = true;
    document.getElementById("firstRunBanner")?.remove();
    return;
  }
  const existing = document.getElementById("firstRunBanner");
  if (existing) return;
  const banner = document.createElement("div");
  banner.id = "firstRunBanner";
  banner.className = "frBanner";
  banner.innerHTML = `
    <div class="frEmoji">✈️</div>
    <div class="frTitle">Welcome to Journee</div>
    <div class="frBody">You're looking at a sample trip. Tap <b>Plan a new trip</b> below to build your own — add your dates, cities, and budget in about a minute.</div>
    <button class="frDismiss" id="frDismiss">Got it</button>`;
  const tripsEl = document.getElementById("tp-trips");
  if (tripsEl) tripsEl.insertAdjacentElement("beforebegin", banner);
  document.getElementById("frDismiss")?.addEventListener("click", () => {
    localStorage.setItem("atlas_welcomed", "1");
    welcomeDismissed = true;
    banner.remove();
  });
}

export function renderTrips() {
  const t = activeTrip();
  $("tp-trips").innerHTML = tripCards();
  const newCard = document.createElement("div");
  newCard.className = "new-trip-card";
  newCard.id = "newTripCard";
  newCard.innerHTML = `<span class="new-trip-plus">＋</span><div>Plan a new trip</div>`;
  newCard.addEventListener("click", () => openWizard());
  document.getElementById("tp-trips").appendChild(newCard);
  maybeShowWelcome();
  $("tp-cities").innerHTML = cityCards(t);
  $("tp-onward").innerHTML = (t.onward || []).length
    ? (t.onward).map(o => `<div class="row"><div class="main"><div class="t">${esc(o.c)}</div><div class="d">${esc(o.v)}</div></div></div>`).join("")
    : "";
  $("tp-onward-hdr").style.display = (t.onward || []).length ? "" : "none";
}

document.addEventListener("click", e => {
  const mb = e.target.closest("[data-menu]");
  if (mb) { openManage(mb.dataset.menu); return; }      // ⋯ on a trip card — manage, don't switch
  const tc = e.target.closest("[data-trip]");
  if (tc) { setActiveTrip(tc.dataset.trip); window.dispatchEvent(new Event("buddy:switchtab-today")); return; }
  const cc = e.target.closest("[data-city]");
  if (cc && cc.closest("#tp-cities")) openCity(+cc.dataset.city);
});
onRender(renderTrips);
