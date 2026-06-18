/* Border & arrival — a per-crossing arrival checklist for the whole route.
   Crossings are derived from the trip's city sequence (a crossing = the first
   city, plus any time the normalised country changes between two cities); the one
   coming up next is highlighted. Each card is a country "arrival kit" — generic
   tasks plus a few country-specific extras — and your ticks live on-device
   (ts().borders), so it works on a plane and behind the firewall. More tab. */
import { DATA, activeTrip, ts, save, esc, tickSVG, onRender, today, days, rel, fmt } from "./core.js";

// city.cc values that aren't a plain country name → the real country (like survive.js)
const NORM = { "SAR": "Hong Kong", "Hunan": "China" };
const norm = cc => NORM[cc] || cc;
const flagFor = country => { const e = (DATA.emergency || []).find(x => x.country === country); return (e && e.flag) || "📍"; };

// generic arrival kit for every country, plus a few country-specific extras
const GENERIC = ["Visa / entry sorted", "Local eSIM or SIM topped up", "Some local cash for day one", "Offline map downloaded", "Onward-ticket proof handy if asked"];
const EXTRA = {
  China: ["VPN installed AND tested before you land", "Alipay / WeChat Pay set up", "Passport on you — it IS your train & site ticket"],
  Japan: ["Suica added to Apple Wallet", "Cash from a 7-Bank ATM"],
  "Hong Kong": ["Octopus card in Apple Wallet"],
};

/* derive crossings from the active trip's city sequence */
function crossings(t) {
  const cities = t.cities || [];
  const out = [];
  let prevCountry = null, prevCity = null;
  cities.forEach(c => {
    const country = norm(c.cc);
    if (prevCountry === null) {           // initial arrival into the trip
      out.push({ id: `${country}|${c.in}`, country, date: c.in, from: null, to: c.nm });
    } else if (country !== prevCountry) {  // a real country change between two cities
      out.push({ id: `${country}|${c.in}`, country, date: c.in, from: prevCity, to: c.nm });
    }
    prevCountry = country; prevCity = c.nm;
  });
  out.sort((a, b) => (a.date || "").localeCompare(b.date || ""));   // dates-open / cloned trips have null city dates
  // mark the next upcoming crossing (first one not yet past)
  const next = out.find(x => x.date && days(today, x.date) >= 0);
  if (next) next.isNext = true;
  return out;
}

/* tasks for a crossing's country = generic + country extras + any onward visa note */
function tasksFor(t, country) {
  const tasks = [...GENERIC, ...(EXTRA[country] || [])];
  const ow = (t.onward || []).find(o => o.c === country);
  if (ow && ow.v) tasks.push("Visa: " + ow.v);
  return tasks;
}
const TKEY = (crossingId, task) => `${crossingId}|${task}`;
const ticked = (t, key) => !!(ts(t.id).borders || {})[key];

/* ---- More-tab launcher ---- */
function renderLaunch() {
  const el = document.getElementById("more-borders"); if (!el) return;
  const t = activeTrip();
  const xs = crossings(t);
  const next = xs.find(x => x.isNext);
  const sub = next ? `Next: ${esc(next.country)} · ${esc(rel(days(today, next.date)))}` : "Crossings &amp; arrival checklists";
  el.innerHTML = `<button class="toolCard borders" id="openBorders" type="button">
    <div class="toolIcon">🛂</div>
    <div class="toolTxt"><div class="toolT">Border &amp; arrival</div>
      <div class="toolD">${sub} · offline</div></div>
    <div class="toolArrow">→</div></button>`;
}
onRender(renderLaunch);

/* ---- the sheet ---- */
let sheet;
function ensure() {
  if (sheet) return sheet;
  sheet = document.createElement("div");
  sheet.className = "sheet"; sheet.id = "bordersSheet";
  sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); sheet.setAttribute("aria-label", "Border and arrival");
  document.body.appendChild(sheet);
  sheet.addEventListener("click", onClick);
  return sheet;
}

function card(t, x) {
  const dn = x.date ? days(today, x.date) : null;   // null date = dates-open / cloned trip (see crossings sort)
  const cls = dn == null ? "" : x.isNext && dn >= 0 && dn <= 14 ? " now" : dn < 0 ? " done" : "";
  const when = x.date ? esc(fmt(x.date)) : "Dates open";
  const sub = x.from ? `${esc(x.from)} → ${esc(x.to)} · ${when}` : `${esc(x.to)} · ${when}`;
  const items = tasksFor(t, x.country).map(task => {
    const k = TKEY(x.id, task), on = ticked(t, k);
    return `<div class="bdItem${on ? " on" : ""}" role="button" tabindex="0" aria-pressed="${on}" data-key="${esc(k)}">
      <div class="bdChk">${on ? tickSVG : ""}</div>
      <div class="bdTxt">${esc(task)}</div>
    </div>`;
  }).join("");
  return `<div class="bdCard${cls}">
    <div class="bdTop"><span class="bdFlag">${flagFor(x.country)}</span>
      <span class="bdRoute">Into ${esc(x.country)}</span>
      <span class="bdWhen${dn != null && dn >= 0 && dn <= 7 ? " soon" : ""}">${dn == null ? "Dates open" : esc(rel(dn))}</span></div>
    <div class="bdSub">${sub}</div>
    ${items}
  </div>`;
}

function bodyHTML() {
  const t = activeTrip();
  const xs = crossings(t);
  let body;
  if (!(t.cities || []).length) {
    body = `<div class="empty">No cities yet on this trip. Add your route and your arrival checklists appear here.</div>`;
  } else {
    body = xs.map(x => card(t, x)).join("");
  }
  return `<div class="sheet-bar"><div class="ttl">🛂 Border &amp; arrival</div><button id="bordersClose">Done</button></div>
    <div class="svBody" id="bordersBody">
      ${body}
      <div class="svFoot">Arrival kits per country · ticks saved on this device, works offline. Confirm visa rules locally.</div>
    </div>`;
}

function toggle(itemEl) {
  const k = itemEl.dataset.key, b = ts(activeTrip().id);
  b.borders = b.borders || {};
  if (b.borders[k]) delete b.borders[k]; else b.borders[k] = true;
  save();
  itemEl.classList.toggle("on", !!b.borders[k]);
  itemEl.querySelector(".bdChk").innerHTML = b.borders[k] ? tickSVG : "";
}

function onClick(e) {
  if (e.target.id === "bordersClose") { sheet.classList.remove("open"); return; }
  const item = e.target.closest(".bdItem");
  if (item) toggle(item);
}

export function openBorders() {
  const s = ensure(); s.innerHTML = bodyHTML();
  s.classList.remove("open"); void s.offsetWidth;   // force reflow so the slide-up runs
  s.classList.add("open");
}
window.openBorders = openBorders;
document.addEventListener("click", e => { if (e.target.closest("#openBorders")) openBorders(); });
