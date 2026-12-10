import { getPlayerProfile, submitResponse, updateGameState } from "./state.js";

const MODE_TITLES = {
  buzzer: "Speed Buzzer",
  trivia: "Family Trivia",
  price: "Price Is Right",
  pictionary: "Quick Pictionary"
};

let currentState = null;
let lastRoundId = null;
let lastUnlockedAt = null;
let lastDrawingRoundId = null;
let lastKnownScore = null;
let toastTimer = null;
let hasSubmitted = false;
let submittedSummary = "";
let selectedAvatar = "🎅";
let brushColor = "#1c110c";
let brushSize = 7;
let isCanvasFullscreen = false;
let strokes = [];

const panels = ["lobby", "buzzer", "trivia", "price", "pictionary"];

function vibrate(pattern) {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try { navigator.vibrate(pattern); } catch (_) {}
  }
}

function showScoreToast(gained, newTotal) {
  const toast = document.getElementById("score-toast");
  const ptsWord = gained === 1 ? "Point" : "Points";
  toast.textContent = `🎉 +${gained} ${ptsWord}! You now have ${newTotal} pts`;
  toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add("hidden"), 3200);
}

function setCanvasFullscreen(active) {
  isCanvasFullscreen = active;
  const artistView = document.getElementById("pictionary-artist-view");
  const toggleBtn = document.getElementById("btn-toggle-fullscreen");
  artistView.classList.toggle("fullscreen-studio", active);
  toggleBtn.textContent = active ? "✕ Minimize" : "⛶ Full Screen";
}

export function getSelectedAvatar() {
  return selectedAvatar;
}

function lockInSubmission(heading, previewText) {
  hasSubmitted = true;
  submittedSummary = previewText;
  setCanvasFullscreen(false);
  vibrate(70);
  document.getElementById("sent-heading").textContent = heading;
  document.getElementById("sent-preview").textContent = previewText;
  updatePanelVisibility();
}
export function initGuest() {
  setupCanvas();

  document.getElementById("btn-toggle-fullscreen").addEventListener("click", () => {
    setCanvasFullscreen(!isCanvasFullscreen);
  });

  document.querySelectorAll(".avatar-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".avatar-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      selectedAvatar = btn.dataset.avatar;
    });
  });

  document.getElementById("btn-buzzer").addEventListener("click", async () => {
    if (hasSubmitted || currentState?.locked) return;
    hasSubmitted = true;
    vibrate(120);
    const btn = document.getElementById("btn-buzzer");
    btn.classList.remove("locked");
    btn.classList.add("buzzed");
    btn.textContent = "BUZZED!";
    btn.disabled = true;
    document.getElementById("buzzer-sent-box").classList.remove("hidden");
    setStatus("Buzzed in!");
    await submitResponse(currentState.roundId, "buzzer", { buzzed: true });
  });

  document.getElementById("btn-submit-trivia").addEventListener("click", async () => {
    const val = document.getElementById("input-trivia").value.trim();
    if (!val || hasSubmitted || currentState?.locked) return;
    lockInSubmission("Answer Sent!", val);
    await submitResponse(currentState.roundId, "trivia", { textAnswer: val });
  });

  document.getElementById("btn-submit-price").addEventListener("click", async () => {
    const raw = document.getElementById("input-price").value;
    if (raw === "" || isNaN(Number(raw)) || hasSubmitted || currentState?.locked) return;
    const formatted = `$${Number(raw).toFixed(2)}`;
    lockInSubmission("Price Guess Locked In!", formatted);
    await submitResponse(currentState.roundId, "price", { numericGuess: Number(raw) });
  });

  document.getElementById("btn-submit-sketch").addEventListener("click", async () => {
    if (hasSubmitted || currentState?.locked) return;
    const canvas = document.getElementById("sketch-canvas");
    const drawingData = canvas.toDataURL("image/webp", 0.6);
    lockInSubmission("Drawing Sent!", "Your drawing has been sent to everyone's screens!");
    await updateGameState({ pictionaryDrawing: drawingData });
    await submitResponse(currentState.roundId, "pictionary", { role: "artist", drawingData });
  });

  document.getElementById("btn-submit-pictionary-guess").addEventListener("click", async () => {
    if (!currentState?.pictionaryDrawing) return;
    const val = document.getElementById("input-pictionary-guess").value.trim();
    if (!val || hasSubmitted || currentState?.locked) return;
    lockInSubmission("Guess Locked In!", val);
    await submitResponse(currentState.roundId, "pictionary", { role: "guesser", textAnswer: val });
  });
}
function updatePanelVisibility(autoExpandArtist = false) {
  if (!currentState) return;
  const mode = currentState.mode;
  const showSentCard = hasSubmitted && mode !== "lobby" && mode !== "buzzer";

  document.getElementById("guest-round-banner").classList.toggle("hidden", mode === "lobby");
  document.getElementById("panel-submitted").classList.toggle("hidden", !showSentCard);
  panels.forEach((m) => {
    const hide = showSentCard || m !== mode;
    document.getElementById(`panel-${m}`).classList.toggle("hidden", hide);
  });

  if (mode === "pictionary" && !showSentCard) {
    const { id } = getPlayerProfile();
    const isArtist = Boolean(currentState.pictionaryArtistId && currentState.pictionaryArtistId === id);
    document.getElementById("pictionary-artist-view").classList.toggle("hidden", !isArtist);
    document.getElementById("pictionary-guesser-view").classList.toggle("hidden", isArtist);
    if (isArtist) {
      document.getElementById("artist-secret-prompt").textContent =
        currentState.pictionaryPrompt || "Ask the Host for your word!";
      if (autoExpandArtist) setCanvasFullscreen(true);
    } else {
      setCanvasFullscreen(false);
      const artistInfo = currentState.scores?.[currentState.pictionaryArtistId];
      const artistLabel = artistInfo ? `${artistInfo.avatar || "🎅"} ${artistInfo.name}` : "The Artist";
      const hasDrawing = Boolean(currentState.pictionaryDrawing);

      document.getElementById("guesser-artist-name").textContent = artistLabel;
      document.getElementById("guesser-artist-name-active").textContent = artistLabel;
      document.getElementById("guesser-waiting-box").classList.toggle("hidden", hasDrawing);
      document.getElementById("guesser-active-box").classList.toggle("hidden", !hasDrawing);
      if (hasDrawing) {
        document.getElementById("guesser-sketch-img").src = currentState.pictionaryDrawing;
      }
    }
  } else {
    setCanvasFullscreen(false);
  }
}

