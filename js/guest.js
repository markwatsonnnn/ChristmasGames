import { getPlayerProfile, submitResponse } from "./state.js";

let currentState = null;
let lastRoundId = null;
let lastKnownScore = null;
let hasSubmitted = false;
let selectedAvatar = "🎅";
let brushColor = "#1c110c";
let strokes = [];

const panels = ["lobby", "buzzer", "trivia", "price", "pictionary"];

export function getSelectedAvatar() {
  return selectedAvatar;
}

export function initGuest() {
  setupCanvas();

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
    const btn = document.getElementById("btn-buzzer");
    btn.classList.add("buzzed");
    btn.textContent = "BUZZED!";
    btn.disabled = true;
    setStatus("Buzzed in! Waiting on Host...");
    await submitResponse(currentState.roundId, "buzzer", { buzzed: true });
  });

  document.getElementById("btn-submit-trivia").addEventListener("click", async () => {
    const val = document.getElementById("input-trivia").value.trim();
    if (!val || currentState?.locked) return;
    hasSubmitted = true;
    setStatus("Answer locked in!");
    await submitResponse(currentState.roundId, "trivia", { textAnswer: val });
  });

  document.getElementById("btn-submit-price").addEventListener("click", async () => {
    const raw = document.getElementById("input-price").value;
    if (raw === "" || isNaN(Number(raw)) || currentState?.locked) return;
    hasSubmitted = true;
    setStatus(`Guess $${Number(raw).toFixed(2)} submitted!`);
    await submitResponse(currentState.roundId, "price", { numericGuess: Number(raw) });
  });

  document.getElementById("btn-submit-sketch").addEventListener("click", async () => {
    if (currentState?.locked) return;
    const canvas = document.getElementById("sketch-canvas");
    const drawingData = canvas.toDataURL("image/webp", 0.6);
    hasSubmitted = true;
    setStatus("Drawing sent to Host!");
    await submitResponse(currentState.roundId, "pictionary", { drawingData });
  });
}
export function renderGuestState(state) {
  currentState = state;
  updateLiveScoreBar(state.scores || {});

  const isNewRound = state.roundId !== lastRoundId;
  if (isNewRound) {
    lastRoundId = state.roundId;
    hasSubmitted = false;
    resetInputs();
  }

  document.getElementById("guest-mode-badge").textContent = state.mode.toUpperCase();
  document.getElementById("guest-round-title").textContent = state.roundTitle || "Christmas Round";

  panels.forEach((m) => {
    document.getElementById(`panel-${m}`).classList.toggle("hidden", m !== state.mode);
  });

  const locked = Boolean(state.locked);
  document.getElementById("btn-buzzer").disabled = locked || hasSubmitted;
  document.getElementById("input-trivia").disabled = locked;
  document.getElementById("btn-submit-trivia").disabled = locked;
  document.getElementById("input-price").disabled = locked;
  document.getElementById("btn-submit-price").disabled = locked;
  document.getElementById("btn-submit-sketch").disabled = locked;

  if (locked && !hasSubmitted) setStatus("Round locked by Host!");
  else if (!locked && !hasSubmitted) setStatus("");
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

  const myIndex = entries.findIndex((e) => e.id === id);
  const myScore = myIndex >= 0 ? entries[myIndex].score : 0;
  const myRank = myIndex >= 0 ? myIndex + 1 : entries.length + 1;

  document.getElementById("scorebar-name").textContent = `${avatar} ${name}`;
  document.getElementById("scorebar-rank").textContent = `#${myRank}`;
  document.getElementById("scorebar-points").textContent = `${myScore} ${myScore === 1 ? "PT" : "PTS"}`;

  if (lastKnownScore !== null && myScore > lastKnownScore) {
    bar.classList.add("pulse");
    setTimeout(() => bar.classList.remove("pulse"), 700);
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
  btn.classList.remove("buzzed");
  btn.textContent = "BUZZ!";
  btn.disabled = false;
  document.getElementById("input-trivia").value = "";
  document.getElementById("input-price").value = "";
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
    if (s.points.length < 2) return;
    ctx.beginPath();
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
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
    currentStroke = { color: brushColor, points: [p] };
    strokes.push(currentStroke);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!currentStroke) return;
    const p = getPos(e);
    currentStroke.points.push(p);
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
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
