/* ============================================================
   Atlas — share.js : multi-user SHARED TRIPS (Firebase).
   Loaded as a SEPARATE module (like sync.js) so a Firebase failure degrades only
   sharing — the app keeps running. ADDITIVE: a shared trip lives in its own
   sharedTrips/{shareId} doc with a members[] list; it does NOT touch the per-user
   users/{uid} store sync (that runs your own trips). Every member's app live-syncs
   the trip + its planning deltas, so two people plan one trip together ($0).

   Model (chosen): "share link" — the owner shares a trip, gets an unguessable
   link, and anyone signed-in who opens it joins as a full co-planner. The random
   shareId is the capability; security = Auth + the sharedTrips rules in SETUP.md.

   Needs the sharedTrips rules published once (SETUP.md). Until then every read/
   write is denied and sharing just no-ops — nothing else breaks.
   ============================================================ */
import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc, onSnapshot, arrayUnion, arrayRemove }
  from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyAtCSXNe8_rJXAEJ6q7eWY-XMhfrOEYU7s",   // public identifier; security = Auth + Firestore rules
  authDomain: "asia2026-hub.firebaseapp.com",
  projectId: "asia2026-hub",
  storageBucket: "asia2026-hub.firebasestorage.app",
  messagingSenderId: "16898755431",
  appId: "1:16898755431:web:6110e2f004d4b978303dc2"
};

const S  = window.BUDDY_STORE || {};
const LS = window.BUDDY_LS || "travelBuddy.v1";
// persist locally AND nudge the users/{uid} store mirror (sync.js, debounced + no-op when
// signed-out) so the cloud reflects share mutations — otherwise a left/created trip
// resurrects/duplicates on the next applyRemoteStore read.
const persistLocal = () => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {} if (window.BUDDY_PUSH) window.BUDDY_PUSH(); };

S.sharedTrips ||= [];        // shareIds this user has joined (persisted; core.js includes them in trips())
S.sharedTripData ||= {};     // shareId → trip structure object (cached for offline render)
S.sharedMembers ||= {};      // shareId → [uid,...]
S.sharedMeta ||= {};         // shareId → { owner, memberInfo:{uid:{name,email}} }

let db = null, auth = null, curUser = null;
const unsubs = {};           // shareId → onSnapshot unsubscribe
const pushTimers = {};       // shareId → debounce timer

try {
  const app = getApps().length ? getApp() : initializeApp(firebaseConfig);   // reuse sync.js's app if already up
  auth = getAuth(app); db = getFirestore(app);
} catch (err) { console.warn("[share] Firebase init failed — sharing disabled.", err); }

const tripDoc = id => doc(db, "sharedTrips", id);

/* merge a shared-doc snapshot into the local store — mirrors sync.js applyRemoteStore:
   localSpend unioned by id (never lose an expense), everything else remote-wins. conv
   is per-user (not shared in V1), so the local thread is preserved. */
function applySnap(shareId, data) {
  if (!data) return;
  if (data.trip) S.sharedTripData[shareId] = data.trip;
  S.trips = S.trips || {};
  const rb = data.shared || {}, lb = S.trips[shareId] || {};
  // localSpend: union by id (composite fallback). LOCAL first + field-level local
  // precedence so a just-set settled/shared flag survives the stale remote copy.
  const byId = {}, order = [];
  (lb.localSpend || []).concat(rb.localSpend || []).forEach(e => {
    const k = e && (e.id || [e.date, e.amt, e.cur, e.what].join("|"));
    if (!k) return;
    if (!(k in byId)) { order.push(k); byId[k] = e; }
    else byId[k] = Object.assign({}, e, byId[k]);   // keep the local row's fields
  });
  const spend = order.map(k => byId[k]);
  // boolean/keyed maps: union so a member's not-yet-pushed tick/plan/note isn't reverted
  // by an unrelated snapshot from the other member (remote base, local wins per key).
  const mergeMap = f => Object.assign({}, rb[f] || {}, lb[f] || {});
  S.trips[shareId] = Object.assign({}, rb, {
    localSpend: spend, conv: lb.conv || [],
    prep: mergeMap("prep"), prepAdd: mergeMap("prepAdd"), prepRem: mergeMap("prepRem"),
    paid: mergeMap("paid"), trains: mergeMap("trains"), borders: mergeMap("borders"),
    saved: mergeMap("saved"), plan: mergeMap("plan"), cityNotes: mergeMap("cityNotes"),
  });
  if (!S.sharedTrips.includes(shareId)) S.sharedTrips.push(shareId);
  S.sharedMembers[shareId] = data.members || [];
  S.sharedMeta[shareId] = { owner: data.owner, memberInfo: data.memberInfo || {} };
  persistLocal();
  window.dispatchEvent(new Event("buddy:sync"));
}

