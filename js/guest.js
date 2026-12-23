import { getPlayerProfile, submitResponse, submitPictionaryDrawing } from "./state.js?v=10";

const MODE_TITLES = {
  buzzer: "Speed Buzzer",
  trivia: "Family Trivia",
  price: "Price Is Right",
  pictionary: "Quick Pictionary"
};
const SUB_KEY = "xmas_last_sub";

let currentState = null, lastRoundId = null;
let lastDrawingRoundId = null, lastKnownScore = null, toastTimer = null;
let hasSubmitted = false, submittedSummary = "", selectedAvatar = "🎅";
let brushColor = "#1c110c", brushSize = 7, isCanvasFullscreen = false, strokes = [];
const panels = ["lobby", "buzzer", "trivia", "price", "pictionary"];

function vibrate(pattern) {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try { navigator.vibrate(pattern); } catch (_) {}
  }
}

function getRoundDrawing(state) {
  const url = state?.pictionaryDrawing || "";
  if (!/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(url)) return "";
  if (state.pictionaryDrawingRoundId && state.pictionaryDrawingRoundId !== state.roundId) return "";
  return url;
}

function saveSubmission(roundId, heading, preview) {
  const { name } = getPlayerProfile();
  try { localStorage.setItem(SUB_KEY, JSON.stringify({ roundId, name, heading, preview })); } catch (_) {}
}

function loadSubmission(roundId) {
  try {
    const raw = localStorage.getItem(SUB_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (data.roundId === roundId && data.name === getPlayerProfile().name) return data;
  } catch (_) {}
  return null;
}

function clearSubmission() {
  try { localStorage.removeItem(SUB_KEY); } catch (_) {}
}

function showScoreToast(gained, newTotal) {
  const toast = document.getElementById("score-toast");
  toast.textContent = `🎉 +${gained} ${gained === 1 ? "Point" : "Points"}! You now have ${newTotal} pts`;
  toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add("hidden"), 3200);
}

function setCanvasFullscreen(active) {
  isCanvasFullscreen = active;
  document.body.classList.toggle("studio-open", active);
  document.getElementById("pictionary-artist-view").classList.toggle("fullscreen-studio", active);
  document.getElementById("btn-toggle-fullscreen").textContent = active ? "✕ Minimize" : "⛶ Full Screen";
}

function setArtistError(msg) {
  const el = document.getElementById("artist-send-error");
  el.textContent = msg || "";
  el.classList.toggle("hidden", !msg);
}

export function getSelectedAvatar() { return selectedAvatar; }

function lockInSubmission(heading, previewText) {
  hasSubmitted = true;
  submittedSummary = previewText;
  saveSubmission(currentState.roundId, heading, previewText);
  setCanvasFullscreen(false);
  setArtistError("");
  vibrate(70);
  document.getElementById("sent-heading").textContent = heading;
  document.getElementById("sent-preview").textContent = previewText;
  updatePanelVisibility();
}

function rollbackSubmission(msg) {
  hasSubmitted = false;
  submittedSummary = "";
  clearSubmission();
  if (currentState) renderGuestState(currentState);
  setStatus(msg || "Could not send — tap again!");
}

