/* Money — the hub's budget & forecast engine, ported and trip-scoped.
   F4 "allowance model": the ONE number is "safe to spend ≈ <base>X/day", recomputed
   live and phase-aware. Logging is one-tap and optional (category optional). The full
   engine — per-stage forecast, category donut, split-with-companion, FX converter —
   is preserved verbatim as labelled sections; the pot derivation lives behind a single
   "See the maths" collapse. Both budget shapes (rich seed {pot,cats,stages,committed}
   and simple {total,currency}) flow through one shared hero card. */
import { DATA, activeTrip, ts, save, upsertUserTrip, today, days, pd, tripPhase, daysToStart, todayISO, isEditableTrip, fmt, toNZD, convFx, money, money2, esc, onRender } from "./core.js";
import { openWizard } from "./wizard.js";

const $ = id => document.getElementById(id);
const showHdr = (id, on) => { const e = $(id); if (e) e.style.display = on ? "" : "none"; };
/* Currency symbols are a superset (unknown codes fall back to the code itself). The
   LIST a traveller sees is derived from their trip's own fx.rates — not a hardcoded
   Asia set — so the converter and expense entry adapt to wherever the trip goes. */
const sym = { NZD: "NZ$", CNY: "¥CNY", HKD: "HK$", JPY: "¥JPY", USD: "US$", SGD: "S$", THB: "฿THB", MYR: "RM", VND: "₫VND", IDR: "Rp", EUR: "€", GBP: "£", AUD: "A$", KRW: "₩", TWD: "NT$", PHP: "₱", INR: "₹" };
const symOf = c => sym[c] || c;
const curList = t => Object.keys((t.fx && t.fx.rates) || { NZD: 1 });
const baseCur = t => (t.fx && t.fx.base) || "NZD";
const primaryCur = t => curList(t).find(c => c !== baseCur(t)) || baseCur(t);
const CATCOL = { Accommodation: "#0a84ff", "Food & Drinks": "#ff9500", Transport: "#34c759", Activities: "#ff375f", Shopping: "#bf5af2", Misc: "#8e8e93", "Emergency Buffer": "#ff453a" };
const inp = "font:inherit;padding:9px 11px;border:1px solid var(--line);border-radius:10px;background:var(--surface2);color:var(--ink)";
let fx = { amt: 100, from: null, to: null }, adding = false;   // from/to resolve to the trip's primary + base currency on first render
let showMath = (typeof window !== "undefined" && window.innerWidth >= 920);   // pot-derivation collapse: open by default on desktop

const PLAN = () => activeTrip().budget;
const B = () => ts(activeTrip().id).bud;
const G = k => { const b = B(); return b[k] !== undefined ? b[k] : PLAN()[k]; };
const DEFAULT_CATS = ["Accommodation", "Food & Drinks", "Transport", "Activities", "Shopping", "Misc"];
const CATS = () => (PLAN() && PLAN().cats) ? PLAN().cats.map(c => c.k) : DEFAULT_CATS;
// wizard trips carry only {total, currency} — no stages/cats/committed
const isSimpleBudget = () => { const p = PLAN(); return p && (p.total !== undefined) && !p.cats; };
const simplePotBase = () => PLAN() ? (PLAN().total || 0) : 0;
/* split-with-companions: a "shared" expense splits equally across the trip's travellers,
   so the budget counts only MY share; settle-up tracks who actually fronted the cash. */
