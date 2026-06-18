/* ============================================================
   Atlas — sync.js : Firebase (Auth + Firestore).
   Loaded as a SEPARATE module from app.js (see index.html) so a CDN/offline
   failure here degrades only sync — the app keeps running local-only.

   Two independent channels, both $0 on the Firebase Spark (free) tier:
     1. STORE MIRROR  — your per-trip deltas (ticks, expenses, notes, budget
        overrides) mirrored to  users/{uid}  so they follow you across devices.
        (conv is stripped from this doc — the queue below owns messages.)
     2. CO-PILOT QUEUE — the headline feature. You ask in-app → a message doc
        lands in  users/{uid}/conv/{tripId}/messages  with status:"pending".
        A Claude Code run reads it, writes a {role:"copilot"} reply + flips the
        status, and onSnapshot drops the answer straight into your thread.
        Feels like texting a 24/7 fixer; costs nothing (runs on your plan).

   Reuses the live hub's proven pattern + its SAME Firebase project, so the
   GitHub Pages domain is already an authorized sign-in domain — zero console
   changes needed for auth. New paths (users/**) just need the rules in
   SETUP.md published once.
   ============================================================ */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut, onAuthStateChanged }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, deleteDoc, onSnapshot, collection }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAtCSXNe8_rJXAEJ6q7eWY-XMhfrOEYU7s",   // public identifier, safe in a public repo — security = Auth + Firestore rules
  authDomain: "asia2026-hub.firebaseapp.com",
  projectId: "asia2026-hub",
  storageBucket: "asia2026-hub.firebasestorage.app",
  messagingSenderId: "16898755431",
  appId: "1:16898755431:web:6110e2f004d4b978303dc2"
};

const S  = window.BUDDY_STORE || {};            // the live store object, mutated in place (never reassigned)
const LS = window.BUDDY_LS || "travelBuddy.v1";
const persistLocal = () => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {} };

let auth = null, db = null, provider = null;
let curUser = null, ref = null, storeUnsub = null, pushTimer = null;
let convUnsub = null, convTrip = null;

/* state copilot.js reads to tailor its copy */
window.BUDDY_SYNC = { user: null, online: navigator.onLine };

/* ---------- the sign-in chip on Today ---------- */
function renderSyncBar(user) {
  const el = document.getElementById("syncBar"); if (!el) return;
  el.innerHTML = user
    ? `<div class="syncchip ok"><span class="sdot"></span><span class="lbl">Synced · ${user.email || "signed in"}</span><button id="signOutBtn">Sign out</button></div>`
    : `<div class="syncchip"><span class="sdot"></span><span class="lbl">Sign in to sync &amp; reach your co-pilot</span><button id="signInBtn">Sign in</button></div>`;
}
renderSyncBar(null);

try {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app); db = getFirestore(app); provider = new GoogleAuthProvider();
} catch (err) { console.warn("[sync] Firebase init failed — running local-only.", err); }

/* ============================================================
   1) STORE MIRROR
   ============================================================ */
/* merge a cloud store snapshot into the in-place store, preserving local conv
   (messages are the queue's job) and unioning append-only spend by id. */
function applyRemoteStore(remote) {
  if (!remote || typeof remote !== "object") return;
  remote.trips = remote.trips || {};
  S.trips = S.trips || {};
  Object.keys(remote.trips).forEach(id => {
    const rb = remote.trips[id] || {}, lb = S.trips[id] || {};
    const seen = {}, spend = [];
    (rb.localSpend || []).concat(lb.localSpend || []).forEach(e => {
      const k = e && (e.id || [e.date, e.amt, e.cur, e.what].join("|"));
      if (k && !seen[k]) { seen[k] = 1; spend.push(e); }
    });
    S.trips[id] = Object.assign({}, rb, { localSpend: spend, conv: lb.conv || [] });
  });
  if (remote.activeTripId) S.activeTripId = remote.activeTripId;
  // merge wizard-created trips (union by id; remote wins on conflict)
  if (Array.isArray(remote.userTrips) && remote.userTrips.length) {
    const existing = S.userTrips || [];
    const byId = {};
    existing.forEach(t => { byId[t.id] = t; });
    remote.userTrips.forEach(t => { byId[t.id] = t; });   // remote wins
    S.userTrips = Object.values(byId);
    // keep atlas_user_trips in sync so core.js boot-merge sees the full list
    try { localStorage.setItem("atlas_user_trips", JSON.stringify(S.userTrips)); } catch (_) {}
  }
  // shared-trip memberships follow you across your own devices (share.js keeps the
  // live copy fresh from sharedTrips/{id}; this just restores the list on a new device).
  if (Array.isArray(remote.sharedTrips)) S.sharedTrips = Array.from(new Set((S.sharedTrips || []).concat(remote.sharedTrips)));
  if (remote.sharedTripData) S.sharedTripData = Object.assign({}, remote.sharedTripData, S.sharedTripData || {});
  persistLocal();
  window.dispatchEvent(new Event("buddy:sync"));   // re-render every view
}

async function pushStore() {
  if (!ref) return;
  const clone = JSON.parse(JSON.stringify(S));
  Object.values(clone.trips || {}).forEach(b => { if (b) delete b.conv; });  // conv lives in its own collection
  try { await setDoc(ref, { store: clone, updatedAt: Date.now() }); }
  catch (err) { console.warn("[sync] store push failed", err); }
}
/* core.js save() calls this (debounced) on every local mutation */
window.BUDDY_PUSH = () => { if (!ref) return; clearTimeout(pushTimer); pushTimer = setTimeout(pushStore, 800); };

