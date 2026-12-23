import { HOST_PIN } from "./firebase-config.js?v=10";
import {
  updateGameState, subscribeHostCollections, unsubscribeHostCollections,
  adjustPlayerScore, syncScoresToGameState, resetAllScores, kickPlayer
} from "./state.js?v=10";

const MODE_LABELS = {
  lobby: "Lobby",
  buzzer: "Buzzer",
  trivia: "Trivia",
  price: "Price Guess",
  pictionary: "Pictionary"
};

let selectedMode = "lobby";
let hasSyncedInitialMode = false;
let liveState = { mode: "lobby", roundId: "init", locked: false, revealed: false };
let players = [];
let submissions = [];
let pendingKickPlayer = null;
let pendingRoundPatch = null;
let soundEnabled = localStorage.getItem("xmas_host_sound") !== "0";
let audioCtx = null;
let seenSubKeys = new Set();
let hostError = "";

function getSubKey(s) {
  return `${s.roundId}:${s.playerId}:${s.role || s.mode || ""}`;
}

function getSubTime(s) {
  return Number(s?.submittedAt?.toMillis?.() ?? s?.clientTime) || 0;
}

function isValidImageUrl(url) {
  return typeof url === "string" && /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(url);
}

function setFormError(msg) {
  const el = document.getElementById("host-form-error");
  el.textContent = msg || "";
  el.classList.toggle("hidden", !msg);
}

function unlockAudio() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    if (!audioCtx) audioCtx = new Ctx();
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  } catch (_) {}
}

function playBellChime() {
  if (!soundEnabled) return;
  try {
    unlockAudio();
    if (!audioCtx) return;
    const trigger = () => {
      const now = audioCtx.currentTime;
      [1318.5, 1975.5].forEach((freq, idx) => {
        const osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
        osc.type = "sine"; osc.frequency.setValueAtTime(freq, now + idx * 0.11);
        gain.gain.setValueAtTime(0.001, now + idx * 0.11);
        gain.gain.exponentialRampToValueAtTime(0.28, now + idx * 0.11 + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.75);
        osc.connect(gain); gain.connect(audioCtx.destination);
        osc.start(now + idx * 0.11); osc.stop(now + idx * 0.11 + 0.8);
      });
    };
    if (audioCtx.state === "suspended") audioCtx.resume().then(trigger).catch(() => {});
    else trigger();
  } catch (_) {}
}

function updateSoundButton() {
  const btn = document.getElementById("btn-toggle-sound");
  if (btn) btn.textContent = soundEnabled ? "🔔 Chime: ON" : "🔕 Chime: OFF";
}

function syncModeButtonsUI() {
  document.querySelectorAll(".mode-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.mode === selectedMode);
  });
}

function buildRoundPayload(mode, title) {
  const payload = {
    mode,
    roundId: "r_" + Date.now(),
    roundTitle: title,
    locked: false,
    revealed: false,
    pictionaryArtistId: null,
    pictionaryPrompt: "",
    pictionaryDrawing: null,
    pictionaryDrawingRoundId: null
  };
  if (mode === "pictionary") {
    payload.pictionaryArtistId = document.getElementById("host-pictionary-artist").value || null;
    payload.pictionaryPrompt = document.getElementById("host-pictionary-prompt").value.trim();
  }
  return payload;
}

async function applyRoundPatch(patch) {
  hostError = "";
  setFormError("");
  const prevState = liveState;
  liveState = { ...liveState, ...patch };
  updateHostControlsVisibility();
  renderFeed();
  try {
    await updateGameState(patch);
    if (patch.mode === "pictionary") {
      document.getElementById("host-pictionary-prompt").value = "";
    }
    return true;
  } catch (err) {
    liveState = prevState;
    hostError = `Could not update round: ${err?.message || err}`;
    updateHostControlsVisibility();
    renderFeed();
    return false;
  }
}

