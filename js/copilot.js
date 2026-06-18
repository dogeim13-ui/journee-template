/* Co-pilot — the async "ask anything" composer (the headline feature).
   You ask in-app; the message is queued to Firebase (users/{uid}/conv/{tripId}/
   messages) and a Claude Code run answers it back for $0 — the reply streams in
   here live via onSnapshot. Local-first: messages persist and queue offline,
   then flush when you sign in / reconnect (sync.js owns the transport). */
import { activeTrip, ts, save, esc, hasAiKey, getAiKey, whereNow, tripPhase, fmtShort, daysToStart, BRAND } from "./core.js";

function getSuggestions() {
  const t = activeTrip();
  const cities = (t.cities || []).map(c => c.nm).filter(Boolean);
  const here = cities[0] || "my next destination";
  return [
    `What should I not miss in ${here}?`,
    "Anything I've forgotten to book?",
    `Best cheap eats in ${here}?`,
    "Is my budget on track?",
  ];
}

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.floor(Math.random() * 1e6));
const signedIn = () => !!(window.BUDDY_SYNC && window.BUDDY_SYNC.user);
const online   = () => !window.BUDDY_SYNC || window.BUDDY_SYNC.online;
function conv() { return (ts(activeTrip().id).conv ||= []); }

/* ---- instant (BYO-key) path: call the Anthropic API straight from the browser.
   Only used when the user has added their OWN key in Settings; otherwise the async
   cloud queue (the $0 default) answers. The key lives on-device and is sent only to
   api.anthropic.com (browser direct access). ---- */
const MODEL = "claude-opus-4-8";
function tripContext(t) {
  const here = whereNow(t), phase = tripPhase(t), d = daysToStart(t);
  const cityLines = (t.cities || []).map(c => {
    const dates = c.in && c.out ? `${fmtShort(c.in)}–${fmtShort(c.out)}` : (c.in ? fmtShort(c.in) : "dates TBD");
    return `${c.nm} (${c.cc}) ${dates}${c.hotel ? ` · ${c.hotel}` : ""}`;
  }).join("; ");
  const when = phase === "active" ? (here ? `Currently in ${here.nm}, ${here.cc}.` : "Currently in transit.")
    : phase === "past" ? "This trip is over." : (d != null ? `Departs in ${d} day(s).` : "Dates not set.");
  const onward = (t.onward || []).map(o => `${o.c}: ${o.v}`).join("; ");
  return [
    `Trip: ${t.title} — ${t.subtitle || ""}. ${when}`,
    cityLines ? `Itinerary: ${cityLines}.` : "No cities yet.",
    onward ? `Onward visas: ${onward}.` : "",
    t.budget && (t.budget.pot ?? t.budget.total) != null ? `Budget pot ~NZ$${t.budget.pot ?? t.budget.total}.` : "",
  ].filter(Boolean).join("\n");
}
function systemPrompt(t) {
  return `You are ${BRAND.name}, the personal travel co-pilot for this trip. Answer like a sharp friend who has been there: concise, specific, practical. Use the trip context below to tailor every answer; if asked about "here" or "tonight", use the current city. Respond with ONLY your final answer — no preamble, no meta-commentary, no restating the question.\n\n--- TRIP CONTEXT ---\n${tripContext(t)}`;
}
/* The co-pilot chatbot is PAUSED for now: the instant BYO-key path below calls the
   Anthropic API (a paid external subscription). The free async queue is unaffected.
   Flip this to true to re-enable instant answers when the Copilot phase lands. */
const INSTANT_AI_ENABLED = false;
async function instantReply(userText) {
  const t = activeTrip();
  const ph = { id: uid(), role: "copilot", text: "…", at: new Date().toISOString(), pending: true };
  conv().push(ph); render();
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": getAiKey(),
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({ model: MODEL, max_tokens: 1024, system: systemPrompt(t), messages: [{ role: "user", content: userText }] }),
    });
    if (!res.ok) throw new Error(`${res.status} — ${(await res.text()).slice(0, 160)}`);
    const data = await res.json();
    const text = (data.content || []).filter(b => b.type === "text").map(b => b.text).join("\n").trim();
    ph.text = text || "(No answer came back — try rephrasing.)"; ph.pending = false; ph.status = "answered";
  } catch (err) {
    ph.text = `⚠️ Couldn't get an instant answer (${(err && err.message) || err}). Check your key in Settings — or remove it to use the free async co-pilot.`;
    ph.pending = false; ph.error = true;
  }
  save(); render();
}

/* status line under a queued user message — honest about the async model */
function statusLine(m) {
  if (m.status === "answered") return "Answered";
  if (m.synced) return "Queued — your co-pilot will reply here";
  if (!signedIn()) return "Sign in to send this to your co-pilot";
  return online() ? "Sending…" : "Will send when you're back online";
}