function watch(shareId) {
  if (!db || !curUser || unsubs[shareId]) return;
  unsubs[shareId] = onSnapshot(tripDoc(shareId), snap => {
    if (snap.metadata.hasPendingWrites) return;          // ignore our own optimistic writes
    if (!snap.exists()) { removeLocal(shareId); window.dispatchEvent(new Event("buddy:tripchange")); return; }  // owner stopped sharing
    applySnap(shareId, snap.data());
  }, err => console.warn("[share] listen failed", shareId, err));
}

function pushShared(shareId) {
  if (!db || !curUser) return;
  clearTimeout(pushTimers[shareId]);
  pushTimers[shareId] = setTimeout(async () => {
    const trip = S.sharedTripData[shareId]; if (!trip) return;
    const deltas = JSON.parse(JSON.stringify((S.trips && S.trips[shareId]) || {}));
    delete deltas.conv;                                  // conv (co-pilot thread) stays per-user
    try { await setDoc(tripDoc(shareId), { trip, shared: deltas, updatedAt: Date.now() }, { merge: true }); }
    catch (err) { console.warn("[share] push failed", shareId, err); }
  }, 800);
}
/* core.js save() calls this for the active trip when it's a shared one */
window.BUDDY_SHARE_PUSH = shareId => { if ((S.sharedTrips || []).includes(shareId)) pushShared(shareId); };

function removeLocal(shareId) {
  S.sharedTrips = (S.sharedTrips || []).filter(x => x !== shareId);
  delete S.sharedTripData[shareId]; delete S.sharedMembers[shareId]; delete S.sharedMeta[shareId];
  if (S.trips) delete S.trips[shareId];
  if (unsubs[shareId]) { unsubs[shareId](); delete unsubs[shareId]; }
  clearTimeout(pushTimers[shareId]);
  if (S.activeTripId === shareId && window.BUDDY_FIRST_TRIP_ID) S.activeTripId = window.BUDDY_FIRST_TRIP_ID();
  persistLocal();
}