const ME = (DATA.profile && DATA.profile.name) || "Me";
const travellers = () => activeTrip().travellers || [];
const isPair = () => travellers().length === 2;
const otherTraveller = () => travellers().find(n => n !== ME) || "";
const myShareNZD = (t, e) => toNZD(t, e.amt, e.cur) / (e.shared ? (travellers().length || 1) : 1);
const allSpend = () => { const t = activeTrip(); return [...(t.spend || []), ...ts(t.id).localSpend]; };
const spentNZD = () => { const t = activeTrip(); return allSpend().reduce((s, e) => s + myShareNZD(t, e), 0); };
/* what I've spent TODAY (local date) — drives the active-phase "left today" sub-line */
const spentTodayNZD = () => { const t = activeTrip(); return allSpend().filter(e => e.date === todayISO).reduce((s, e) => s + myShareNZD(t, e), 0); };
const stageVal = s => { const o = B().stages[s.region] || {}; return { days: o.days ?? s.days, daily: o.daily ?? s.daily }; };
const forecastDaily = () => PLAN().stages.reduce((s, x) => { const v = stageVal(x); return s + v.days * v.daily; }, 0);
const committedTotal = () => PLAN().committed.reduce((s, x) => s + x.amt, 0);

const donut = segs => { const tot = segs.reduce((s, x) => s + x.val, 0) || 1, R = 50, C = 2 * Math.PI * R; let acc = 0;
  const arcs = segs.filter(s => s.val > 0).map(s => { const len = C * (s.val / tot), off = -acc * C; acc += s.val / tot;
    return `<circle cx="60" cy="60" r="${R}" fill="none" stroke="${s.color}" stroke-width="14" stroke-dasharray="${len.toFixed(1)} ${(C - len).toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 60 60)"/>`; }).join("");
  return `<svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="${R}" fill="none" stroke="var(--surface2)" stroke-width="14"/>${arcs}</svg>`; };

/* ---------- the shared allowance hero card ---------- */
/* o: {strip, eyebrow, num, unit, signalCls|signalId, signalText, ctx, todayLine, mathRows} */
function heroCard(o) {
  const sig = o.signalId
    ? `<button class="bsignal bsignal--cta" id="${o.signalId}" type="button">${o.signalText}</button>`
    : `<div class="bsignal bsignal--${o.signalCls}"><span class="dot"></span>${o.signalText}</div>`;
  const math = o.mathRows
    ? `<button class="bexpand" id="mMathToggle" type="button" aria-expanded="${showMath}">See the maths<span class="chev">⌄</span></button>
       <div class="bmath"${showMath ? "" : ' style="display:none"'}>${o.mathRows}</div>`
    : "";
  $("budgetHero").innerHTML = `<div class="bhero-card" role="group" aria-label="${esc(o.eyebrow)}">
    <div class="bhero-strip" style="background:${o.strip}" aria-hidden="true"></div>
    <div class="bhero-eyebrow">${esc(o.eyebrow)}</div>
    <div class="bhero-num">${o.num}${o.unit ? `<span class="bhero-unit">${o.unit}</span>` : ""}</div>
    ${sig}
    ${o.ctx ? `<div class="bhero-ctx">${o.ctx}</div>` : ""}
    ${o.todayLine ? `<div class="bhero-today">${o.todayLine}</div>` : ""}
    ${math}
  </div>`;
}