function updateHostControlsVisibility() {
  const isLobbySelected = selectedMode === "lobby";
  const isLiveGame = liveState.mode !== "lobby";

  document.getElementById("host-round-title").classList.toggle("hidden", isLobbySelected);
  document.getElementById("host-pictionary-controls").classList.toggle("hidden", selectedMode !== "pictionary");

  const startBtn = document.getElementById("btn-start-round");
  const nextBtn = document.getElementById("btn-next-question");
  const activeRow = document.getElementById("host-active-controls");
  const revealBtn = document.getElementById("btn-toggle-reveal");

  if (isLobbySelected) {
    startBtn.textContent = isLiveGame ? "Return to Lobby" : "Currently in Lobby";
    startBtn.disabled = !isLiveGame;
    nextBtn.classList.add("hidden");
    activeRow.classList.add("hidden");
  } else {
    startBtn.textContent = isLiveGame && liveState.mode !== selectedMode
      ? `Switch to ${MODE_LABELS[selectedMode]}`
      : "Start Round";
    startBtn.disabled = false;
    const showRoundActions = isLiveGame && liveState.mode === selectedMode;
    nextBtn.classList.toggle("hidden", !showRoundActions);
    activeRow.classList.toggle("hidden", !showRoundActions);
    revealBtn.classList.toggle("hidden", liveState.mode === "buzzer");
  }
}

export function initHost() {
  updateSoundButton();
  document.getElementById("btn-toggle-sound").addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    localStorage.setItem("xmas_host_sound", soundEnabled ? "1" : "0");
    updateSoundButton();
    if (soundEnabled) playBellChime();
  });

  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      unlockAudio();
      setFormError("");
      selectedMode = btn.dataset.mode;
      syncModeButtonsUI();
      updateHostControlsVisibility();
    });
  });

  document.getElementById("btn-start-round").addEventListener("click", () => {
    unlockAudio();
    setFormError("");
    if (selectedMode === "lobby" && liveState.mode === "lobby") return;
    if (selectedMode === "pictionary" && !document.getElementById("host-pictionary-artist").value) {
      setFormError("Choose an Artist before starting Pictionary.");
      return;
    }
    const title = selectedMode === "lobby"
      ? "Lobby"
      : (document.getElementById("host-round-title").value.trim() || MODE_LABELS[selectedMode]);

    pendingRoundPatch = buildRoundPayload(selectedMode, title);
    const fromLabel = MODE_LABELS[liveState.mode] || "Lobby";
    const toLabel = MODE_LABELS[selectedMode];

    document.getElementById("confirm-mode-title").textContent =
      selectedMode === "lobby" ? "Return to Lobby?" : `Start ${toLabel}?`;
    document.getElementById("confirm-mode-msg").textContent =
      selectedMode === "lobby"
        ? `End ${fromLabel} and return all players to the Lobby?`
        : `Switch from ${fromLabel} to ${toLabel}? Any current round responses will be cleared.`;
    document.getElementById("modal-confirm-mode").classList.remove("hidden");
  });

  document.getElementById("btn-cancel-mode").addEventListener("click", () => {
    pendingRoundPatch = null;
    document.getElementById("modal-confirm-mode").classList.add("hidden");
  });

  document.getElementById("btn-confirm-mode").addEventListener("click", async () => {
    unlockAudio();
    document.getElementById("modal-confirm-mode").classList.add("hidden");
    if (!pendingRoundPatch) return;
    const patch = pendingRoundPatch;
    pendingRoundPatch = null;
    await applyRoundPatch(patch);
  });

  document.getElementById("btn-next-question").addEventListener("click", async () => {
    unlockAudio();
    setFormError("");
    if (liveState.mode === "lobby") return;
    if (liveState.mode === "pictionary" && !document.getElementById("host-pictionary-artist").value) {
      setFormError("Choose an Artist for the next Pictionary drawing.");
      return;
    }
    const titleInput = document.getElementById("host-round-title").value.trim();
    const title = titleInput || liveState.roundTitle || MODE_LABELS[liveState.mode];
    const btn = document.getElementById("btn-next-question");
    btn.disabled = true;
    const ok = await applyRoundPatch(buildRoundPayload(liveState.mode, title));
    btn.disabled = false;
    if (ok) {
      btn.textContent = "Cleared!";
      setTimeout(() => { btn.textContent = "Next Question"; }, 850);
    }
  });

  document.getElementById("btn-toggle-lock").addEventListener("click", async () => {
    unlockAudio();
    try { await updateGameState({ locked: !liveState.locked }); }
    catch (err) { hostError = `Lock failed: ${err?.message || err}`; renderFeed(); }
  });

  document.getElementById("btn-toggle-reveal").addEventListener("click", async () => {
    try { await updateGameState({ revealed: !liveState.revealed }); }
    catch (err) { hostError = `Reveal failed: ${err?.message || err}`; renderFeed(); }
  });

  document.getElementById("btn-reset-all-scores").addEventListener("click", () => {
    if (!players.length) return;
    document.getElementById("modal-confirm-reset").classList.remove("hidden");
  });
  document.getElementById("btn-cancel-reset").addEventListener("click", () => {
    document.getElementById("modal-confirm-reset").classList.add("hidden");
  });
  document.getElementById("btn-confirm-reset").addEventListener("click", async () => {
    document.getElementById("modal-confirm-reset").classList.add("hidden");
    if (!players.length) return;
    try { await resetAllScores(players); }
    catch (err) { hostError = `Score reset failed: ${err?.message || err}`; renderFeed(); }
  });

  document.getElementById("btn-cancel-kick").addEventListener("click", () => {
    pendingKickPlayer = null;
    document.getElementById("modal-confirm-kick").classList.add("hidden");
  });
  document.getElementById("btn-confirm-kick").addEventListener("click", async () => {
    document.getElementById("modal-confirm-kick").classList.add("hidden");
    if (!pendingKickPlayer) return;
    const idToKick = pendingKickPlayer.id;
    pendingKickPlayer = null;
    try { await kickPlayer(idToKick); }
    catch (err) { hostError = `Kick failed: ${err?.message || err}`; renderFeed(); }
  });
}

