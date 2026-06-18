/* Trip Wrapped — a cinematic, always-available recap of the active trip.
   Pure compute from the canonical trip + your on-device spend log (no storage,
   no network) — so it works on a plane and behind the firewall. Tense follows
   tripPhase: a recap when it's done, "so far" while you're in it, a teaser
   before you go. Every number is guarded so nothing ever renders NaN/0-noise.
   Lives on the More tab. */
import { BRAND, activeTrip, ts, tripPhase, days, pd, haversine, toNZD, money, esc, onRender } from "./core.js";

// city.cc values that aren't a plain country name → a real country (like survive.js)
const NORM = { "SAR": "Hong Kong", "Hunan": "China" };

/* ---- compute everything from the active trip, guarding every number ---- */
function stats(t) {
  const cities = (t.cities || []).filter(Boolean);
  const b = ts(t.id); b.localSpend = b.localSpend || [];

  // countries = unique normalised cc
  const countries = new Set(cities.map(c => NORM[c.cc] || c.cc).filter(Boolean)).size;

  // nights per city (in→out) + longest stay
  let nights = 0, topCity = null, topNights = 0;
  const byCity = [];
  cities.forEach(c => {
    const n = (c.in && c.out) ? Math.max(0, days(pd(c.in), c.out)) : 0;
    nights += n;
    if (c.nm) byCity.push({ nm: c.nm, n });
    if (n > topNights) { topNights = n; topCity = c.nm; }
  });

  // trip length: start..end, else start..last city's out
  let lengthDays = 0;
  const lastOut = cities.map(c => c.out).filter(Boolean).sort().slice(-1)[0];
  const endStr = t.end || lastOut;
  if (t.start && endStr) lengthDays = Math.max(0, days(pd(t.start), endStr));

  // distance: sum haversine over consecutive cities that both have ll
  let km = 0;
  for (let i = 0; i < cities.length - 1; i++) {
    const a = cities[i].ll, z = cities[i + 1].ll;
    if (a && z) km += haversine(a, z);
  }

  // spend (NZD): on-device log (has a currency) + any trip.spend rows
  const cat = {};
  let spendNZD = 0, expenses = 0;
  b.localSpend.forEach(s => {
    const v = toNZD(t, +s.amt || 0, s.cur);
    if (v > 0) { spendNZD += v; expenses++; if (s.cat) cat[s.cat] = (cat[s.cat] || 0) + v; }
  });
  (t.spend || []).forEach(s => {
    const v = s.cur ? toNZD(t, +s.amt || 0, s.cur) : (+s.amt || 0);   // trip rows may already be NZD
    if (v > 0) { spendNZD += v; expenses++; const c = s.cat || s.what; if (c) cat[c] = (cat[c] || 0) + v; }
  });
  let topCat = null, topCatV = 0;
  Object.keys(cat).forEach(k => { if (cat[k] > topCatV) { topCatV = cat[k]; topCat = k; } });

  return {
    cities: cities.length, countries, nights, lengthDays, km,
    trains: (t.trains || []).length, flights: (t.flights || []).length,
    spendNZD: Math.round(spendNZD), expenses, topCat, topCity, topNights,
    linger: byCity.filter(c => c.n > 0).sort((a, z) => z.n - a.n).slice(0, 3),
  };
}

/* ---- framing by phase: kicker / headline / subline tense ---- */
function frame(t, s) {
  const phase = tripPhase(t);
  const kicker = phase === "past" ? "TRIP WRAPPED" : phase === "active" ? "YOUR TRIP SO FAR" : "THE TRIP AHEAD";
  // punchy headline: prefer "km across countries", fall back to whatever's known
  let big;
  if (s.km && s.countries) big = `${money(s.km)} km across ${s.countries} ${s.countries === 1 ? "country" : "countries"}`;
  else if (s.cities && s.countries) big = `${s.cities} ${s.cities === 1 ? "city" : "cities"}, ${s.countries} ${s.countries === 1 ? "country" : "countries"}`;
  else if (s.cities) big = `${s.cities} ${s.cities === 1 ? "city" : "cities"} on the map`;
  else big = esc(t.title || "Your trip");
  // subline tense
  const bits = [];
  if (s.cities) bits.push(`${s.cities} ${s.cities === 1 ? "city" : "cities"}`);
  if (s.nights) bits.push(`${s.nights} ${s.nights === 1 ? "night" : "nights"}`);
  const join = bits.join(" · ");
  const sub = phase === "past" ? (join || "Your journey, recapped")
    : phase === "active" ? (join ? join + " — and counting" : "The story so far")
      : (join ? "Coming up: " + join : "Your trip, ready to roll");
  return { kicker, big, sub };
}

