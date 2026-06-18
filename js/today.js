/* Today — the companion home (F5 redesign). A self-aware "what needs you"
   dashboard composed from the SAME containers across all four trip phases
   (planning / upcoming / active / past):
     hero        — where you are, in one glance
     attention   — flips calm ↔ assertive on what actually needs action
     today       — your real day-planner blocks (active) or "before you fly" (pre-trip)
     tonight     — where you're sleeping, as the photo moment
     copilot     — a SMALL co-pilot entry point + the AI headline/weather
     intel       — quiet AI touches (what's good now, heads-up, money nudge)
     horizon     — the next 7 days
   today.js owns the section headers (so they can rename/hide per phase); the
   day-planner blocks are read (never written) via plan.js's blocksForDate. */
import { activeTrip, isUserTrip, whereNow, tripPhase, daysToStart, pd, today, todayISO, days, fmt, fmtShort, rel, esc, booked, ticked, onRender } from "./core.js";
import { openWizard } from "./wizard.js";
import { openCopilot } from "./copilot.js";
import { blocksForDate } from "./plan.js";

const $ = id => document.getElementById(id);
const set = (id, html) => { const el = $(id); if (el) el.innerHTML = html; };

/* ---------- hero: where you are, phase-aware ---------- */
function hero(t) {
  const phase = tripPhase(t), here = whereNow(t);
  if (phase === "planning" && !t.start) {
    // No dates yet — a tappable prompt to set them (jumps to the wizard's Dates step).
    const nCities = (t.cities || []).length;
    const sub = nCities ? `${esc(t.title)} · ${nCities} ${nCities === 1 ? "city" : "cities"} planned` : esc(t.title);
    return `<button class="hero hero-cta" id="heroAddDates" type="button">
      <div class="big">Plan your dates</div>
      <div class="where">${sub} · tap to add when you fly →</div></button>`;
  }
  if (phase === "upcoming" || phase === "planning") {
    const d = daysToStart(t);
    const line = d <= 0 ? "Departure day" : `<b>${d}</b> day${d === 1 ? "" : "s"} to departure`;
    return `<div class="hero"><div class="big">${line}</div><div class="where">${esc(t.title)} · ${fmt(t.start)}</div></div>`;
  }
  if (phase === "past") return `<div class="hero"><div class="big">Trip complete ✓</div><div class="where">${esc(t.title)} — relive it in Journal</div></div>`;
  // active — local-date day number (todayISO, not toISOString, to avoid the UTC-skew core.js warns about)
  const dayN = days(pd(t.start), todayISO) + 1;
  const where = here ? `Day ${dayN} · ${esc(here.nm)}, ${esc(here.cc)}` : `Day ${dayN} · in transit`;
  const nextOut = here ? `Here until ${fmt(here.out)}` : "";
  return `<div class="hero"><div class="big">${where}</div><div class="where">${nextOut}</div></div>`;
}

/* ---------- attention band: everything that needs action, most-urgent-first ----------
   gather deadlines, opening train windows, flights still to book, + high-sev alerts */
function actNow(t) {
  const items = [];
  (t.deadlines || []).forEach(d => { if (!d.date) return; const n = days(today, d.date); if (n >= 0 && n <= 14) items.push({ when: rel(n), n, t: d.label, d: d.action, sev: d.sev }); });
  (t.trains || []).forEach(tr => {
    if (booked(t, tr.id) || tr.status === "booked" || tr.status === "autobuy") return;
    if (!tr.opens) return; const n = days(today, tr.opens);
    if (n >= -1 && n <= 5) items.push({ when: n <= 0 ? "open now" : rel(n), n, t: `Book train ${tr.id}: ${tr.from} → ${tr.to}`, d: `${tr.fare} · ${tr.dur} · tickets release 15 days out`, sev: n <= 0 ? "high" : "med" });
  });
  (t.flights || []).forEach(f => { if (f.booked === false && !f.self && f.date) { const n = days(today, f.date); if (n >= -1 && n <= 40) items.push({ when: rel(n), n, t: `Book flight: ${f.from} → ${f.to}`, d: `${f.date} · ${f.who || ""}`, sev: "high" }); } });
  // high-severity intel alerts ride up here so a genuine warning isn't buried; med-sev stays quiet in #td-intel.
  ((t.intel && t.intel.alerts) || []).forEach(a => { if (a.sev === "high") items.push({ when: "now", n: -1, t: a.text, d: "", sev: "high" }); });
  return items.sort((a, b) => a.n - b.n);
}