/* ---------- RICH hero (seed trips: pot/cats/stages/committed) ---------- */
function renderHero() {
  const t = activeTrip(), s = symOf(baseCur(t));
  const pot = G("pot"), emrg = G("emergency"), spent = spentNZD(), comm = committedTotal();
  const remaining = pot - spent - comm - emrg;
  const fcast = remaining - forecastDaily();
  const cls = fcast >= 0 ? "ok" : (fcast > -500 ? "warn" : "over");
  const col = cls === "ok" ? "var(--green)" : cls === "warn" ? "var(--orange)" : "var(--red)";
  const phase = tripPhase(t);
  // divide by the REAL trip end (authoritative everywhere else), not the budget's
  // rough endEst estimate — falling back to endEst only for open-ended trips.
  const endDate = t.end || G("endEst");
  const dleft = endDate ? days(today, endDate) : null;

  const mathBase = `
    <div class="totrow"><span>Pot</span><span class="v">${s} ${money(pot)}</span></div>
    <div class="totrow"><span>− Spent so far</span><span class="v">${s} ${money(spent)}</span></div>
    <div class="totrow"><span>− Committed · unpaid</span><span class="v">${s} ${money(comm)}</span></div>
    <div class="totrow"><span>− Emergency reserve</span><span class="v">${s} ${money(emrg)}</span></div>
    <div class="totrow grand"><span>= Remaining to live on</span><span class="v">${s} ${money(remaining)}</span></div>`;

  if (phase === "past") {
    const under = pot - spent;
    heroCard({ strip: under >= 0 ? "var(--green)" : "var(--red)", eyebrow: "Trip wrapped",
      num: `${s} ${money(spent)}`, unit: "",
      signalCls: under >= 0 ? "ok" : "over",
      signalText: under >= 0 ? `Came in under by ${s} ${money(under)}` : `Over by ${s} ${money(-under)}`,
      ctx: `of ${s} ${money(pot)} budget`, mathRows: mathBase });
    return;
  }
  if (phase === "planning" || dleft == null || dleft <= 0) {   // no usable timeframe → show the total + a CTA
    heroCard({ strip: "var(--brass)", eyebrow: "Trip budget",
      num: `${s} ${money(Math.max(0, pot - emrg))}`, unit: "",
      signalId: "mAddDates", signalText: "Add dates to see your daily allowance →",
      ctx: `${s} ${money(pot)} pot · ${s} ${money(emrg)} reserve held back`, mathRows: mathBase });
    return;
  }
  const safe = remaining / dleft;
  const upcoming = phase === "upcoming";
  const dts = daysToStart(t);
  const todayLine = upcoming ? "" : `${s} ${money(spentTodayNZD())} of ${s} ${money(safe)} spent today · resets tomorrow`;
  const ctx = upcoming
    ? `starts in ${dts} day${dts === 1 ? "" : "s"} · ${s} ${money(remaining)} over ${dleft} days`
    : `${s} ${money(remaining)} left · ${dleft} days to ${fmt(endDate)}`;
  const signalText = upcoming
    ? `Planned · ${s} ${money(safe)}/day budgeted`
    : (cls === "ok" ? "On track to finish with a cushion"
      : cls === "warn" ? "A little hot — ease toward your daily number"
        : "Running over — trim a later stage or daily rate");
  heroCard({ strip: col, eyebrow: "Safe to spend", num: `${s} ${money(safe)}`, unit: "/day",
    signalCls: cls, signalText, ctx, todayLine,
    mathRows: mathBase + `<div class="totrow"><span>÷ ${dleft} days left</span><span class="v">${s} ${money(safe)}/day</span></div>` });
}

