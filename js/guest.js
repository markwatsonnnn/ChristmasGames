import { submitResponse } from "./state.js";

let currentState = null;
let lastRoundId = null;
let hasSubmitted = false;
let brushColor = "#111111";

const panels = ["lobby", "buzzer", "trivia", "price", "pictionary"];

export function initGuest() {
  setupCanvas();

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
  const canvas = document.getElementById("sketch-canvas");
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

function setupCanvas() {
  const canvas = document.getElementById("sketch-canvas");
  const ctx = canvas.getContext("2d");
  clearCanvas();
  let drawing = false;

  const getPos = (e) => {
    const r = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (canvas.width / r.width),
      y: (e.clientY - r.top) * (canvas.height / r.height)
    };
  };

  canvas.addEventListener("pointerdown", (e) => {
    drawing = true;
    const p = getPos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drawing) return;
    const p = getPos(e);
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.strokeStyle = brushColor;
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  });
  ["pointerup", "pointercancel"].forEach((ev) =>
    canvas.addEventListener(ev, () => { drawing = false; })
  );

  document.querySelectorAll(".swatch").forEach((sw) => {
    sw.addEventListener("click", () => {
      document.querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
      sw.classList.add("active");
      brushColor = sw.dataset.color;
    });
  });
  document.getElementById("btn-clear-canvas").addEventListener("click", clearCanvas);
}