export function renderGuestState(state) {
  const prevRoundId = lastRoundId;
  currentState = state;
  updateLiveScoreBar(state.scores || {});

  let autoExpandArtist = false;
  const isNewRound = state.roundId !== lastRoundId;
  if (isNewRound) {
    lastRoundId = state.roundId;
    lastDrawingRoundId = null;
    hasSubmitted = false;
    submittedSummary = "";
    resetInputs();
    autoExpandArtist = state.mode === "pictionary";
    if (prevRoundId !== null && state.mode !== "lobby") {
      vibrate([80, 50, 80]);
    }
  } else if (state.unlockedAt && state.unlockedAt !== lastUnlockedAt && !state.locked) {
    lastUnlockedAt = state.unlockedAt;
    hasSubmitted = false;
    submittedSummary = "";
    resetInputs();
    autoExpandArtist = state.mode === "pictionary";
  }
  if (state.unlockedAt) lastUnlockedAt = state.unlockedAt;

  const { id } = getPlayerProfile();
  if (
    state.mode === "pictionary" &&
    state.pictionaryDrawing &&
    lastDrawingRoundId !== state.roundId &&
    state.pictionaryArtistId !== id
  ) {
    lastDrawingRoundId = state.roundId;
    vibrate([70, 40, 70]);
  }

  const badgeEl = document.getElementById("guest-mode-badge");
  const titleEl = document.getElementById("guest-round-title");
  const rawTitle = (state.roundTitle || "").trim();
  const isGenericTitle = !rawTitle || rawTitle.toLowerCase() === state.mode.toLowerCase();

  badgeEl.textContent = state.mode.toUpperCase();
  badgeEl.classList.toggle("hidden", isGenericTitle);
  titleEl.textContent = isGenericTitle ? (MODE_TITLES[state.mode] || "Christmas Round") : rawTitle;

  updatePanelVisibility(autoExpandArtist);

  const locked = Boolean(state.locked);
  const canGuessPictionary = Boolean(state.pictionaryDrawing) && !locked;
  const buzzerBtn = document.getElementById("btn-buzzer");
  buzzerBtn.disabled = locked || hasSubmitted;
  if (hasSubmitted) {
    buzzerBtn.classList.add("buzzed");
    buzzerBtn.classList.remove("locked");
    buzzerBtn.textContent = "BUZZED!";
  } else if (locked) {
    buzzerBtn.classList.remove("buzzed");
    buzzerBtn.classList.add("locked");
    buzzerBtn.textContent = "🔒 LOCKED";
  } else {
    buzzerBtn.classList.remove("buzzed", "locked");
    buzzerBtn.textContent = "BUZZ!";
  }

  document.getElementById("input-trivia").disabled = locked;
  document.getElementById("btn-submit-trivia").disabled = locked;
  document.getElementById("input-price").disabled = locked;
  document.getElementById("btn-submit-price").disabled = locked;
  document.getElementById("btn-submit-sketch").disabled = locked;
  document.getElementById("input-pictionary-guess").disabled = !canGuessPictionary;
  document.getElementById("btn-submit-pictionary-guess").disabled = !canGuessPictionary;

  if (locked && !hasSubmitted) setStatus("Round locked by Host!");
  else if (!locked && !hasSubmitted) setStatus("");
  else if (hasSubmitted && submittedSummary) setStatus("Submitted ✅");
}
export function updateLiveScoreBar(scoresMap) {
  const { id, name, avatar } = getPlayerProfile();
  const bar = document.getElementById("live-scorebar");
  if (!name) {
    bar.classList.add("hidden");
    return;
  }

  bar.classList.remove("hidden");

  const entries = Object.entries(scoresMap)
    .map(([pid, data]) => ({
      id: pid,
      name: data.name,
      avatar: data.avatar || "🎅",
      score: data.score || 0
    }))
    .sort((a, b) => (b.score - a.score) || a.name.localeCompare(b.name));

  const count = entries.length;
  document.getElementById("lobby-player-count").textContent =
    count === 1 ? "🎄 1 player has joined" : `🎄 ${count} players have joined`;

  const myIndex = entries.findIndex((e) => e.id === id);
  const myScore = myIndex >= 0 ? entries[myIndex].score : 0;
  const myRank = myIndex >= 0 ? myIndex + 1 : entries.length + 1;

  document.getElementById("scorebar-name").textContent = `${avatar} ${name}`;
  document.getElementById("scorebar-rank").textContent = `#${myRank}`;
  document.getElementById("scorebar-points").textContent = `${myScore} ${myScore === 1 ? "PT" : "PTS"}`;

  if (lastKnownScore !== null && myScore > lastKnownScore) {
    const gained = myScore - lastKnownScore;
    vibrate([60, 40, 100]);
    bar.classList.add("pulse");
    setTimeout(() => bar.classList.remove("pulse"), 700);
    showScoreToast(gained, myScore);
  }
  lastKnownScore = myScore;

  const leaderEl = document.getElementById("scorebar-leader");
  if (entries.length > 0 && entries[0].score > 0) {
    leaderEl.textContent = entries[0].id === id
      ? "👑 Leading!"
      : `👑 ${entries[0].avatar} ${entries[0].name} (${entries[0].score})`;
  } else {
    leaderEl.textContent = "";
  }

  const board = document.getElementById("guest-leaderboard");
  if (!entries.length) {
    board.innerHTML = `<p class="muted">Waiting for players to join...</p>`;
    return;
  }
  board.innerHTML = entries.map((p, i) => `
    <div class="score-item ${p.id === id ? "me" : ""}">
      <span><strong>#${i + 1} ${esc(p.avatar)} ${esc(p.name)}</strong></span>
      <span class="gold-text"><strong>${p.score} pts</strong></span>
    </div>
  `).join("");
}