/* ---------- RICH gauge strip (#mInsights) + pace nudge (#mNudge) ---------- */
function renderInsights() {
  const t = activeTrip(), s = symOf(baseCur(t));
  const spent = spentNZD(), items = allSpend().length;
  const pot = G("pot"), emrg = G("emergency"), comm = committedTotal();
  const remaining = pot - spent - comm - emrg;
  const fcast = remaining - forecastDaily();
  const col = fcast >= 0 ? "var(--green)" : (fcast > -500 ? "var(--orange)" : "var(--red)");
  const endDate = t.end || G("endEst");
  const dleft = endDate ? Math.max(0, days(today, endDate)) : null;
  const safe = dleft ? remaining / dleft : null;
  const phase = tripPhase(t);

  const tiles = [
    { v: `${s} ${money(spent)}`, l: `spent · ${items} item${items === 1 ? "" : "s"}` },
    { v: `${s} ${money(Math.max(0, remaining))}`, l: "to live on" },
  ];
  if (phase === "active" && spent > 0 && safe) {
    const elapsed = Math.max(1, Math.round((today - pd(t.start)) / 864e5) + 1);
    const actual = spent / elapsed, diff = safe - actual;
    tiles.push({ v: `${s} ${money(actual)}`, l: `pace · ${s} ${money(Math.abs(diff))} ${diff >= 0 ? "under" : "over"}`,
      gauge: col, aria: `Pace ${s}${money(actual)} per day, ${s}${money(Math.abs(diff))} ${diff >= 0 ? "under" : "over"} your safe pace` });
  } else if ((phase === "active" || phase === "upcoming") && dleft != null) {
    tiles.push({ v: `${dleft}`, l: `day${dleft === 1 ? "" : "s"} left` });
  } else {   // planning (no dates) / past — days-left would be meaningless, show usage
    const pct = pot > 0 ? Math.round(Math.min(100, spent / pot * 100)) : 0;
    tiles.push({ v: `${pct}%`, l: "of budget used" });
  }
  $("mInsights").innerHTML = tiles.map(c => `<div class="istat${c.gauge ? " gauge" : ""}"${c.gauge ? ` style="--pace-col:${c.gauge}" role="img" aria-label="${esc(c.aria)}"` : ""}><div class="v"${c.gauge ? ` style="color:${c.gauge}"` : ""}>${c.v}</div><div class="l">${c.l}</div></div>`).join("");

  const nudge = t.intel && t.intel.money && t.intel.money.nudge;
  let h = nudge ? `<div class="mnudge"><span class="mn-av">🧭</span><div>${esc(nudge)}</div></div>` : "";
  if (phase === "active" && spent > 0 && safe) {
    const elapsed = Math.max(1, Math.round((today - pd(t.start)) / 864e5) + 1);
    const actual = spent / elapsed, ahead = safe - actual;
    const traj = ahead >= -0.05 * safe
      ? `On pace — about <b>${s} ${money(actual)}/day</b> against your <b>${s} ${money(safe)}/day</b>. Keep it here and the pot lands comfortably.`
      : `Running a little hot — <b>${s} ${money(actual)}/day</b> vs your <b>${s} ${money(safe)}/day</b>. Ease toward it (tomorrow's allowance refills) and you're still fine.`;
    h += `<div class="mnudge"><span class="mn-av">📈</span><div>${traj}</div></div>`;
  }
  const mn = $("mNudge"); if (mn) mn.innerHTML = h;
}