/* ============================================================
   2) CO-PILOT QUEUE  (users/{uid}/conv/{tripId}/messages/{msgId})
   ============================================================ */
function msgRef(tripId, id) { return doc(db, "users", curUser.uid, "conv", tripId, "messages", id); }

async function writeMsg(tripId, m) {
  if (!db || !curUser) return false;
  try {
    await setDoc(msgRef(tripId, m.id), {
      id: m.id, role: m.role || "user", text: m.text || "",
      at: m.at || new Date().toISOString(), status: m.status || "pending", tripId
    });
    const b = S.trips && S.trips[tripId];                 // mark the local copy as delivered
    if (b && Array.isArray(b.conv)) { const lm = b.conv.find(x => x.id === m.id); if (lm) { lm.synced = true; persistLocal(); } }
    return true;
  } catch (err) { console.warn("[sync] message write failed", err); return false; }
}

/* send anything still queued locally (typed while offline / signed out) */
async function flushOutbox() {
  if (!db || !curUser || !S.trips) return;
  for (const tripId of Object.keys(S.trips)) {
    const b = S.trips[tripId]; if (!b || !Array.isArray(b.conv)) continue;
    for (const m of b.conv) if (m.role === "user" && m.synced === false) await writeMsg(tripId, m);
  }
}

/* live-listen to the active trip's thread; agent replies arrive here */
function watchConv() {
  if (!db || !curUser) return;
  const tripId = S.activeTripId;
  if (convTrip === tripId && convUnsub) return;          // already watching it
  if (convUnsub) { convUnsub(); convUnsub = null; }
  convTrip = tripId;
  convUnsub = onSnapshot(collection(db, "users", curUser.uid, "conv", tripId, "messages"), snap => {
    const msgs = []; snap.forEach(d => msgs.push(d.data()));
    msgs.sort((a, b) => (a.at || "").localeCompare(b.at || ""));
    window.dispatchEvent(new CustomEvent("buddy:convsync", { detail: { tripId, messages: msgs } }));
  }, err => console.warn("[sync] conv listen failed", err));
}

/* the API copilot.js uses (it checks `if (window.BUDDY_CONV)` first) */
window.BUDDY_CONV = {
  send: (tripId, m) => writeMsg(tripId, m),
  watch: () => watchConv(),
};

/* push subscriptions — one doc per device under users/{uid}/push, so the co-pilot
   agent can target each device. push.js calls these (guarded by `if (window.BUDDY_PUSH_SAVE)`). */
window.BUDDY_PUSH_SAVE = async (id, sub) => {
  if (!db || !curUser) return false;
  try { await setDoc(doc(db, "users", curUser.uid, "push", id), { sub, ua: navigator.userAgent, at: Date.now() }); return true; }
  catch (err) { console.warn("[sync] push save failed", err); return false; }
};
window.BUDDY_PUSH_REMOVE = async (id) => {
  if (!db || !curUser) return false;
  try { await deleteDoc(doc(db, "users", curUser.uid, "push", id)); return true; } catch (err) { return false; }
};

/* ============================================================
   AUTH lifecycle
   ============================================================ */
if (auth) {
  getRedirectResult(auth).catch(err => console.warn("[sync] redirect result", err));  // completes an iOS redirect sign-in
  onAuthStateChanged(auth, async user => {
    curUser = user || null;
    window.BUDDY_SYNC.user = curUser;
    renderSyncBar(curUser);
    if (storeUnsub) { storeUnsub(); storeUnsub = null; }
    if (convUnsub) { convUnsub(); convUnsub = null; convTrip = null; }
    if (!user) { ref = null; return; }

    ref = doc(db, "users", user.uid);
    try {
      const snap = await getDoc(ref);
      if (snap.exists() && snap.data() && snap.data().store) applyRemoteStore(snap.data().store);
      else await pushStore();                              // first sign-in: seed the cloud from this device
    } catch (err) { console.warn("[sync] initial read failed", err); }

    storeUnsub = onSnapshot(ref, snap => {
      if (!snap.exists() || snap.metadata.hasPendingWrites) return;   // ignore our own writes
      const d = snap.data(); if (d && d.store) applyRemoteStore(d.store);
    }, err => console.warn("[sync] store listen failed", err));

    await flushOutbox();                                   // send anything typed offline / signed-out
    watchConv();
    window.dispatchEvent(new Event("buddy:convflushed"));  // let copilot refresh its status copy
  });
}

window.addEventListener("buddy:tripchange", watchConv);
window.addEventListener("online",  () => { window.BUDDY_SYNC.online = true;  renderSyncBar(curUser); flushOutbox(); });
window.addEventListener("offline", () => { window.BUDDY_SYNC.online = false; renderSyncBar(curUser); });

/* sign-in / sign-out — popup, with an iOS-friendly redirect fallback */
document.addEventListener("click", e => {
  const t = e.target; if (!t || !auth) return;
  if (t.id === "signInBtn") {
    signInWithPopup(auth, provider).catch(err => {
      const code = (err && err.code) || "";
      if (/popup|cancelled|operation-not-supported/i.test(code)) {
        signInWithRedirect(auth, provider).catch(e2 => alert("Sign-in failed: " + ((e2 && e2.message) || e2)));
      } else { console.warn("[sync] sign-in", err); alert("Sign-in failed: " + ((err && err.message) || err)); }
    });
  } else if (t.id === "signOutBtn") { signOut(auth); }
});