function setStatus(msg) {
  document.getElementById("guest-status-msg").textContent = msg;
}

function resetInputs() {
  const btn = document.getElementById("btn-buzzer");
  btn.classList.remove("buzzed", "locked");
  btn.textContent = "BUZZ!";
  btn.disabled = false;
  document.getElementById("buzzer-sent-box").classList.add("hidden");
  document.getElementById("input-trivia").value = "";
  document.getElementById("input-price").value = "";
  document.getElementById("input-pictionary-guess").value = "";
  clearCanvas();
}

function clearCanvas() {
  strokes = [];
  redrawCanvas();
}

function redrawCanvas() {
  const canvas = document.getElementById("sketch-canvas");
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fdfaf2";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  strokes.forEach((s) => {
    if (!s.points.length) return;
    if (s.points.length === 1) {
      ctx.beginPath();
      ctx.fillStyle = s.color;
      ctx.arc(s.points[0].x, s.points[0].y, s.size / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.beginPath();
    ctx.lineWidth = s.size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = s.color;
    ctx.moveTo(s.points[0].x, s.points[0].y);
    s.points.slice(1).forEach((pt) => ctx.lineTo(pt.x, pt.y));
    ctx.stroke();
  });
}

function setupCanvas() {
  const canvas = document.getElementById("sketch-canvas");
  const ctx = canvas.getContext("2d");
  clearCanvas();
  let currentStroke = null;

  const getPos = (e) => {
    const r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (canvas.width / r.width),
      y: (e.clientY - r.top) * (canvas.height / r.height)
    };
  };

  canvas.addEventListener("pointerdown", (e) => {
    const p = getPos(e);
    currentStroke = { color: brushColor, size: brushSize, points: [p] };
    strokes.push(currentStroke);
    ctx.beginPath();
    ctx.fillStyle = brushColor;
    ctx.arc(p.x, p.y, brushSize / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!currentStroke) return;
    const p = getPos(e);
    currentStroke.points.push(p);
    ctx.lineWidth = currentStroke.size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = currentStroke.color;
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  });
  ["pointerup", "pointercancel"].forEach((ev) =>
    canvas.addEventListener(ev, () => { currentStroke = null; })
  );

  document.querySelectorAll(".swatch").forEach((sw) => {
    sw.addEventListener("click", () => {
      document.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
      sw.classList.add("active");
      brushColor = sw.dataset.color;
    });
  });
  document.querySelectorAll(".size-btn").forEach((sb) => {
    sb.addEventListener("click", () => {
      document.querySelectorAll(".size-btn").forEach((s) => s.classList.remove("active"));
      sb.classList.add("active");
      brushSize = Number(sb.dataset.size) || 7;
    });
  });
  document.getElementById("btn-undo-canvas").addEventListener("click", () => {
    strokes.pop();
    redrawCanvas();
  });
  document.getElementById("btn-clear-canvas").addEventListener("click", clearCanvas);
}

function esc(str) {
  return String(str).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}