function renderForecast() {
  const t = activeTrip(), s = symOf(baseCur(t));
  const rows = PLAN().stages.map((x, i) => { const v = stageVal(x);
    return `<div class="row tap" data-stage="${i}"><div class="main"><div class="t">${esc(x.region)}</div><div class="d">${v.days} days × ${s} ${v.daily}/day</div></div><div class="r">${s} ${money(v.days * v.daily)}</div></div>`; }).join("");
  $("mForecast").innerHTML = rows + `<div class="totrow grand"><span>Forecast · rest of trip</span><span class="v">${s} ${money(forecastDaily())}</span></div><div class="note" style="padding:10px 16px">Tap a stage to adjust its days or daily rate — this forecast sets your safe-to-spend.</div>`;
}
function renderCats() {
  const t = activeTrip(), s = symOf(baseCur(t)), byCat = {}; CATS().forEach(k => byCat[k] = 0);
  allSpend().forEach(e => { const c = CATS().includes(e.cat) ? e.cat : "Misc"; byCat[c] += myShareNZD(t, e); });
  const total = CATS().reduce((sum, k) => sum + byCat[k], 0);
  const segs = CATS().map(k => ({ k, val: byCat[k] || 0, color: CATCOL[k] || "#8e8e93" })).filter(x => x.val > 0).sort((a, b) => b.val - a.val);
  const legend = segs.length ? segs.map(x => `<div class="dleg"><span class="ddot" style="background:${x.color}"></span>${esc(x.k.replace(" & Drinks", ""))}<span class="dval">${s} ${money(x.val)}</span></div>`).join("") : `<div class="note" style="padding:0">Nothing logged yet — add an expense and it'll slice up here.</div>`;
  $("mCatViz").innerHTML = `<div class="donutbox"><div class="donut">${donut(segs)}<div class="donut-c"><div class="donut-v">${s} ${money(total)}</div><div class="donut-l">spent</div></div></div><div class="dlegs">${legend}</div></div>`;
  $("mByCat").innerHTML = PLAN().cats.map(c => { const sp = byCat[c.k] || 0, pct = Math.min(100, Math.round(sp / c.t * 100)), over = sp > c.t;
    return `<div class="row"><div class="main"><div class="t">${esc(c.k)}</div><div style="height:6px;border-radius:6px;background:var(--surface2);margin-top:6px;overflow:hidden"><div style="height:100%;width:${pct}%;background:${over ? "var(--red)" : (CATCOL[c.k] || "var(--accent)")}"></div></div></div><div class="r">${s} ${money(sp)} <span style="color:var(--faint)">/ ${money(c.t)}</span></div></div>`; }).join("");
}
function focusAmt() { const a = $("eAmt"); if (a) { try { a.focus({ preventScroll: true }); } catch (_) { a.focus(); } } }
function renderExp() {
  const t = activeTrip(), s = symOf(baseCur(t)), recent = allSpend().slice(-8).reverse();
  let h = adding
    ? `<div class="row" style="gap:8px;flex-wrap:wrap;align-items:center">
        <input id="eAmt" type="number" inputmode="decimal" placeholder="amount" autofocus style="${inp};width:88px">
        <select id="eCur" style="${inp}">${curList(t).map(x => `<option${x === primaryCur(t) ? " selected" : ""}>${x}</option>`).join("")}</select>
        <select id="eCat" style="${inp}"><option value="" selected>— no category</option>${CATS().map(x => `<option>${x}</option>`).join("")}</select>
        <input id="eWhat" placeholder="what for" style="${inp};flex:1;min-width:90px">
        ${isPair() ? `<label class="eShare" for="eShared"><input type="checkbox" id="eShared"> split w/ ${esc(otherTraveller())}</label>
        <select id="ePayer" style="${inp}"><option value="${esc(ME)}">${esc(ME)} paid</option><option value="${esc(otherTraveller())}">${esc(otherTraveller())} paid</option></select>` : ""}
        <button id="eSave" style="${inp};background:var(--accent);color:#fff;border:none;font-weight:700;cursor:pointer">Save</button>
        <button id="eCancel" style="${inp};cursor:pointer">✕</button></div>`
    : `<div class="row tap" id="addExp"><div class="main"><div class="t" style="color:var(--accent)">＋ Add an expense</div><div class="d">amount is all you need · category optional · or the co-pilot logs it from receipts</div></div></div>`;
  if (!recent.length) h += `<div class="empty">No spending logged yet — the pot is whole.</div>`;
  recent.forEach(e => {
    const shared = !!e.shared, payer = e.payer || ME;
    const bits = [];
    if (e.cat) bits.push(esc(e.cat));
    if (e.city) bits.push(esc(e.city));
    if (shared) bits.push(`split · ${payer === ME ? "you" : esc(payer)} paid`);
    bits.push(`${esc(e.cur)} ${esc(e.amt)}`);
    h += `<div class="row"><div class="main"><div class="t">${esc(e.what || e.cat || "Spend")}${shared ? ` <span class="eBadge">½</span>` : ""}</div><div class="d">${bits.join(" · ")}</div></div>
      <div class="r">${s} ${money2(myShareNZD(t, e))}${shared ? `<div style="font-size:11px;color:var(--faint)">your half</div>` : ""}</div></div>`;
  });
  $("mExpenses").innerHTML = h;
}

