/* Survive / Help — one-tap, fully offline emergency card.
   Per-country emergency numbers for the whole journey, NZ-help pointers, and
   what-to-do-if-it-goes-wrong steps. Pure render from DATA.emergency, so it
   works on a plane and behind the firewall. Lives on the More tab. */
import { DATA, activeTrip, whereNow, esc, onRender } from "./core.js";

// city.cc values that aren't a plain country name → the emergency entry's country
const NORM = { "SAR": "Hong Kong", "Hunan": "China" };
// Home-country consular pointers come from the traveller's profile, not hardcoded —
// so a Kiwi sees SafeTravel, a Brit could see their own. Both optional.
const HOME = (DATA.profile && DATA.profile.homeCountry) || null;     // e.g. "New Zealand"
const ADVISORY = (DATA.profile && DATA.profile.advisory) || null;    // { name, url }

function currentCountry() {
  const here = whereNow(activeTrip());
  if (!here) return null;
  return NORM[here.cc] || here.cc;
}

function callBtns(c) {
  return c.nums.map(x =>
    `<a class="callbtn" href="tel:${esc(String(x.n).replace(/\s/g, ""))}"><span class="cn">${esc(x.n)}</span><span class="cl">${esc(x.label)}</span></a>`
  ).join("");
}

function countryCard(c, isHere) {
  return `<div class="emCard${isHere ? " here" : ""}">
    <div class="emTop"><span class="emFlag">${c.flag || "📍"}</span><span class="emName">${esc(c.country)}</span>${isHere ? `<span class="emYou">You're here</span>` : ""}</div>
    <div class="emCalls">${callBtns(c)}</div>
    ${c.note ? `<div class="emNote">${esc(c.note)}</div>` : ""}
    <div class="emEmb">🏛️ ${HOME ? esc(HOME) + " help" : "Consular help"}: ${esc(c.embassy || "find your nearest embassy or consulate")}</div>
  </div>`;
}

let sheet;
function ensure() {
  if (sheet) return sheet;
  sheet = document.createElement("div");
  sheet.className = "sheet"; sheet.id = "surviveSheet";
  sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); sheet.setAttribute("aria-label", "Emergency and help");
  document.body.appendChild(sheet);
  sheet.addEventListener("click", e => { if (e.target.id === "svClose") sheet.classList.remove("open"); });
  return sheet;
}

function sheetHTML() {
  const cur = currentCountry();
  const list = DATA.emergency || [];
  // current country first, rest in journey order
  const ordered = cur ? list.slice().sort((a, b) => (b.country === cur) - (a.country === cur)) : list;
  return `
    <div class="sheet-bar"><div class="ttl">🆘 Emergency &amp; Help</div><button id="svClose">Done</button></div>
    <div class="svBody">
      <div class="svUniversal">📱 From a mobile, <b>112</b> connects to emergency services across much of the world — but not everywhere, and some countries use their own numbers. Your current country's exact numbers are at the top below. When you call, say your <b>location first</b>.</div>
      ${ordered.map(c => countryCard(c, c.country === cur)).join("")}
      <div class="svSteps">
        <div class="svStepsH">If your passport or cards are gone</div>
        <ol>
          <li>Report to local police and get a written report — you'll need it.</li>
          <li>Freeze cards in your bank app; keep one backup card stored separately.</li>
          <li>Contact your embassy or consulate (above)${ADVISORY ? ` and register at <a href="${esc(ADVISORY.url)}" target="_blank" rel="noopener">${esc(ADVISORY.name)}</a>` : " and register with your country's travel advisory"}.</li>
          <li>Your scanned passport &amp; docs are in the cloud (Prep checklist).</li>
        </ol>
      </div>
      <div class="svIns">🛡️ Travel insurance: <b>add your policy number + 24-hour assistance line</b> — ask your co-pilot to save it here.</div>
      <div class="svFoot">General references — confirm locally. Works offline.</div>
    </div>`;
}

export function openSurvive() {
  const s = ensure(); s.innerHTML = sheetHTML();
  s.classList.remove("open"); void s.offsetWidth;   // force reflow so the slide-up runs
  s.classList.add("open");
}
window.openSurvive = openSurvive;

/* the More tab owns a prominent safety launcher (other tools render into their own slots) */
function renderMore() {
  const el = document.getElementById("more-survive"); if (!el) return;
  const cur = currentCountry();
  el.innerHTML = `
    <button class="sosCard" id="openSurvive" type="button">
      <div class="sosIcon">🆘</div>
      <div class="sosTxt">
        <div class="sosT">Emergency &amp; Help</div>
        <div class="sosD">${cur ? "Numbers for " + esc(cur) + " + your whole route" : "Emergency numbers for every country on your route"} · offline</div>
      </div>
      <div class="sosArrow">→</div>
    </button>`;
}

document.addEventListener("click", e => { if (e.target.closest("#openSurvive")) openSurvive(); });
onRender(renderMore);