function attentionBand(t) {
  const items = actNow(t);
  if (!items.length) {
    // The calm card is the DEFAULT healthy state — designed, not a bare empty box.
    return `<div class="attn calm" role="status">
      <div class="attn-calm-t">You're all set</div>
      <div class="attn-calm-d">Nothing needs you today — I'll flag things as their windows open.</div></div>`;
  }
  const rows = items.map(i => `<div class="urgent ${i.sev === "high" ? "now" : "soon"}"><div class="top"><div class="t">${esc(i.t)}</div><div class="when">${esc(i.when)}</div></div>${i.d ? `<div class="d">${esc(i.d)}</div>` : ""}</div>`).join("");
  const n = items.length;
  return `<div class="attn" role="region" aria-label="Needs your attention">
    <div class="attn-hdr"><span class="attn-n">${n}</span> thing${n === 1 ? "" : "s"} need${n === 1 ? "s" : ""} you</div>
    <div class="group">${rows}</div></div>`;
}

/* ---------- today's plan (active) / before-you-fly (pre-trip) ---------- */
const SRC_COLOR = { hotel: "blue", flight: "orange", train: "orange", event: "green" };
const nowHM = () => { const n = new Date(); return `${String(n.getHours()).padStart(2, "0")}:${String(n.getMinutes()).padStart(2, "0")}`; };
/* index of the next timed block strictly after now — the rule sits before it; -1 if nothing's left today */
function nowRuleIndex(blocks, hm) {
  for (let i = 0; i < blocks.length; i++) if (blocks[i].time && blocks[i].time > hm) return i;
  return -1;
}

function activeTimeline(t, allBlocks) {
  const n = allBlocks.length, done = allBlocks.filter(b => b.done).length;
  const CAP = 6, blocks = allBlocks.slice(0, CAP), overflow = n - blocks.length;
  const hm = nowHM(), splitIdx = nowRuleIndex(blocks, hm);
  let rows = "";
  blocks.forEach((b, i) => {
    if (i === splitIdx) rows += `<div class="tl-now" role="separator" aria-label="now"><span></span>now · ${esc(hm)}</div>`;
    const past = !!(b.time && b.time <= hm);
    const dot = `tl-dot ${SRC_COLOR[b.src] || ""}${past && !b.done ? " dim" : ""}`.replace(/\s+/g, " ").trim();
    rows += `<div class="tl-item" role="listitem"><div class="tl-rail"><div class="${dot}">${esc(b.icon || "•")}</div><div class="tl-line"></div></div>`
      + `<div class="tl-card${b.done ? " tl-done" : ""}"><div class="tl-route">${b.time ? esc(b.time) + " · " : ""}${esc(b.title || "Untitled")}</div>${b.note ? `<div class="tl-meta">${esc(b.note)}</div>` : ""}</div></div>`;
  });
  if (overflow > 0) rows += `<div class="tl-item" role="listitem"><div class="tl-rail"><div class="tl-dot">⋯</div></div><div class="tl-card"><div class="tl-route" style="color:var(--muted)">and ${overflow} more · open the planner</div></div></div>`;
  return `<div class="grouphdr">Today<span class="progress">${done}/${n} done</span></div>
    <div class="timeline" role="list">${rows}</div>
    <button class="act ghost" id="todayToPlan" type="button">Open day planner →</button>`;
}

function beforeYouFly(t) {
  let items = [];
  const prep = t.prep && t.prep["Before you fly"];
  if (Array.isArray(prep)) items = prep.filter(s => !ticked(t, `Before you fly|${s}`)).slice(0, 3);   // prep ticks key by "cat|item"
  if (!items.length && t.intel && Array.isArray(t.intel.checks)) items = t.intel.checks.slice(0, 3);
  if (!items.length) return "";
  const rows = items.map(s => `<div class="row"><div class="main"><div class="t" style="font-weight:600;line-height:1.4">${esc(s)}</div></div></div>`).join("");
  return `<div class="grouphdr">Before you fly</div><div class="group">${rows}
    <div class="row tap" id="todayToPrep"><div class="main"><div class="t" style="color:var(--accent)">Open packing &amp; prep →</div></div></div></div>`;
}

function todayBlock(t, phase) {
  if (phase === "active") {
    const blocks = blocksForDate(t, todayISO) || [];
    if (!blocks.length) return `<div class="grouphdr">Today</div><div class="group tap" id="todayToPlan"><div class="empty">Nothing planned for today — open Plan to build your day.</div></div>`;
    return activeTimeline(t, blocks);
  }
  return beforeYouFly(t);   // upcoming / planning
}

