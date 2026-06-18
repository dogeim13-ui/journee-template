/* js/wizard.js — New Trip onboarding wizard (5-step) */
import { store, save, upsertUserTrip, trips } from "./core.js";
import { geocodeCity } from "./geo.js";

const CURRENCIES = ["NZD","AUD","USD","CAD","GBP","EUR","CHF","JPY","CNY","HKD","TWD","KRW","SGD","THB","MYR","IDR","VND","PHP","INR","AED"];
const STEPS = ["Trip info", "Dates", "Budget", "Cities", "Summary"];

let state = {};
let currentStep = 0;
let wizardEl = null;
let _onComplete = null;

/* openWizard(onComplete)            → create a new trip
   openWizard(onComplete, existing)  → edit an existing (user) trip, pre-filled */
export function openWizard(onComplete, existing, startStep) {
  _onComplete = typeof onComplete === "function" ? onComplete : null;
  if (existing && existing.id) {
    const base = (existing.fx && existing.fx.base) || "NZD";
    state = {
      _editId: existing.id,
      name: existing.title || "",
      base,
      start: existing.start || "",
      end: existing.end || "",
      budgetTotal: existing.budget && existing.budget.total ? String(existing.budget.total) : "",
      budgetCurrency: (existing.budget && existing.budget.currency) || base,
      _budgetCurrencyManuallySet: true,
      cities: (existing.cities && existing.cities.length)
        ? existing.cities.map(c => ({ nm: c.nm || "", country: c.cc || "", in: c.in || "", out: c.out || "" }))
        : [{ nm: "", country: "", in: "", out: "" }],
    };
  } else {
    state = {
      name: "", base: "NZD",
      start: "", end: "",
      budgetTotal: "", budgetCurrency: "NZD",
      cities: [{ nm: "", country: "", in: "", out: "" }],
    };
  }
  currentStep = (Number.isInteger(startStep) && startStep >= 0 && startStep < STEPS.length) ? startStep : 0;
  if (!wizardEl) buildWizardDOM();
  renderStep();
  wizardEl.classList.add("open");
}

function closeWizard() {
  wizardEl.classList.remove("open");
}

function buildWizardDOM() {
  wizardEl = document.createElement("div");
  wizardEl.className = "sheet";
  wizardEl.id = "tripWizard";
  wizardEl.setAttribute("role", "dialog");
  wizardEl.setAttribute("aria-modal", "true");
  wizardEl.setAttribute("aria-labelledby", "wiz-title");
  wizardEl.innerHTML = `
    <div class="sheet-bar">
      <button id="wiz-back" class="wiz-btn-ghost" type="button">‹ Back</button>
      <div class="ttl" id="wiz-title">New Trip</div>
      <button id="wiz-close" class="wiz-btn-ghost" type="button" aria-label="Close">✕</button>
    </div>
    <div class="wiz-progress" id="wiz-progress"></div>
    <div class="chat" id="wiz-body" style="display:block;padding:20px 16px;overflow-y:auto"></div>
  `;
  document.body.appendChild(wizardEl);

  wizardEl.addEventListener("click", e => {
    if (e.target.id === "wiz-close") closeWizard();
    if (e.target.id === "wiz-back") goBack();
    if (e.target.id === "wiz-next") goNext();
    if (e.target.id === "wiz-create") createTrip();
    if (e.target.closest(".wiz-add-city")) addCity();
    const remCity = e.target.closest(".wiz-rem-city");
    if (remCity) removeCity(+remCity.dataset.i);
  });
}

function currencySelect(id, val, extra) {
  return `<select class="dp-input" id="${id}" ${extra || ""}>
    ${CURRENCIES.map(c => `<option value="${c}"${c === val ? " selected" : ""}>${c}</option>`).join("")}
  </select>`;
}

function collectCurrentStep() {
  if (!wizardEl) return;
  const body = wizardEl.querySelector("#wiz-body");
  if (currentStep === 0) {
    state.name = body.querySelector("#wiz-name")?.value.trim() || "";
    state.base = body.querySelector("#wiz-base")?.value || "NZD";
    // sync budget currency default to base
    if (!state._budgetCurrencyManuallySet) state.budgetCurrency = state.base;
  } else if (currentStep === 1) {
    state.start = body.querySelector("#wiz-start")?.value || "";
    state.end = body.querySelector("#wiz-end")?.value || "";
  } else if (currentStep === 2) {
    state.budgetTotal = body.querySelector("#wiz-budget-total")?.value || "";
    state.budgetCurrency = body.querySelector("#wiz-budget-cur")?.value || state.base;
    state._budgetCurrencyManuallySet = true;
  } else if (currentStep === 3) {
    state.cities = [];
    body.querySelectorAll(".wiz-city-row").forEach(row => {
      state.cities.push({
        nm: row.querySelector(".city-nm")?.value.trim() || "",
        country: row.querySelector(".city-country")?.value.trim() || "",
        in: row.querySelector(".city-in")?.value || "",
        out: row.querySelector(".city-out")?.value || ""
      });
    });
  }
}