/* ---- More-tab launcher ---- */
function renderLaunch() {
  const el = document.getElementById("more-wrapped"); if (!el) return;
  const t = activeTrip(), s = stats(t);
  const cityW = n => `${n} ${n === 1 ? "city" : "cities"}`;
  const sub = (s.cities && s.km) ? `${cityW(s.cities)} · ${money(s.km)} km`
    : s.cities ? `${cityW(s.cities)} · ${s.countries} ${s.countries === 1 ? "country" : "countries"}`
      : "Your trip, recapped";
  el.innerHTML = `<button class="toolCard wrapped" id="openWrapped" type="button">
    <div class="toolIcon">🎞️</div>
    <div class="toolTxt"><div class="toolT">Trip Wrapped</div>
      <div class="toolD">${esc(sub)}</div></div>
    <div class="toolArrow">→</div></button>`;
}
onRender(renderLaunch);

/* ---- the sheet ---- */
let sheet;
function ensure() {
  if (sheet) return sheet;
  sheet = document.createElement("div");
  sheet.className = "sheet"; sheet.id = "wrappedSheet";
  sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); sheet.setAttribute("aria-label", "Trip Wrapped");
  document.body.appendChild(sheet);
  sheet.addEventListener("click", e => { if (e.target.id === "wrClose") sheet.classList.remove("open"); });
  return sheet;
}

// one stat card — only emitted by callers when the value is meaningful
const card = (n, l, wide) => `<div class="wStat${wide ? " wide" : ""}"><div class="n">${esc(n)}</div><div class="l">${esc(l)}</div></div>`;

function bodyHTML() {
  const t = activeTrip(), s = stats(t), f = frame(t, s);

  // pick ~6–8 stats that actually have known/non-zero values; skip the noise
  const cards = [];
  if (s.cities) cards.push(card(s.cities, s.cities === 1 ? "City" : "Cities"));
  if (s.countries) cards.push(card(s.countries, s.countries === 1 ? "Country" : "Countries"));
  if (s.km) cards.push(card(money(s.km), "km travelled"));
  if (s.nights) cards.push(card(s.nights, s.nights === 1 ? "Night away" : "Nights away"));
  if (s.lengthDays) cards.push(card(s.lengthDays, s.lengthDays === 1 ? "Day" : "Days"));
  if (s.trains) cards.push(card(s.trains, s.trains === 1 ? "Train leg" : "Train legs"));
  if (s.flights) cards.push(card(s.flights, s.flights === 1 ? "Flight" : "Flights"));
  if (s.spendNZD) cards.push(card("NZ$" + money(s.spendNZD), s.expenses ? `Spent · ${s.expenses} log${s.expenses === 1 ? "" : "s"}` : "Spent"));
  if (s.topCat) cards.push(card(s.topCat, "Top spend"));
  if (s.topCity && s.topNights) cards.push(card(s.topCity, `Longest stay · ${s.topNights} night${s.topNights === 1 ? "" : "s"}`));

  // make the first card a full-width highlight so the grid never looks bare
  const grid = cards.length
    ? `<div class="wrapGrid">${cards.map((c, i) => i === 0 ? c.replace('class="wStat"', 'class="wStat wide"') : c).join("")}</div>`
    : `<div class="empty">Add your cities and a few costs and your Wrapped fills in automatically.</div>`;

  const linger = s.linger.length >= 2
    ? `<div class="grouphdr">Where you lingered</div><div class="group wList">${s.linger.map(c =>
        `<div class="row"><div class="main"><div class="t">${esc(c.nm)}</div></div><div class="r">${c.n} night${c.n === 1 ? "" : "s"}</div></div>`).join("")}</div>`
    : "";

  return `<div class="sheet-bar"><div class="ttl">🎞️ Trip Wrapped</div><button id="wrClose">Done</button></div>
    <div class="svBody" id="wrappedBody">
      <div class="wrapHero">
        <div class="wt">${esc(BRAND.name)} · ${esc(f.kicker)}</div>
        <div class="wbig">${f.big}</div>
        <div class="wsub">${esc(f.sub)}</div>
      </div>
      ${grid}
      ${linger}
      <div class="svFoot">${esc(t.title || "Your trip")} · computed on this device, works offline.</div>
    </div>`;
}

export function openWrapped() {
  const s = ensure(); s.innerHTML = bodyHTML();
  s.classList.remove("open"); void s.offsetWidth;   // force reflow so the slide-up runs
  s.classList.add("open");
}
window.openWrapped = openWrapped;
document.addEventListener("click", e => { if (e.target.closest("#openWrapped")) openWrapped(); });