/* ---------- tonight: where you're sleeping, as the photo moment ---------- */
function tonightCard(t, phase) {
  const cities = t.cities || [];
  if (!cities.length) return "";
  let c, eyebrow, tail;
  if (phase === "active") {
    c = whereNow(t);
    if (!c) {                                              // checkout/transit day → a city arriving today, else hide
      const next = cities.find(x => x.in && x.in >= todayISO);
      if (next && next.in === todayISO) c = next; else return "";
    }
    eyebrow = "Tonight"; tail = c.out ? `until ${fmtShort(c.out)}` : "";
  } else if (phase === "upcoming") {
    c = cities.find(x => x.in) || cities[0]; eyebrow = "First night"; tail = c.in ? `from ${fmtShort(c.in)}` : "";
  } else {                                                 // planning
    c = cities.find(x => x.in) || cities[0]; eyebrow = "First stop"; tail = "";
  }
  if (!c) return "";
  const idx = cities.indexOf(c);
  let badge = "";
  if (c.pay === "due") badge = `<span class="badge b-orange">${esc(c.payAmt || "Pay at hotel")}</span>`;
  else if (c.hotel) badge = `<span class="badge b-grey">Prepaid</span>`;
  const meta = `${esc(c.nm)}, ${esc(c.cc)}${tail ? " · " + esc(tail) : ""}`;
  return `<button class="city td-tonight" type="button" data-city="${idx}">${c.img ? `<img src="${esc(c.img)}" alt="" loading="lazy">` : ""}<div class="grad"></div>
    <div class="body"><div class="tn-eyebrow">${eyebrow}</div><div class="nm">${esc(c.hotel || c.nm)}</div><div class="meta">${meta}</div></div>
    <span class="tr">${badge}</span></button>`;
}

/* ---------- co-pilot (small) ---------- */
function briefingPrompt(t) {
  const cities = (t.cities || []).map(c => c.nm).filter(Boolean);
  const dest = cities.length ? cities.join(", ") : "my destinations";
  const dateInfo = t.start ? `from ${t.start}${t.end ? " to " + t.end : ""}` : "with dates still open";
  const budgetInfo = (t.budget && t.budget.total) ? `, budget ${t.budget.total} ${t.budget.currency || ""}` : "";
  return `Give me a trip briefing for "${t.title}" — visiting ${dest} ${dateInfo}${budgetInfo}. What should I know about each place, what to book ahead of time, local tips, and anything to watch out for?`;
}

function copilotCard(t) {
  const b = t.briefing || {};
  const hasIntel = !!(t.intel && (t.intel.headline || t.intel.weather || t.intel.alerts));
  const intelLine = t.intel && t.intel.headline ? t.intel.headline.text : (b.text || "I know your itinerary, budget and cities — ask me anything, or tap below to get a full trip briefing.");
  const wx = t.intel && t.intel.weather ? `<div class="cop-foot"><span class="pulse"></span>${esc(t.intel.weather.line)}</div>`
    : (b.date ? `<div class="cop-foot"><span class="pulse"></span>Updated ${fmt(b.date)} · ask me anything</div>` : "");
  const hl = t.intel && t.intel.headline, act = hl && hl.action
    ? `<a class="cop-act" href="${esc(hl.action.url)}" target="_blank" rel="noopener">${esc(hl.action.label)} →</a>` : "";
  const briefingBtn = !hasIntel
    ? `<button class="cop-briefing" id="getBriefing">Get trip briefing →</button>
       <div class="cop-briefing-note">Opens a chat with your question ready to send. Answered right here — instant if you've added your own key in Settings, otherwise free and queued for your co-pilot's next run (~6am).</div>`
    : "";
  return `<div class="copilot compact">
    <div class="cop-head">
      <div class="cop-av">🧭</div>
      <div class="cop-id"><div class="cop-name">Your co-pilot</div><div class="cop-sub">${esc(t.subtitle || "travel companion")}</div></div>
    </div>
    <div class="cop-msg">${esc(intelLine)}</div>
    ${act}
    ${briefingBtn}
    ${wx}
    <div class="cop-cta"><button id="askCopilot">Ask your co-pilot →</button></div>
  </div>`;
}