export function verifyPin(pin) { return pin === HOST_PIN; }

export function enterHostMode() {
  let initialSnap = true;
  seenSubKeys.clear();
  subscribeHostCollections(
    (list) => {
      players = list;
      renderScoreboard(); renderActivePlayers(); renderArtistDropdown(); renderFeed();
      syncScoresToGameState(list).catch(() => {});
    },
    (list) => {
      submissions = list; hostError = "";
      if (initialSnap) {
        initialSnap = false;
        list.forEach((s) => seenSubKeys.add(getSubKey(s)));
      } else if (liveState.mode !== "lobby") {
        const newSubs = list.filter((s) => s.roundId === liveState.roundId && !seenSubKeys.has(getSubKey(s)));
        list.forEach((s) => seenSubKeys.add(getSubKey(s)));
        newSubs.forEach((_, idx) => {
          if (idx === 0) playBellChime();
          else setTimeout(playBellChime, idx * 220);
        });
      } else {
        list.forEach((s) => seenSubKeys.add(getSubKey(s)));
      }
      renderFeed();
    },
    (err) => { hostError = `Firestore error: ${err?.message || err}`; renderFeed(); }
  );
}

export function exitHostMode() { unsubscribeHostCollections(); }

export function syncHostGameState(state) {
  liveState = { ...state, mode: state.mode || "lobby", roundId: state.roundId || "init" };
  if (!hasSyncedInitialMode) {
    hasSyncedInitialMode = true;
    selectedMode = liveState.mode;
    syncModeButtonsUI();
    const rawTitle = (liveState.roundTitle || "").trim();
    if (liveState.mode !== "lobby" && rawTitle && rawTitle !== MODE_LABELS[liveState.mode]) {
      document.getElementById("host-round-title").value = rawTitle;
    }
  }
  document.getElementById("btn-toggle-lock").textContent = liveState.locked ? "Unlock" : "Lock";
  document.getElementById("btn-toggle-reveal").textContent = liveState.revealed ? "Hide" : "Reveal";
  updateHostControlsVisibility();
  renderFeed();
}