/* ---- public API (trips.js / app.js call these; all guard `if (window.BUDDY_SHARE)`) ---- */
window.BUDDY_SHARE = {
  signedIn: () => !!curUser,
  link: shareId => `${location.origin}${location.pathname}?join=${shareId}`,
  members: shareId => (S.sharedMembers && S.sharedMembers[shareId]) || [],
  meta: shareId => (S.sharedMeta && S.sharedMeta[shareId]) || {},
  isOwner: shareId => { const m = S.sharedMeta && S.sharedMeta[shareId]; return !!(m && curUser && m.owner === curUser.uid); },

  /* OWNER: turn a local trip into a shared one. Migrates it to the shareId (so there's
     one copy, clearly shared) and drops the original from the personal library. */
  async create(localId) {
    if (!db || !curUser) return { error: "signin" };
    const src = window.BUDDY_TRIP_BY_ID && window.BUDDY_TRIP_BY_ID(localId);
    if (!src) return { error: "notfound" };
    const shareId = (crypto.randomUUID && crypto.randomUUID()) || ("s" + Date.now() + Math.round(Math.random() * 1e6));
    const trip = Object.assign(JSON.parse(JSON.stringify(src)), { id: shareId });
    const deltas = JSON.parse(JSON.stringify((S.trips && S.trips[localId]) || {})); delete deltas.conv;
    const memberInfo = { [curUser.uid]: { name: curUser.displayName || curUser.email || "You", email: curUser.email || "" } };
    try {
      await setDoc(tripDoc(shareId), { shareId, owner: curUser.uid, members: [curUser.uid], memberInfo, trip, shared: deltas, updatedAt: Date.now() });
    } catch (err) { console.warn("[share] create failed", err); return { error: "write", message: (err && err.message) || String(err) }; }
    S.sharedTripData[shareId] = trip;
    if (!S.sharedTrips.includes(shareId)) S.sharedTrips.push(shareId);
    S.trips = S.trips || {}; S.trips[shareId] = (S.trips && S.trips[localId]) || {};
    if (S.trips[localId]) delete S.trips[localId];
    if (window.BUDDY_HIDE_TRIP) window.BUDDY_HIDE_TRIP(localId);     // remove the original (userTrip removed / seed hidden)
    S.sharedMembers[shareId] = [curUser.uid];
    S.sharedMeta[shareId] = { owner: curUser.uid, memberInfo };
    S.activeTripId = shareId;
    persistLocal(); watch(shareId);
    window.dispatchEvent(new Event("buddy:tripchange"));
    return { shareId, link: this.link(shareId) };
  },

  /* INVITEE: join via a shareId (from the link). Adds self to members. */
  async join(shareId) {
    if (!db || !curUser) return { error: "signin" };
    if ((S.sharedTrips || []).includes(shareId)) { S.activeTripId = shareId; persistLocal(); window.dispatchEvent(new Event("buddy:tripchange")); return { ok: true, already: true }; }
    let snap;
    try { snap = await getDoc(tripDoc(shareId)); } catch (err) { return { error: "read", message: (err && err.message) || String(err) }; }
    if (!snap.exists()) return { error: "notfound" };
    try {
      await updateDoc(tripDoc(shareId), { members: arrayUnion(curUser.uid), [`memberInfo.${curUser.uid}`]: { name: curUser.displayName || curUser.email || "Guest", email: curUser.email || "" } });
    } catch (err) { console.warn("[share] join failed", err); return { error: "join", message: (err && err.message) || String(err) }; }
    const d = snap.data();
    applySnap(shareId, Object.assign({}, d, { members: (d.members || []).concat([curUser.uid]) }));
    S.activeTripId = shareId; persistLocal(); watch(shareId);
    window.dispatchEvent(new Event("buddy:tripchange"));
    return { ok: true };
  },

  /* MEMBER: leave a shared trip (remove self; trip stays for the others). */
  async leave(shareId) {
    if (db && curUser) { try { await updateDoc(tripDoc(shareId), { members: arrayRemove(curUser.uid) }); } catch (err) { console.warn("[share] leave failed", err); } }
    removeLocal(shareId); window.dispatchEvent(new Event("buddy:tripchange"));
    return { ok: true };
  },

  /* OWNER: stop sharing entirely (delete the shared doc) but keep a personal copy. */
  async stop(shareId) {
    const trip = S.sharedTripData[shareId] ? JSON.parse(JSON.stringify(S.sharedTripData[shareId])) : null;
    const deltas = JSON.parse(JSON.stringify((S.trips && S.trips[shareId]) || {}));
    if (db && curUser) { try { await deleteDoc(tripDoc(shareId)); } catch (err) { console.warn("[share] stop failed", err); } }
    removeLocal(shareId);                                                                       // clear shared state first
    if (trip && window.BUDDY_KEEP_AS_USER_TRIP) window.BUDDY_KEEP_AS_USER_TRIP(trip, deltas);   // then re-add as a personal trip
    window.dispatchEvent(new Event("buddy:tripchange"));
    return { ok: true };
  },
};

/* ---- auth lifecycle + pending-join from the share link ---- */
const pendingJoin = new URLSearchParams(location.search).get("join");
if (auth) onAuthStateChanged(auth, async user => {
  curUser = user || null;
  if (user) {
    (S.sharedTrips || []).forEach(watch);
    if (pendingJoin) {
      const r = await window.BUDDY_SHARE.join(pendingJoin);
      try { history.replaceState({}, "", location.pathname); } catch (_) {}
      if (r && r.ok) window.dispatchEvent(new Event("buddy:switchtab-today"));
      else if (r && r.error === "notfound") alert("That shared trip link is no longer valid.");
    }
  } else {
    Object.keys(unsubs).forEach(id => { unsubs[id](); delete unsubs[id]; });
    if (pendingJoin) {
      window.dispatchEvent(new Event("buddy:switchtab-today"));   // bring #syncBar onto the visible tab
      const el = document.getElementById("syncBar"); if (el) el.scrollIntoView({ block: "nearest" });
      alert("You've been invited to a shared trip — sign in (on Today) to join it.");
    }
  }
});

/* keep the active shared trip subscribed as you switch trips */
window.addEventListener("buddy:tripchange", () => { if (curUser && (S.sharedTrips || []).includes(S.activeTripId)) watch(S.activeTripId); });

/* expose whether a join is pending (app/UI can show a hint to sign in) */
window.BUDDY_SHARE_PENDING = pendingJoin || null;