export function initGuest() {
  setupCanvas();
  document.getElementById("btn-toggle-fullscreen").addEventListener("click", () => setCanvasFullscreen(!isCanvasFullscreen));
  document.querySelectorAll(".avatar-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".avatar-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      selectedAvatar = btn.dataset.avatar;
    });
  });

  document.getElementById("btn-buzzer").addEventListener("click", async () => {
    if (hasSubmitted || currentState?.locked || !currentState?.roundId) return;
    hasSubmitted = true;
    submittedSummary = "BUZZED!";
    saveSubmission(currentState.roundId, "Buzzed in!", "BUZZED!");
    vibrate(120);
    renderGuestState(currentState);
    try {
      await submitResponse(currentState.roundId, "buzzer", { buzzed: true });
    } catch (err) {
      rollbackSubmission(`Buzz failed: ${err?.message || "tap again!"}`);
    }
  });

  document.getElementById("btn-submit-trivia").addEventListener("click", async () => {
    const val = document.getElementById("input-trivia").value.trim();
    if (!val || hasSubmitted || currentState?.locked) return;
    lockInSubmission("Answer Sent!", val);
    try { await submitResponse(currentState.roundId, "trivia", { textAnswer: val }); }
    catch (err) { rollbackSubmission(`Answer failed: ${err?.message || "tap again!"}`); }
  });

  document.getElementById("btn-submit-price").addEventListener("click", async () => {
    const raw = document.getElementById("input-price").value;
    if (raw === "" || isNaN(Number(raw)) || hasSubmitted || currentState?.locked) return;
    lockInSubmission("Price Guess Locked In!", `£${Number(raw).toFixed(2)}`);
    try { await submitResponse(currentState.roundId, "price", { numericGuess: Number(raw) }); }
    catch (err) { rollbackSubmission(`Guess failed: ${err?.message || "tap again!"}`); }
  });

  document.getElementById("btn-submit-sketch").addEventListener("click", async () => {
    if (hasSubmitted || currentState?.locked) return;
    if (!strokes.length) { setArtistError("Draw something before sending!"); return; }
    const btn = document.getElementById("btn-submit-sketch");
    btn.disabled = true;
    btn.textContent = "Sending...";
    setArtistError("");
    try {
      const drawingData = document.getElementById("sketch-canvas").toDataURL("image/jpeg", 0.7);
      await submitPictionaryDrawing(currentState.roundId, drawingData);
      lockInSubmission("Drawing Sent!", "Your drawing has been sent to everyone's screens!");
    } catch (err) {
      setArtistError(`Could not send: ${err?.message || "check connection and try again."}`);
    } finally {
      btn.textContent = "Send Drawing to Host";
      btn.disabled = Boolean(currentState?.locked) || hasSubmitted;
    }
  });

  document.getElementById("btn-submit-pictionary-guess").addEventListener("click", async () => {
    if (!getRoundDrawing(currentState)) return;
    const val = document.getElementById("input-pictionary-guess").value.trim();
    if (!val || hasSubmitted || currentState?.locked) return;
    lockInSubmission("Guess Locked In!", val);
    try { await submitResponse(currentState.roundId, "pictionary", { role: "guesser", textAnswer: val }); }
    catch (err) { rollbackSubmission(`Guess failed: ${err?.message || "tap again!"}`); }
  });
}

function updatePanelVisibility(autoExpandArtist = false) {
  if (!currentState) return;
  const mode = currentState.mode || "lobby";
  const showSentCard = hasSubmitted && mode !== "lobby" && mode !== "buzzer";
  document.getElementById("guest-round-banner").classList.toggle("hidden", mode === "lobby");
  document.getElementById("panel-submitted").classList.toggle("hidden", !showSentCard);
  panels.forEach((m) => document.getElementById(`panel-${m}`).classList.toggle("hidden", showSentCard || m !== mode));

  if (mode === "pictionary" && !showSentCard) {
    const { id } = getPlayerProfile();
    const isArtist = Boolean(currentState.pictionaryArtistId && currentState.pictionaryArtistId === id);
    document.getElementById("pictionary-artist-view").classList.toggle("hidden", !isArtist);
    document.getElementById("pictionary-guesser-view").classList.toggle("hidden", isArtist);
    if (isArtist) {
      document.getElementById("artist-secret-prompt").textContent = currentState.pictionaryPrompt || "Ask the Host for your word!";
      if (autoExpandArtist) setCanvasFullscreen(true);
    } else {
      setCanvasFullscreen(false);
      const info = currentState.scores?.[currentState.pictionaryArtistId];
      const label = info ? `${info.avatar || "🎅"} ${info.name}` : "The Artist";
      const drawing = getRoundDrawing(currentState);
      document.getElementById("guesser-artist-name").textContent = label;
      document.getElementById("guesser-artist-name-active").textContent = label;
      document.getElementById("guesser-waiting-box").classList.toggle("hidden", Boolean(drawing));
      document.getElementById("guesser-active-box").classList.toggle("hidden", !drawing);
      if (drawing) document.getElementById("guesser-sketch-img").src = drawing;
    }
  } else {
    setCanvasFullscreen(false);
  }
}