function renderArtistDropdown() {
  const select = document.getElementById("host-pictionary-artist");
  const prev = select.value;
  const sorted = [...players].sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  select.innerHTML = `<option value="">-- Choose Artist --</option>` + sorted.map((p) =>
    `<option value="${p.id}">${esc(p.avatar || "🎅")} ${esc(p.name)}</option>`
  ).join("");
  if (prev && sorted.some((p) => p.id === prev)) select.value = prev;
  else if (!prev && liveState.mode === "pictionary" && liveState.pictionaryArtistId && sorted.some((p) => p.id === liveState.pictionaryArtistId)) {
    select.value = liveState.pictionaryArtistId;
  }
}

function renderFeed() {
  const feed = document.getElementById("host-feed");
  const waitingBar = document.getElementById("host-waiting-bar");
  const errorBanner = hostError ? `<div class="notice-banner">⚠️ ${esc(hostError)}</div>` : "";
  const roundSubs = submissions.filter((s) => s.roundId === liveState.roundId);
  document.getElementById("host-submission-count").textContent =
    players.length ? `${roundSubs.length} / ${players.length}` : `${roundSubs.length}`;

  if (liveState.mode !== "lobby" && players.length > 0) {
    waitingBar.classList.remove("hidden");
    const answeredIds = new Set(roundSubs.map((s) => s.playerId));
    const waiting = players.filter((p) => !answeredIds.has(p.id));
    if (waiting.length === 0) {
      waitingBar.classList.add("all-in");
      waitingBar.textContent = `✅ All ${players.length} players have responded!`;
    } else {
      waitingBar.classList.remove("all-in");
      const names = waiting.map((p) => {
        const tag = liveState.mode === "pictionary" && p.id === liveState.pictionaryArtistId ? " (🎨 Artist)" : "";
        return `${esc(p.avatar || "🎅")} ${esc(p.name)}${tag}`;
      }).join(", ");
      waitingBar.innerHTML = `⏳ <strong>Waiting on (${waiting.length}):</strong> ${names}`;
    }
  } else {
    waitingBar.classList.add("hidden");
  }

  if (liveState.mode === "buzzer") {
    if (!roundSubs.length) { feed.innerHTML = errorBanner + `<p class="muted">Waiting for the first buzz...</p>`; return; }
    const sorted = [...roundSubs].sort((a, b) => getSubTime(a) - getSubTime(b));
    const first = getSubTime(sorted[0]);
    feed.innerHTML = errorBanner + sorted.map((s, i) => {
      const delta = i === 0 ? "FIRST!" : `+${((getSubTime(s) - first) / 1000).toFixed(2)}s`;
      return `<div class="feed-item ${i === 0 ? "winner" : ""}"><strong>#${i + 1} ${esc(s.playerAvatar || "🎅")} ${esc(s.playerName)}</strong> — <span class="gold-text">${delta}</span></div>`;
    }).join("");
    return;
  }

  if (liveState.mode === "pictionary") {
    const artistSub = roundSubs.find((s) => s.role === "artist" || isValidImageUrl(s.drawingData));
    const stateDrawing = (!liveState.pictionaryDrawingRoundId || liveState.pictionaryDrawingRoundId === liveState.roundId)
      ? liveState.pictionaryDrawing : "";
    const drawingData = isValidImageUrl(artistSub?.drawingData) ? artistSub.drawingData
      : (isValidImageUrl(stateDrawing) ? stateDrawing : "");
    const guesses = roundSubs
      .filter((s) => s.role === "guesser" || (!s.drawingData && typeof s.textAnswer === "string"))
      .sort((a, b) => getSubTime(a) - getSubTime(b));

    let html = errorBanner;
    if (liveState.pictionaryPrompt) {
      html += `<div class="feed-item"><strong>🎨 Secret Prompt:</strong> <span class="gold-text">${esc(liveState.pictionaryPrompt)}</span></div>`;
    }
    if (drawingData) {
      const artistLabel = artistSub ? `${esc(artistSub.playerAvatar || "🎅")} ${esc(artistSub.playerName)}'s` : "Artist's";
      html += `<div class="feed-item"><strong>🎨 ${artistLabel} Drawing (live on players' screens)</strong><img src="${drawingData}" alt="sketch"/></div>`;
    } else {
      html += `<p class="muted">🎨 Waiting for the Artist to finish and send their drawing...</p>`;
    }
    if (drawingData && !guesses.length) html += `<p class="muted">Drawing sent! Waiting for players to lock in their guesses...</p>`;
    else if (guesses.length && !liveState.revealed) html += `<p class="muted">${guesses.length} guess(es) locked in fastest-first. Tap <strong>Reveal</strong> to view them!</p>`;
    else if (guesses.length) {
      const firstT = getSubTime(guesses[0]);
      html += guesses.map((g, i) => {
        const delta = i === 0 ? "1st" : `+${((getSubTime(g) - firstT) / 1000).toFixed(2)}s`;
        return `<div class="feed-item"><strong>#${i + 1} (${delta}) ${esc(g.playerAvatar || "🎅")} ${esc(g.playerName)}:</strong> ${esc(g.textAnswer || "")}</div>`;
      }).join("");
    }
    feed.innerHTML = html;
    return;
  }

  if (!roundSubs.length) { feed.innerHTML = errorBanner + `<p class="muted">No submissions yet for this round.</p>`; return; }
  if (!liveState.revealed) { feed.innerHTML = errorBanner + `<p class="muted">${roundSubs.length} locked in. Tap <strong>Reveal</strong> to show answers!</p>`; return; }

  if (liveState.mode === "trivia") {
    feed.innerHTML = errorBanner + roundSubs.map((s) =>
      `<div class="feed-item"><strong>${esc(s.playerAvatar || "🎅")} ${esc(s.playerName)}:</strong> ${esc(s.textAnswer || "")}</div>`
    ).join("");
  } else if (liveState.mode === "price") {
    const sorted = [...roundSubs].sort((a, b) => Number(a.numericGuess) - Number(b.numericGuess));
    feed.innerHTML = errorBanner + sorted.map((s) =>
      `<div class="feed-item"><strong>${esc(s.playerAvatar || "🎅")} ${esc(s.playerName)}:</strong> £${Number(s.numericGuess).toFixed(2)}</div>`
    ).join("");
  }
}