function renderSplit() {
  const host = $("mSplit"); if (!host) return;
  const t = activeTrip(), s = symOf(baseCur(t));
  if (!isPair()) { host.innerHTML = ""; return; }
  const other = otherTraveller();
  const shared = allSpend().filter(e => e.shared && !e.settled);
  if (!shared.length) {
    host.innerHTML = `<div class="grouphdr">Split with ${esc(other)}</div><div class="group"><div class="row"><div class="main"><div class="t">All square</div><div class="d">No shared costs yet — tick “split” when you add one and the running tally lives here.</div></div></div></div>`;
    return;
  }
  let net = 0;   // positive ⇒ the other person owes me
  shared.forEach(e => { const per = toNZD(t, e.amt, e.cur) / travellers().length; if ((e.payer || ME) === ME) net += per; else net -= per; });
  const abs = money2(Math.abs(net));
  const line = net > 0.005 ? `${esc(other)} owes you <b>${s} ${abs}</b>` : net < -0.005 ? `You owe ${esc(other)} <b>${s} ${abs}</b>` : `You're square`;
  host.innerHTML = `<div class="grouphdr">Split with ${esc(other)}<button class="splitSettle" id="splitSettle">Mark settled</button></div>
    <div class="group">
      <div class="row"><div class="main"><div class="t" style="font-size:16px">${line}</div><div class="d">${shared.length} shared item${shared.length === 1 ? "" : "s"} · split 50/50</div></div></div>
      ${shared.slice(-5).reverse().map(e => `<div class="row"><div class="main"><div class="t">${esc(e.what || e.cat || "Shared")}</div><div class="d">${(e.payer || ME) === ME ? "You" : esc(e.payer)} paid · ${esc(e.cur)} ${esc(e.amt)}</div></div><div class="r">${s} ${money2(toNZD(t, e.amt, e.cur) / travellers().length)}<div style="font-size:11px;color:var(--faint)">your half</div></div></div>`).join("")}
    </div>`;
}
function renderFx() {
  const t = activeTrip(), r = (t.fx && t.fx.rates) || { NZD: 1 };
  const avail = curList(t).filter(c => r[c] !== undefined);
  if (!avail.includes(fx.from)) fx.from = primaryCur(t);   // default the converter to this trip's currencies
  if (!avail.includes(fx.to)) fx.to = baseCur(t);
  const opts = c => avail.map(x => `<option value="${x}"${x === c ? " selected" : ""}>${symOf(x)}</option>`).join("");
  $("mFx").innerHTML = `<div class="row" style="gap:9px;flex-wrap:wrap;align-items:center">
      <input id="fxAmt" type="number" inputmode="decimal" value="${fx.amt}" style="${inp};width:96px">
      <select id="fxFrom" style="${inp}">${opts(fx.from)}</select><span style="color:var(--faint)">→</span>
      <select id="fxTo" style="${inp}">${opts(fx.to)}</select>
      <div class="t" id="fxRes" style="margin-left:auto;font-size:19px;font-weight:800"></div></div>
      <div class="note" style="padding:8px 16px 14px">Rates ${(t.fx && t.fx.date) ? fmt(t.fx.date) : "—"} · refreshed each morning by the co-pilot.</div>`;
  updFx();
}
const updFx = () => { const t = activeTrip(), e = $("fxRes"); if (e) e.textContent = symOf(fx.to) + " " + money2(convFx(t, fx.amt, fx.from, fx.to)); };