export function renderGuestState(state) {
  const mode = state.mode || "lobby";
  const roundId = state.roundId || "init";
  const prevRoundId = lastRoundId;
  currentState = { ...state, mode, roundId };
  updateLiveScoreBar(currentState.scores || {});
  let autoExpandArtist = false;

  if (roundId !== lastRoundId) {
    lastRoundId = roundId;
    lastDrawingRoundId = null;
    resetInputs();
    const saved = loadSubmission(roundId);
    if (saved) {
      hasSubmitted = true;
      submittedSummary = saved.preview;
      if (mode !== "lobby" && mode !== "buzzer") {
        document.getElementById("sent-heading").textContent = saved.heading;
        document.getElementById("sent-preview").textContent = saved.preview;
      }
    } else {
      hasSubmitted = false;
      submittedSummary = "";
      autoExpandArtist = mode === "pictionary";
      if (prevRoundId !== null && mode !== "lobby") vibrate([80, 50, 80]);
    }
  }

  const { id } = getPlayerProfile();
  const drawing = getRoundDrawing(currentState);
  if (mode === "pictionary" && drawing && lastDrawingRoundId !== roundId && currentState.pictionaryArtistId !== id) {
    lastDrawingRoundId = roundId;
    if (!hasSubmitted) vibrate([70, 40, 70]);
  }

  const badgeEl = document.getElementById("guest-mode-badge");
  const titleEl = document.getElementById("guest-round-title");
  const rawTitle = (currentState.roundTitle || "").trim();
  const isGeneric = !rawTitle || rawTitle.toLowerCase() === mode.toLowerCase();
  badgeEl.textContent = mode.toUpperCase();
  badgeEl.classList.toggle("hidden", isGeneric);
  titleEl.textContent = isGeneric ? (MODE_TITLES[mode] || "Christmas Round") : rawTitle;
  updatePanelVisibility(autoExpandArtist);

  const locked = Boolean(currentState.locked);
  const canGuess = Boolean(drawing) && !locked;
  const buzzerBtn = document.getElementById("btn-buzzer");
  buzzerBtn.disabled = locked || hasSubmitted;
  document.getElementById("buzzer-sent-box").classList.toggle("hidden", !hasSubmitted);
  if (hasSubmitted) {
    buzzerBtn.classList.add("buzzed"); buzzerBtn.classList.remove("locked"); buzzerBtn.textContent = "BUZZED!";
  } else if (locked) {
    buzzerBtn.classList.remove("buzzed"); buzzerBtn.classList.add("locked"); buzzerBtn.textContent = "🔒 LOCKED";
  } else {
    buzzerBtn.classList.remove("buzzed", "locked"); buzzerBtn.textContent = "BUZZ!";
  }

  document.getElementById("input-trivia").disabled = locked;
  document.getElementById("btn-submit-trivia").disabled = locked;
  document.getElementById("input-price").disabled = locked;
  document.getElementById("btn-submit-price").disabled = locked;
  document.getElementById("btn-submit-sketch").disabled = locked || hasSubmitted;
  document.getElementById("input-pictionary-guess").disabled = !canGuess;
  document.getElementById("btn-submit-pictionary-guess").disabled = !canGuess;

  if (locked && !hasSubmitted) setStatus("Round locked by Host!");
  else if (!locked && !hasSubmitted) setStatus("");
  else if (hasSubmitted && submittedSummary) setStatus(mode === "buzzer" ? "Buzzed in!" : "Submitted ✅");
}