function renderScoreboard() {
  const board = document.getElementById("host-scoreboard");
  if (!players.length) { board.innerHTML = `<p class="muted">No players have joined yet.</p>`; return; }
  const sorted = [...players].sort((a, b) => ((b.score || 0) - (a.score || 0)) || (a.name || "").localeCompare(b.name || ""));
  board.innerHTML = sorted.map((p) => `
    <div class="score-item">
      <span><strong>${esc(p.avatar || "🎅")} ${esc(p.name)}</strong>: <span class="gold-text">${p.score || 0} pts</span></span>
      <div class="score-actions">
        <button class="btn-small" data-id="${p.id}" data-delta="-1">-1</button>
        <button class="btn-small" data-id="${p.id}" data-delta="1">+1</button>
        <button class="btn-small" data-id="${p.id}" data-delta="5">+5</button>
      </div>
    </div>
  `).join("");
  board.querySelectorAll("button").forEach((btn) => btn.addEventListener("click", () => {
    adjustPlayerScore(btn.dataset.id, Number(btn.dataset.delta)).catch((err) => {
      hostError = `Score update failed: ${err?.message || err}`; renderFeed();
    });
  }));
}

function renderActivePlayers() {
  const listEl = document.getElementById("host-active-players");
  document.getElementById("host-player-count").textContent = players.length;
  if (!players.length) { listEl.innerHTML = `<p class="muted">Waiting for guests to join...</p>`; return; }
  const sorted = [...players].sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  listEl.innerHTML = sorted.map((p) => `
    <div class="score-item">
      <span><strong>${esc(p.avatar || "🎅")} ${esc(p.name)}</strong></span>
      <button class="btn-ghost danger-ghost" data-kick-id="${p.id}" data-kick-name="${esc(p.name)}">Kick</button>
    </div>
  `).join("");
  listEl.querySelectorAll("[data-kick-id]").forEach((btn) => btn.addEventListener("click", () => {
    pendingKickPlayer = { id: btn.dataset.kickId, name: btn.dataset.kickName };
    document.getElementById("kick-player-name").textContent = btn.dataset.kickName;
    document.getElementById("modal-confirm-kick").classList.remove("hidden");
  }));
}

function esc(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