let sheet;
function ensure() {
  if (sheet) return sheet;
  sheet = document.createElement("div");
  sheet.className = "sheet"; sheet.id = "copilotSheet";
  sheet.setAttribute("role", "dialog"); sheet.setAttribute("aria-modal", "true"); sheet.setAttribute("aria-labelledby", "cpTtl");
  sheet.innerHTML = `
    <div class="sheet-bar"><div class="ttl" id="cpTtl">🧭 Your co-pilot</div><button id="cpClose">Done</button></div>
    <div class="chat" id="cpChat" role="log" aria-live="polite"></div>
    <div class="cphint" id="cpHint" style="padding:4px 16px 8px;font-size:12px;color:var(--muted);line-height:1.45"></div>
    <div class="chips" id="cpChips"></div>
    <form class="composer" id="cpForm"><input id="cpInput" placeholder="Ask anything about this trip…" autocomplete="off"><button type="submit" id="cpSend" aria-label="Send message">↑</button></form>`;
  document.body.appendChild(sheet);
  sheet.addEventListener("click", e => {
    if (e.target.id === "cpClose") sheet.classList.remove("open");
    const chip = e.target.closest(".chip"); if (chip) { const i = document.getElementById("cpInput"); i.value = chip.dataset.q; i.focus(); }
  });
  sheet.querySelector("#cpForm").addEventListener("submit", e => { e.preventDefault(); send(); });
  return sheet;
}

function render() {
  const c = conv();
  const chat = document.getElementById("cpChat"); if (!chat) return;
  if (!c.length) {
    chat.innerHTML = `<div class="bub cop">Hey — I'm your co-pilot for <b>${esc(activeTrip().title)}</b>. I already know your itinerary, trains, hotels and budget. Ask me anything and I'll reply right here. 🌏</div>`;
  } else {
    chat.innerHTML = c.map(m => m.role === "user"
      ? `<div class="bub me">${esc(m.text)}<div class="stat">${esc(statusLine(m))}</div></div>`
      : `<div class="bub cop">${esc(m.text)}</div>`).join("");
  }
  const hint = document.getElementById("cpHint");
  if (hint) hint.innerHTML = (INSTANT_AI_ENABLED && hasAiKey())
    ? `<span style="color:var(--green-ink);font-weight:700">● Instant answers on — powered by your own key, on this device.</span>`
    : signedIn()
      ? `Replies come from your co-pilot's next run (around 6am) — or trigger a Claude session now for an instant answer. $0 either way. ✨`
      : `<b>Sign in on Today</b> to send messages to your co-pilot and sync across devices. You can still type — it'll queue and send once you're in.`;
  document.getElementById("cpChips").innerHTML = getSuggestions().map(q => `<button class="chip" data-q="${esc(q)}">${esc(q)}</button>`).join("");
  chat.scrollTop = chat.scrollHeight;
}

function send() {
  const inEl = document.getElementById("cpInput"); const text = (inEl.value || "").trim(); if (!text) return;
  const tripId = activeTrip().id;
  const m = { id: uid(), role: "user", text, at: new Date().toISOString(), status: "pending", synced: false };
  conv().push(m);
  inEl.value = ""; save(); render();
  if (INSTANT_AI_ENABLED && hasAiKey()) { m.status = "answered"; m.synced = true; save(); instantReply(text); return; }   // BYO-key instant path (paused)
  // hand to the cloud queue if we can; sync.js flips m.synced and the agent's reply
  // arrives via the buddy:convsync listener below. Offline/signed-out → stays queued.
  if (window.BUDDY_CONV && signedIn()) {
    window.BUDDY_CONV.send(tripId, m).then(() => render());
  }
}

/* agent replies + cross-device messages land here */
window.addEventListener("buddy:convsync", e => {
  const { tripId, messages } = e.detail || {};
  if (!tripId || tripId !== activeTrip().id || !Array.isArray(messages)) return;
  const c = conv(); const byId = new Map(c.map(m => [m.id, m]));
  let changed = false;
  messages.forEach(rm => {
    const lm = byId.get(rm.id);
    if (!lm) { c.push(Object.assign({ synced: true }, rm)); changed = true; }
    else if (lm.status !== rm.status || lm.text !== rm.text || !lm.synced) {
      lm.status = rm.status; lm.text = rm.text; lm.synced = true; changed = true;
    }
  });
  if (changed) { c.sort((a, b) => (a.at || "").localeCompare(b.at || "")); save(); render(); }
});
/* refresh status copy when auth state settles */
window.addEventListener("buddy:convflushed", render);

export function openCopilot(prefill) {
  const s = ensure(); render();
  if (window.BUDDY_CONV) window.BUDDY_CONV.watch();   // subscribe to this trip's thread
  s.classList.remove("open"); void s.offsetWidth;     // force reflow so the slide-up transition runs (no rAF dependency)
  s.classList.add("open");
  setTimeout(() => { const i = document.getElementById("cpInput"); if (i) { if (prefill) i.value = prefill; i.focus(); } }, 350);
}
window.openCopilot = openCopilot;
