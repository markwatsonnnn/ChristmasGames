import { db } from "./firebase-config.js";
import {
  doc, collection, setDoc, updateDoc, deleteDoc,
  onSnapshot, serverTimestamp, increment
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

const ID_KEY = "xmas_player_id";
const NAME_KEY = "xmas_player_name";

export function getPlayerProfile() {
  let id = localStorage.getItem(ID_KEY);
  if (!id) {
    id = "p_" + Math.random().toString(36).slice(2, 10);
    localStorage.setItem(ID_KEY, id);
  }
  return { id, name: localStorage.getItem(NAME_KEY) || "" };
}

export async function registerPlayer(name) {
  const clean = name.trim().slice(0, 24);
  localStorage.setItem(NAME_KEY, clean);
  const { id } = getPlayerProfile();
  await setDoc(doc(db, "players", id), {
    name: clean,
    score: 0,
    updatedAt: serverTimestamp()
  }, { merge: true });
  return { id, name: clean };
}

export function subscribeGameState(callback) {
  return onSnapshot(doc(db, "game", "currentState"), (snap) => {
    callback(snap.exists() ? snap.data() : {
      mode: "lobby",
      roundId: "init",
      roundTitle: "Waiting for Host...",
      locked: false,
      revealed: false
    });
  });
}

export async function submitResponse(roundId, mode, payload) {
  const { id, name } = getPlayerProfile();
  await setDoc(doc(db, "submissions", id), {
    playerId: id,
    playerName: name,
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

let unsubPlayers = null;
let unsubSubs = null;

export function subscribeHostCollections(onPlayers, onSubmissions) {
  unsubscribeHostCollections();
  unsubPlayers = onSnapshot(collection(db, "players"), (snap) => {
    onPlayers(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
  });
  unsubSubs = onSnapshot(collection(db, "submissions"), (snap) => {
    onSubmissions(snap.docs.map((d) => d.data()));
  });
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

export async function removePlayer(playerId) {
  await deleteDoc(doc(db, "players", playerId));
  await deleteDoc(doc(db, "submissions", playerId));
}
