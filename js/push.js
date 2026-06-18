/* Push notifications — opt-in "ping me when my co-pilot replies" (+ deadline alerts).
   Uses the native Web Push API + VAPID through the app's EXISTING service worker;
   the subscription is stored under your Firebase user (via sync.js) so the co-pilot
   agent can target this device. Standards-based, $0.

   ⚠️ Inert until VAPID_PUBLIC is filled in — see PUSH-SETUP.md (a ~10-min one-time
   setup only you can do: generate a VAPID key pair, paste the public key below,
   keep the private key on the agent). On iOS, web push only works once the app is
   INSTALLED (Add to Home Screen, iOS 16.4+). Lives on the More tab. */
import { esc, onRender } from "./core.js";

const VAPID_PUBLIC = "BOX3ITpB68F7bt88Hq9Mj5CyozZ3nE-42mHKYiAcpvhFCDI1QMEEGw1tqdpQRcvbd3KFTl0UYxaFcZ3A-Bz27KE";
const LS = "atlas.push";
const state = (() => { try { return JSON.parse(localStorage.getItem(LS) || "{}"); } catch (e) { return {}; } })();
const saveState = () => { try { localStorage.setItem(LS, JSON.stringify(state)); } catch (e) {} };

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function statusText() {
  if (!supported()) return "Not supported on this device";
  if (Notification.permission === "denied") return "Blocked — re-enable in your browser/site settings";
  if (!VAPID_PUBLIC) return "Almost there — needs a one-time setup (PUSH-SETUP.md)";
  if (state.enabled) return "On — your co-pilot can ping this device";
  return "Off · get a ping when your co-pilot replies";
}

function renderCard() {
  const el = document.getElementById("more-push"); if (!el) return;
  const on = !!state.enabled, disabled = !supported() || Notification.permission === "denied";
  el.innerHTML = `<div class="pushCard">
    <div class="toolIcon">🔔</div>
    <div class="toolTxt"><div class="pushT">Co-pilot notifications</div><div class="pushD">${esc(statusText())}</div></div>
    <button class="pushSwitch${on ? " on" : ""}${disabled ? " dim" : ""}" id="pushToggle" role="switch" aria-checked="${on}" aria-label="Toggle co-pilot notifications"><span class="knob"></span></button>
  </div>`;
}
onRender(renderCard);

/* VAPID base64url → Uint8Array (applicationServerKey wants a typed array) */
function urlB64ToU8(base64) {
  const pad = "=".repeat((4 - base64.length % 4) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

async function enable() {
  if (!supported()) { alert("This device doesn't support web notifications."); return; }
  if (!VAPID_PUBLIC) { alert("Notifications need a one-time setup first — see PUSH-SETUP.md (generate a VAPID key, paste the public key into push.js)."); return; }
  let perm = Notification.permission;
  if (perm === "default") perm = await Notification.requestPermission();
  if (perm !== "granted") { renderCard(); return; }
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToU8(VAPID_PUBLIC) });
    const id = state.id || ("dev" + Math.random().toString(36).slice(2, 9));
    state.enabled = true; state.id = id; state.sub = sub.toJSON(); saveState();
    if (window.BUDDY_PUSH_SAVE) await window.BUDDY_PUSH_SAVE(id, sub.toJSON());   // upload to Firestore if signed in
  } catch (err) { console.warn("[push] subscribe failed", err); alert("Couldn't enable notifications: " + ((err && err.message) || err)); }
  renderCard();
}

async function disable() {
  state.enabled = false; saveState();
  try { const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch (e) {}
  if (window.BUDDY_PUSH_REMOVE && state.id) await window.BUDDY_PUSH_REMOVE(state.id);
  renderCard();
}

document.addEventListener("click", e => {
  if (!e.target.closest("#pushToggle")) return;
  if (state.enabled) disable(); else enable();
});