function validate() {
  if (currentStep === 0 && !state.name) {
    alert("Please enter a trip name."); return false;
  }
  // Dates are optional — a trip can start life "dates open" and get them later.
  if (currentStep === 1 && state.start && state.end && state.end < state.start) {
    alert("End date can't be before the start date."); return false;
  }
  return true;
}

function goNext() {
  collectCurrentStep();
  if (!validate()) return;
  if (currentStep < STEPS.length - 1) { currentStep++; renderStep(); }
}

function goBack() {
  if (currentStep === 0) { closeWizard(); return; }
  collectCurrentStep();
  currentStep--;
  renderStep();
}

function renderStep() {
  const body = wizardEl.querySelector("#wiz-body");
  const title = wizardEl.querySelector("#wiz-title");
  const progress = wizardEl.querySelector("#wiz-progress");
  const backBtn = wizardEl.querySelector("#wiz-back");

  title.textContent = STEPS[currentStep];
  backBtn.textContent = currentStep === 0 ? "✕ Cancel" : "‹ Back";

  progress.innerHTML = STEPS.map((_, i) =>
    `<span class="wiz-dot${i === currentStep ? " active" : i < currentStep ? " done" : ""}"></span>`
  ).join("");

  const stepLabel = `<div class="wiz-step-label">Step ${currentStep + 1} of ${STEPS.length}</div>`;

  if (currentStep === 0) {
    body.innerHTML = stepLabel + `
      <div class="wiz-field">
        <label>Trip name *</label>
        <input class="dp-input" id="wiz-name" placeholder="e.g. Japan Spring 2026" value="${esc(state.name)}">
      </div>
      <div class="wiz-field">
        <label>Base currency *</label>
        ${currencySelect("wiz-base", state.base)}
      </div>
      <button class="dp-save wiz-btn" id="wiz-next" type="button">Next →</button>
    `;
  } else if (currentStep === 1) {
    body.innerHTML = stepLabel + `
      <div class="wiz-field">
        <label>Start date</label>
        <input class="dp-input" type="date" id="wiz-start" value="${esc(state.start)}">
      </div>
      <div class="wiz-field">
        <label>End date</label>
        <input class="dp-input" type="date" id="wiz-end" value="${esc(state.end)}">
      </div>
      <div class="wiz-hint">Still deciding? Leave these blank — your trip starts “dates open” and you can add a countdown later.</div>
      <button class="dp-save wiz-btn" id="wiz-next" type="button">Next →</button>
    `;
  } else if (currentStep === 2) {
    const budCur = state.budgetCurrency || state.base;
    body.innerHTML = stepLabel + `
      <div class="wiz-field">
        <label>Total budget</label>
        <input class="dp-input" type="number" id="wiz-budget-total" placeholder="e.g. 5000" value="${esc(state.budgetTotal)}">
      </div>
      <div class="wiz-field">
        <label>Budget currency</label>
        ${currencySelect("wiz-budget-cur", budCur)}
      </div>
      <button class="dp-save wiz-btn" id="wiz-next" type="button">Next →</button>
    `;
  } else if (currentStep === 3) {
    body.innerHTML = stepLabel + `
      <div id="wiz-city-list">${renderCityRows()}</div>
      <button class="wiz-add-btn wiz-add-city" type="button">＋ Add city</button>
      <button class="dp-save wiz-btn" id="wiz-next" type="button" style="margin-top:16px">Next →</button>
    `;
  } else if (currentStep === 4) {
    body.innerHTML = stepLabel + renderSummary() + `
      <button class="dp-save wiz-btn" id="wiz-create" type="button">${state._editId ? "✓ Save changes" : "✓ Create trip"}</button>
    `;
  }
}