export function updateLiveScoreBar(scoresMap) {
  const { id, name, avatar } = getPlayerProfile();
  const bar = document.getElementById("live-scorebar");
  if (!name) { bar.classList.add("hidden"); lastKnownScore = null; return; }
  bar.classList.remove("hidden");

  const entries = Object.entries(scoresMap)
    .map(([pid, d]) => ({ id: pid, name: d.name, avatar: d.avatar || "🎅", score: d.score || 0 }))
    .sort((a, b) => (b.score - a.score) || a.name.localeCompare(b.name));
  const c = entries.length;
  document.getElementById("lobby-player-count").textContent = c === 1 ? "🎄 1 player has joined" : `🎄 ${c} players have joined`;

  const idx = entries.findIndex((e) => e.id === id);
  const myScore = idx >= 0 ? entries[idx].score : 0;
  document.getElementById("scorebar-name").textContent = `${avatar} ${name}`;
  document.getElementById("scorebar-rank").textContent = `#${idx >= 0 ? idx + 1 : entries.length + 1}`;
  document.getElementById("scorebar-points").textContent = `${myScore} ${myScore === 1 ? "PT" : "PTS"}`;
  if (lastKnownScore !== null && myScore > lastKnownScore) {
    vibrate(150); bar.classList.add("pulse");
    setTimeout(() => bar.classList.remove("pulse"), 700);
    showScoreToast(myScore - lastKnownScore, myScore);
  }
  if (idx >= 0) lastKnownScore = myScore;
  document.getElementById("scorebar-leader").textContent =
    entries.length > 0 && entries[0].score > 0
      ? (entries[0].id === id ? "👑 Leading!" : `👑 ${entries[0].avatar} ${entries[0].name} (${entries[0].score})`)
      : "";
  const board = document.getElementById("guest-leaderboard");
  board.innerHTML = entries.length
    ? entries.map((p, i) => `<div class="score-item ${p.id === id ? "me" : ""}"><span><strong>#${i + 1} ${esc(p.avatar)} ${esc(p.name)}</strong></span><span class="gold-text"><strong>${p.score} pts</strong></span></div>`).join("")
    : `<p class="muted">Waiting for players to join...</p>`;
}

function setStatus(msg) { document.getElementById("guest-status-msg").textContent = msg; }

function resetInputs() {
  const btn = document.getElementById("btn-buzzer");
  btn.classList.remove("buzzed", "locked"); btn.textContent = "BUZZ!"; btn.disabled = false;
  document.getElementById("buzzer-sent-box").classList.add("hidden");
  document.getElementById("input-trivia").value = "";
  document.getElementById("input-price").value = "";
  document.getElementById("input-pictionary-guess").value = "";
  setArtistError(""); clearCanvas();
}
function clearCanvas() { strokes = []; redrawCanvas(); }

function redrawCanvas() {
  const canvas = document.getElementById("sketch-canvas"), ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fdfaf2"; ctx.fillRect(0, 0, canvas.width, canvas.height);
  strokes.forEach((s) => {
    if (!s.points.length) return;
    if (s.points.length === 1) {
      ctx.beginPath(); ctx.fillStyle = s.color;
      ctx.arc(s.points[0].x, s.points[0].y, s.size / 2, 0, Math.PI * 2); ctx.fill(); return;
    }
    ctx.beginPath(); ctx.lineWidth = s.size; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = s.color;
    ctx.moveTo(s.points[0].x, s.points[0].y);
    s.points.slice(1).forEach((pt) => ctx.lineTo(pt.x, pt.y)); ctx.stroke();
  });
}

function setupCanvas() {
  const canvas = document.getElementById("sketch-canvas"), ctx = canvas.getContext("2d");
  clearCanvas();
  let currentStroke = null;
  const getPos = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (canvas.width / r.width), y: (e.clientY - r.top) * (canvas.height / r.height) };
  };
  canvas.addEventListener("pointerdown", (e) => {
    try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    const p = getPos(e);
    currentStroke = { color: brushColor, size: brushSize, points: [p] };
    strokes.push(currentStroke); setArtistError("");
    ctx.beginPath(); ctx.fillStyle = brushColor; ctx.arc(p.x, p.y, brushSize / 2, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(p.x, p.y);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!currentStroke) return;
    const p = getPos(e); currentStroke.points.push(p);
    ctx.lineWidth = currentStroke.size; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = currentStroke.color;
    ctx.lineTo(p.x, p.y); ctx.stroke();
  });
  const endStroke = () => { currentStroke = null; };
  ["pointerup", "pointercancel"].forEach((ev) => window.addEventListener(ev, endStroke));
  document.querySelectorAll(".swatch").forEach((sw) => sw.addEventListener("click", () => {
    document.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
    sw.classList.add("active"); brushColor = sw.dataset.color;
  }));
  document.querySelectorAll(".size-btn").forEach((sb) => sb.addEventListener("click", () => {
    document.querySelectorAll(".size-btn").forEach((s) => s.classList.remove("active"));
    sb.classList.add("active"); brushSize = Number(sb.dataset.size) || 7;
  }));
  document.getElementById("btn-undo-canvas").addEventListener("click", () => { strokes.pop(); redrawCanvas(); });
  document.getElementById("btn-clear-canvas").addEventListener("click", clearCanvas);
}

function esc(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