/* ---------- simplified rendering for wizard trips (budget = {total, currency}) ---------- */
function renderSimpleHero() {
  const t = activeTrip(), s = symOf(baseCur(t));
  const pot = simplePotBase(), spent = spentNZD(), remaining = pot - spent;
  const phase = tripPhase(t);
  const dleft = t.end ? days(today, t.end) : null;
  const mathBase = `
    <div class="totrow"><span>Pot</span><span class="v">${s} ${money(pot)}</span></div>
    <div class="totrow"><span>− Spent so far</span><span class="v">${s} ${money(spent)}</span></div>
    <div class="totrow grand"><span>= Remaining</span><span class="v">${s} ${money(remaining)}</span></div>`;

  if (phase === "past") {
    const under = remaining;
    heroCard({ strip: under >= 0 ? "var(--green)" : "var(--red)", eyebrow: "Trip wrapped",
      num: `${s} ${money(spent)}`, unit: "",
      signalCls: under >= 0 ? "ok" : "over",
      signalText: under >= 0 ? `Came in under by ${s} ${money(under)}` : `Over by ${s} ${money(-under)}`,
      ctx: `of ${s} ${money(pot)} budget`, mathRows: mathBase });
    return;
  }
  if (!t.end || dleft == null || dleft <= 0) {
    heroCard({ strip: "var(--brass)", eyebrow: "Trip budget",
      num: `${s} ${money(pot)}`, unit: "",
      signalId: "mAddDates", signalText: "Add an end date to see your daily allowance →",
      ctx: `${s} ${money(Math.max(0, remaining))} still to spend`, mathRows: mathBase });
    return;
  }
  const safe = remaining / dleft, ok = remaining >= 0;
  const col = ok ? "var(--green)" : "var(--red)";
  const upcoming = phase === "upcoming", dts = daysToStart(t);
  const todayLine = upcoming ? "" : `${s} ${money(spentTodayNZD())} of ${s} ${money(safe)} spent today · resets tomorrow`;
  const ctx = upcoming
    ? `starts in ${dts} day${dts === 1 ? "" : "s"} · ${s} ${money(Math.max(0, remaining))} over ${dleft} days`
    : `${s} ${money(Math.max(0, remaining))} left · ${dleft} days to ${fmt(t.end)}`;
  const signalText = upcoming ? `Planned · ${s} ${money(safe)}/day budgeted`
    : (ok ? "On track — you've got headroom" : "Over budget — ease your daily spend");
  heroCard({ strip: col, eyebrow: "Safe to spend", num: `${s} ${money(safe)}`, unit: "/day",
    signalCls: ok ? "ok" : "over", signalText, ctx, todayLine,
    mathRows: mathBase + `<div class="totrow"><span>÷ ${dleft} days left</span><span class="v">${s} ${money(safe)}/day</span></div>` });
}

function renderSimpleInsights() {
  const t = activeTrip(), s = symOf(baseCur(t));
  const pot = simplePotBase(), spent = spentNZD(), items = allSpend().length, remaining = pot - spent;
  const dleft = t.end ? Math.max(0, days(today, t.end)) : null;
  const tiles = [
    { v: `${s} ${money(spent)}`, l: `spent · ${items} item${items === 1 ? "" : "s"}` },
    { v: `${s} ${money(Math.max(0, remaining))}`, l: "remaining" },
  ];
  if (dleft != null) tiles.push({ v: `${dleft}`, l: `day${dleft === 1 ? "" : "s"} left` });
  else { const pct = pot > 0 ? Math.round(Math.min(100, spent / pot * 100)) : 0; tiles.push({ v: `${pct}%`, l: "of budget used" }); }
  $("mInsights").innerHTML = tiles.map(c => `<div class="istat"><div class="v">${c.v}</div><div class="l">${c.l}</div></div>`).join("");
  const mn = $("mNudge"); if (mn) mn.innerHTML = "";
}

function renderSimpleMoney() {
  renderSimpleHero();
  renderSimpleInsights();
  ["mSplit", "mForecast", "mCatViz", "mByCat"].forEach(id => { const e = $(id); if (e) e.innerHTML = ""; });
  showHdr("mForecastHdr", false); showHdr("mCatHdr", false);
  renderExp();
  const t = activeTrip();
  if (t.fx && Object.keys(t.fx.rates || {}).length > 1) { renderFx(); showHdr("mFxHdr", true); }
  else { const e = $("mFx"); if (e) e.innerHTML = ""; showHdr("mFxHdr", false); }
}