function renderCityRows() {
  return state.cities.map((c, i) => `
    <div class="wiz-city-row" data-i="${i}">
      <div class="wiz-city-header">
        <strong>City ${i + 1}</strong>
        ${state.cities.length > 1 ? `<button class="wiz-rem-btn wiz-rem-city" data-i="${i}" type="button">✕ Remove</button>` : ""}
      </div>
      <div class="wiz-field">
        <label>City name</label>
        <input class="dp-input city-nm" placeholder="e.g. Tokyo" value="${esc(c.nm)}">
      </div>
      <div class="wiz-field">
        <label>Country</label>
        <input class="dp-input city-country" placeholder="e.g. Japan" value="${esc(c.country)}">
      </div>
      <div class="wiz-field">
        <label>Arrival date</label>
        <input class="dp-input city-in" type="date" value="${esc(c.in)}">
      </div>
      <div class="wiz-field">
        <label>Departure date</label>
        <input class="dp-input city-out" type="date" value="${esc(c.out)}">
      </div>
    </div>
  `).join("");
}

function renderSummary() {
  const validCities = state.cities.filter(c => c.nm);
  const citiesList = validCities.map(c =>
    `<li>${esc(c.nm)}${c.country ? ` · ${esc(c.country)}` : ""}${c.in ? ` · ${c.in}` : ""}${c.out ? ` → ${c.out}` : ""}</li>`
  ).join("");
  return `
    <div class="wiz-summary">
      <div class="wiz-summary-row"><span>Trip name</span><strong>${esc(state.name)}</strong></div>
      <div class="wiz-summary-row"><span>Base currency</span><strong>${esc(state.base)}</strong></div>
      ${state.start ? `<div class="wiz-summary-row"><span>Dates</span><strong>${esc(state.start)}${state.end ? " → " + esc(state.end) : " · open-ended"}</strong></div>` : ""}
      ${state.budgetTotal ? `<div class="wiz-summary-row"><span>Budget</span><strong>${esc(state.budgetTotal)} ${esc(state.budgetCurrency || state.base)}</strong></div>` : ""}
      <div class="wiz-summary-row"><span>Cities</span><strong>${validCities.length || "None yet"}</strong></div>
      ${citiesList ? `<ul style="margin:6px 0 0;padding-left:18px;font-size:13.5px;color:var(--ink2,#555)">${citiesList}</ul>` : ""}
    </div>
  `;
}

function addCity() {
  collectCurrentStep();
  state.cities.push({ nm: "", country: "", in: "", out: "" });
  wizardEl.querySelector("#wiz-city-list").innerHTML = renderCityRows();
}

function removeCity(i) {
  collectCurrentStep();
  state.cities.splice(i, 1);
  wizardEl.querySelector("#wiz-city-list").innerHTML = renderCityRows();
}

function createTrip() {
  collectCurrentStep();
  const editId = state._editId;
  const prev = editId ? (trips().find(t => t.id === editId) || {}) : {};   // merged set — also finds shared trips (else a shared-trip edit would wipe its rich data)

  // Cities: apply the wizard-managed fields, but preserve any rich data we already
  // had for the city at the same index (hotel, coords, image) on edit.
  const cities = state.cities.filter(c => c.nm).map((c, i) => {
    const p = (prev.cities && prev.cities[i]) || {};
    return {
      nm: c.nm,
      cc: c.country || "",
      ll: (p.ll && (p.ll[0] || p.ll[1])) ? p.ll : (geocodeCity(c.nm) || [0, 0]),
      in: c.in || null,
      out: c.out || null,
      hotel: p.hotel || "",
      pay: p.pay || "paid",
      img: p.img || ""
    };
  });

  const trip = {
    id: editId || crypto.randomUUID(),
    title: state.name,
    subtitle: prev.subtitle || "",
    status: prev.status || "planning",
    start: state.start || null,
    end: state.end || null,
    cover: prev.cover || null,
    travellers: prev.travellers || [],
    cities,
    fx: { base: state.base, rates: Object.assign({}, prev.fx && prev.fx.rates, { [state.base]: 1 }) },
    flights: prev.flights || [], trains: prev.trains || [], hotels: prev.hotels || [],
    spend: prev.spend || [], deadlines: prev.deadlines || [],
    intel: prev.intel || { headline: "", checks: [] },
    briefing: prev.briefing || { text: "", date: "" },
    budget: { total: parseFloat(state.budgetTotal) || 0, currency: state.budgetCurrency || state.base },
  };
  if (prev.onward) trip.onward = prev.onward;
  if (prev.cityInfo) trip.cityInfo = prev.cityInfo;

  upsertUserTrip(trip);   // writes live store + atlas_user_trips + save()
  closeWizard();
  if (_onComplete) _onComplete(trip);
}

function esc(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
