import { db } from "./firebase-config.js?v=8";
import {
  doc, collection, getDoc, setDoc, updateDoc, deleteDoc, deleteField,
  onSnapshot, serverTimestamp, increment
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

const ID_KEY = "xmas_player_id";
const NAME_KEY = "xmas_player_name";
const AVATAR_KEY = "xmas_player_avatar";
const JOINED_AT_KEY = "xmas_joined_at";

export function getPlayerProfile() {
  let id = localStorage.getItem(ID_KEY);
  if (!id) {
    id = "p_" + Math.random().toString(36).slice(2, 10);
    localStorage.setItem(ID_KEY, id);
  }
  return {
    id,
    name: localStorage.getItem(NAME_KEY) || "",
    avatar: localStorage.getItem(AVATAR_KEY) || "🎅",
    joinedAt: Number(localStorage.getItem(JOINED_AT_KEY) || 0)
  };
}

export function clearPlayerProfile() {
  localStorage.removeItem(NAME_KEY);
  localStorage.removeItem(AVATAR_KEY);
  localStorage.removeItem(JOINED_AT_KEY);
}

export async function registerPlayer(name, avatar = "🎅") {
  const clean = name.trim().slice(0, 24);
  localStorage.setItem(NAME_KEY, clean);
  localStorage.setItem(AVATAR_KEY, avatar);
  localStorage.setItem(JOINED_AT_KEY, String(Date.now()));
  const { id } = getPlayerProfile();
  const ref = doc(db, "players", id);
  const snap = await getDoc(ref);
  const existingScore = snap.exists() && typeof snap.data().score === "number" ? snap.data().score : 0;

  await setDoc(ref, {
    name: clean,
    avatar,
    score: existingScore,
    updatedAt: serverTimestamp()
  }, { merge: true });

  await setDoc(doc(db, "game", "currentState"), {
    scores: { [id]: { name: clean, avatar, score: existingScore } },
    kicked: { [id]: deleteField() }
  }, { merge: true });

  return { id, name: clean, avatar, score: existingScore };
}
export function subscribeGameState(callback, onError) {
  return onSnapshot(
    doc(db, "game", "currentState"),
    (snap) => {
      callback(snap.exists() ? snap.data() : {
        mode: "lobby",
        roundId: "init",
        roundTitle: "Waiting for Host...",
        locked: false,
        revealed: false,
        scores: {},
        kicked: {}
      });
    },
    (err) => { if (onError) onError(err); }
  );
}

export async function submitResponse(roundId, mode, payload) {
  const { id, name, avatar } = getPlayerProfile();
  await setDoc(doc(db, "submissions", id), {
    playerId: id,
    playerName: name,
    playerAvatar: avatar,
    roundId,
    mode,
    clientTime: Date.now(),
    submittedAt: serverTimestamp(),
    ...payload
  });
}

export async function updateGameState(patch) {
  await setDoc(doc(db, "game", "currentState"), {
    ...patch,
    updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function syncScoresToGameState(players) {
  const scores = {};
  players.forEach((p) => {
    scores[p.id] = { name: p.name, avatar: p.avatar || "🎅", score: p.score || 0 };
  });
  await updateDoc(doc(db, "game", "currentState"), { scores }).catch(async () => {
    await setDoc(doc(db, "game", "currentState"), { scores }, { merge: true });
  });
}

let unsubPlayers = null;
let unsubSubs = null;

export function subscribeHostCollections(onPlayers, onSubmissions, onError) {
  unsubscribeHostCollections();
  unsubPlayers = onSnapshot(
    collection(db, "players"),
    (snap) => onPlayers(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
    (err) => { if (onError) onError(err); }
  );
  unsubSubs = onSnapshot(
    collection(db, "submissions"),
    (snap) => onSubmissions(snap.docs.map((d) => d.data())),
    (err) => { if (onError) onError(err); }
  );
}

export function unsubscribeHostCollections() {
  if (unsubPlayers) { unsubPlayers(); unsubPlayers = null; }
  if (unsubSubs) { unsubSubs(); unsubSubs = null; }
}

export async function adjustPlayerScore(playerId, delta) {
  await updateDoc(doc(db, "players", playerId), {
    score: increment(delta),
    updatedAt: serverTimestamp()
  });
}

export async function resetAllScores(players) {
  await Promise.all(players.map((p) =>
    updateDoc(doc(db, "players", p.id), { score: 0, updatedAt: serverTimestamp() })
  ));
}

export async function kickPlayer(playerId) {
  await deleteDoc(doc(db, "players", playerId));
  await deleteDoc(doc(db, "submissions", playerId));
  await setDoc(doc(db, "game", "currentState"), {
    scores: { [playerId]: deleteField() },
    kicked: { [playerId]: Date.now() }
  }, { merge: true });
}