export function renderMoney() {
  if (!PLAN()) {
    $("budgetHero").innerHTML = `<div class="empty">No budget set for ${esc(activeTrip().title)} yet — ask your co-pilot to draft one.</div>`;
    ["mInsights", "mNudge", "mSplit", "mForecast", "mCatViz", "mByCat", "mExpenses", "mFx"].forEach(id => { const e = $(id); if (e) e.innerHTML = ""; });
    ["mForecastHdr", "mCatHdr", "mFxHdr"].forEach(id => showHdr(id, false));
    return;
  }
  if (isSimpleBudget()) { renderSimpleMoney(); return; }
  renderHero(); renderInsights(); renderForecast(); renderCats(); renderExp(); renderSplit(); renderFx();
  showHdr("mForecastHdr", true); showHdr("mCatHdr", true); showHdr("mFxHdr", curList(activeTrip()).length > 1);
}

document.body.addEventListener("input", e => { if (e.target.id === "fxAmt") { fx.amt = parseFloat(e.target.value) || 0; updFx(); } });
document.body.addEventListener("change", e => { if (e.target.id === "fxFrom") { fx.from = e.target.value; updFx(); } else if (e.target.id === "fxTo") { fx.to = e.target.value; updFx(); } });
document.body.addEventListener("click", e => {
  if (e.target.closest("#mMathToggle")) { showMath = !showMath; renderMoney(); return; }
  if (e.target.closest("#mAddDates")) { const t = activeTrip(); if (isEditableTrip(t.id)) openWizard(null, t, 1); else { const a = $("adjBudBtn"); if (a) a.click(); } return; }
  if (e.target.closest("#addExpBtn")) { adding = true; renderExp(); const ex = $("mExpenses"); if (ex) ex.scrollIntoView({ behavior: "smooth", block: "center" }); focusAmt(); return; }
  if (e.target.closest("#adjBudBtn")) {
    if (isSimpleBudget()) { const t = activeTrip(); const v = parseFloat(prompt(`Trip pot in ${baseCur(t)}?`, simplePotBase()) || ""); if (v > 0) { t.budget.total = v; upsertUserTrip(t); save(); } }
    else { const v = parseFloat(prompt(`Trip pot in ${baseCur(activeTrip())}?`, G("pot")) || ""); if (v > 0) { B().pot = v; save(); } }
    return; }
  if (e.target.closest("#splitSettle")) { const other = otherTraveller(); if (confirm(`Mark all shared costs as settled with ${other}?`)) { ts(activeTrip().id).localSpend.forEach(x => { if (x.shared) x.settled = true; }); save(); } return; }
  if (e.target.closest("#addExp")) { adding = true; renderExp(); focusAmt(); }
  else if (e.target.closest("#eCancel")) { adding = false; renderExp(); }
  else if (e.target.closest("#eSave")) { const a = parseFloat($("eAmt").value);
    if (a > 0) { const sh = !!($("eShared") && $("eShared").checked); ts(activeTrip().id).localSpend.push({ id: (crypto.randomUUID && crypto.randomUUID()) || (Date.now() + "-" + Math.round(Math.random() * 1e6)), date: todayISO, cur: $("eCur").value, amt: a, cat: $("eCat").value, what: ($("eWhat").value || "Spend"), shared: sh, payer: sh && $("ePayer") ? $("ePayer").value : ME }); }
    adding = false; save(); }
  else { const st = e.target.closest("[data-stage]"); if (st && PLAN()) { const x = PLAN().stages[+st.dataset.stage], v = stageVal(x);
    const d = parseFloat(prompt(`Days in ${x.region}?`, v.days) || ""); const rate = parseFloat(prompt(`Daily ${baseCur(activeTrip())} in ${x.region}?`, v.daily) || "");
    const o = B().stages[x.region] || {}; if (d >= 0) o.days = d; if (rate >= 0) o.daily = rate; B().stages[x.region] = o; save(); } }
});
onRender(renderMoney);
