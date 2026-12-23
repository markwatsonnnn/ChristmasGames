import { db } from "./firebase-config.js?v=11";
import {
  doc, collection, getDoc, setDoc, updateDoc, deleteDoc, deleteField,
  writeBatch, onSnapshot, serverTimestamp, increment
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

const ID_KEY = "xmas_player_id";
const NAME_KEY = "xmas_player_name";
const AVATAR_KEY = "xmas_player_avatar";

const DEFAULT_STATE = {
  mode: "lobby",
  roundId: "init",
  roundTitle: "Lobby",
  locked: false,
  revealed: false,
  scores: {},
  kicked: {}
};

export function getPlayerProfile() {
  let id = localStorage.getItem(ID_KEY);
  if (!id) {
    id = "p_" + Math.random().toString(36).slice(2, 10);
    localStorage.setItem(ID_KEY, id);
  }
  return {
    id,
    name: localStorage.getItem(NAME_KEY) || "",
    avatar: localStorage.getItem(AVATAR_KEY) || "🎅"
  };
}

export function clearPlayerProfile() {
  localStorage.removeItem(NAME_KEY);
  localStorage.removeItem(AVATAR_KEY);
}

export async function registerPlayer(name, avatar = "🎅") {
  const clean = name.trim().slice(0, 24);
  const { id } = getPlayerProfile();
  const ref = doc(db, "players", id);
  const stateRef = doc(db, "game", "currentState");
  const [snap, stateSnap] = await Promise.all([getDoc(ref), getDoc(stateRef)]);
  const existingScore = snap.exists() && typeof snap.data().score === "number" ? snap.data().score : 0;
  const existingState = stateSnap.exists() ? stateSnap.data() : {};

  await setDoc(ref, {
    name: clean, avatar, score: existingScore, updatedAt: serverTimestamp()
  }, { merge: true });

  const statePatch = {
    scores: { [id]: { name: clean, avatar, score: existingScore } },
    kicked: { [id]: deleteField() }
  };
  if (!existingState.mode || !existingState.roundId) {
    Object.assign(statePatch, {
      mode: "lobby", roundId: "init", roundTitle: "Lobby", locked: false, revealed: false
    });
  }
  await setDoc(stateRef, statePatch, { merge: true });

  localStorage.setItem(NAME_KEY, clean);
  localStorage.setItem(AVATAR_KEY, avatar);
  return { id, name: clean, avatar, score: existingScore };
}

export function subscribeGameState(callback, onError) {
  return onSnapshot(
    doc(db, "game", "currentState"),
    (snap) => {
      const data = snap.exists() ? snap.data() : {};
      callback({
        ...DEFAULT_STATE,
        ...data,
        mode: data.mode || "lobby",
        roundId: data.roundId || "init",
        scores: data.scores || {},
        kicked: data.kicked || {}
      });
    },
    (err) => { if (onError) onError(err); }
  );
}

export async function submitResponse(roundId, mode, payload) {
  const { id, name, avatar } = getPlayerProfile();
  await setDoc(doc(db, "submissions", id), {
    playerId: id, playerName: name, playerAvatar: avatar,
    roundId, mode, clientTime: Date.now(), submittedAt: serverTimestamp(),
    ...payload
  });
}

export async function submitPictionaryDrawing(roundId, drawingData) {
  const { id, name, avatar } = getPlayerProfile();
  const batch = writeBatch(db);
  batch.set(doc(db, "game", "currentState"), {
    pictionaryDrawing: drawingData,
    pictionaryDrawingRoundId: roundId,
    updatedAt: serverTimestamp()
  }, { merge: true });
  batch.set(doc(db, "submissions", id), {
    playerId: id, playerName: name, playerAvatar: avatar,
    roundId, mode: "pictionary", role: "artist", drawingData,
    clientTime: Date.now(), submittedAt: serverTimestamp()
  });
  await batch.commit();
}

export async function updateGameState(patch) {
  await setDoc(doc(db, "game", "currentState"), {
    ...patch, updatedAt: serverTimestamp()
  }, { merge: true });
}

export async function syncScoresToGameState(players) {
  const scores = {};
  players.forEach((p) => {
    scores[p.id] = { name: p.name, avatar: p.avatar || "🎅", score: p.score || 0 };
  });
  const ref = doc(db, "game", "currentState");
  await updateDoc(ref, { scores }).catch(async () => {
    await setDoc(ref, { ...DEFAULT_STATE, scores }, { merge: true });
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
    score: increment(delta), updatedAt: serverTimestamp()
  });
}

export async function resetAllScores(players) {
  await Promise.all(players.map((p) =>
    updateDoc(doc(db, "players", p.id), { score: 0, updatedAt: serverTimestamp() })
  ));
}

export async function kickPlayer(playerId) {
  const batch = writeBatch(db);
  batch.delete(doc(db, "players", playerId));
  batch.delete(doc(db, "submissions", playerId));
  batch.set(doc(db, "game", "currentState"), {
    scores: { [playerId]: deleteField() },
    kicked: { [playerId]: true }
  }, { merge: true });
  await batch.commit();
}