/* ---------- quiet intel: tasteful AI touches that don't compete ---------- */
function intelBlock(t, phase) {
  const i = t.intel; if (!i) return "";
  let h = "";
  const alerts = (i.alerts || []).filter(a => a.sev !== "high");   // high-sev rode up to the attention band
  if (alerts.length) {
    h += `<div class="grouphdr">Heads up</div><div class="group">` + alerts.map(a =>
      `<div class="urgent soon"><div class="top"><div class="t">${esc(a.text)}</div></div></div>`).join("") + `</div>`;
  }
  if (i.suggestions && i.suggestions.length) {
    h += `<div class="grouphdr">What's good right now</div><div class="group">` + i.suggestions.map(s =>
      `<div class="row"><div class="main"><div class="t">${esc(s.title)}</div><div class="d">${esc(s.why || "")}${s.when ? " · " + esc(s.when) : ""}</div></div></div>`).join("") + `</div>`;
  }
  // "Worth checking" duplicates the pre-trip "Before you fly" list, so it only shows once the trip is under way.
  if (phase === "active" && i.checks && i.checks.length) {
    h += `<div class="grouphdr">Worth checking</div><div class="group">` + i.checks.map(c =>
      `<div class="row"><div class="main"><div class="t" style="font-weight:500;line-height:1.4">${esc(c)}</div></div></div>`).join("") + `</div>`;
  }
  if (i.money && i.money.nudge) h += `<div class="mnudge"><span class="mn-av">🧭</span><div>${esc(i.money.nudge)}</div></div>`;
  return h;
}

/* ---------- next 7 days: events + train departures + arrivals ---------- */
function horizon(t) {
  const items = [];
  (t.events || []).forEach(e => { if (!e.date) return; const n = days(today, e.date); if (n >= 0 && n <= 7) items.push({ n, when: rel(n), t: e.title, d: `${e.time ? e.time + " · " : ""}${e.city}${e.venue ? " · " + e.venue : ""}` }); });
  (t.trains || []).forEach(tr => { if (!tr.departs) return; const n = days(today, tr.departs); if (n >= 0 && n <= 7) items.push({ n, when: rel(n), t: `Train: ${tr.from} → ${tr.to}`, d: `${tr.dur} · ${tr.st}` }); });
  (t.cities || []).forEach(c => { if (!c.in) return; const n = days(today, c.in); if (n >= 0 && n <= 7) items.push({ n, when: rel(n), t: `Arrive ${c.nm}`, d: `${c.hotel}` }); });
  return items.sort((a, b) => a.n - b.n);
}

function horizonBlock(t, phase) {
  const hz = horizon(t);
  if (!hz.length && phase === "planning") return "";   // an undated trip has no "next 7 days" to speak of
  const rows = hz.length
    ? hz.map(i => `<div class="row"><div class="main"><div class="t">${esc(i.t)}</div><div class="d">${esc(i.d)}</div></div><div class="r">${esc(i.when)}</div></div>`).join("")
    : `<div class="empty">Clear skies for the next week.</div>`;
  return `<div class="grouphdr">Next 7 days</div><div class="group">${rows}</div>`;
}

/* ---------- render: compose the same containers per phase ---------- */
export function renderToday() {
  const t = activeTrip();
  const phase = tripPhase(t);
  set("td-hero", hero(t));

  if (phase === "past") {
    // Trip's done — the hero says so; the co-pilot stays for a recap. Everything else clears.
    ["td-attention", "td-today", "td-tonight", "td-intel", "td-horizon"].forEach(id => set(id, ""));
    set("td-copilot", copilotCard(t));
    return;
  }

  set("td-attention", attentionBand(t));
  set("td-today", todayBlock(t, phase));
  set("td-tonight", tonightCard(t, phase));
  set("td-copilot", copilotCard(t));
  set("td-intel", intelBlock(t, phase));
  set("td-horizon", horizonBlock(t, phase));
}

/* ---------- delegated handlers (hooks preserved + the new dashboard links) ---------- */
document.addEventListener("click", e => {
  if (e.target.closest("#askCopilot")) { openCopilot(); return; }
  if (e.target.closest("#getBriefing")) { openCopilot(briefingPrompt(activeTrip())); return; }
  if (e.target.closest("#heroAddDates")) { const t = activeTrip(); if (isUserTrip(t.id)) openWizard(null, t, 1); return; }   // jump to the Dates step
  if (e.target.closest("#todayToPlan")) { document.querySelector('#tabs [data-tab="plan"]')?.click(); return; }
  if (e.target.closest("#todayToPrep")) { if (window.openPrep) window.openPrep(); else document.querySelector('#tabs [data-tab="prepare"]')?.click(); return; }
  const tn = e.target.closest(".td-tonight");
  if (tn && tn.dataset.city != null) { const i = +tn.dataset.city; if (window.BUDDY_OPEN_CITY) window.BUDDY_OPEN_CITY(i); else document.querySelector('#tabs [data-tab="trip"]')?.click(); return; }
});
onRender(renderToday);
