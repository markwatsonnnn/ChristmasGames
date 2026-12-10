import { HOST_PIN } from "./firebase-config.js";
import {
  updateGameState, subscribeHostCollections, unsubscribeHostCollections,
  adjustPlayerScore, removePlayer, syncScoresToGameState, resetAllScores
} from "./state.js";

let selectedMode = "lobby";
let liveState = { mode: "lobby", roundId: "init", locked: false, revealed: false };
let players = [];
let submissions = [];

export function initHost() {
  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".mode-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      selectedMode = btn.dataset.mode;
      document.getElementById("host-price-controls").classList.toggle("hidden", selectedMode !== "price");
    });
  });

  document.getElementById("btn-start-round").addEventListener("click", async () => {
    const title = document.getElementById("host-round-title").value.trim() || selectedMode.toUpperCase();
    await updateGameState({
      mode: selectedMode,
      roundId: "r_" + Date.now(),
      roundTitle: title,
      locked: false,
      revealed: false,
      actualPrice: null,
      withoutGoingOver: false
    });
  });

  document.getElementById("btn-toggle-lock").addEventListener("click", async () => {
    await updateGameState({ locked: !liveState.locked });
  });

  document.getElementById("btn-toggle-reveal").addEventListener("click", async () => {
    await updateGameState({ revealed: !liveState.revealed });
  });

  document.getElementById("btn-calc-price").addEventListener("click", async () => {
    const val = Number(document.getElementById("host-actual-price").value);
    if (isNaN(val)) return;
    await updateGameState({
      actualPrice: val,
      withoutGoingOver: document.getElementById("host-under-only").checked,
      revealed: true,
      locked: true
    });
  });

  document.getElementById("btn-reset-all-scores").addEventListener("click", async () => {
    if (!players.length) return;
    if (confirm("Reset ALL players' cumulative scores back to 0?")) {
      await resetAllScores(players);
    }
  });
}

export function verifyPin(pin) {
  return pin === HOST_PIN;
}

export function enterHostMode() {
  subscribeHostCollections(
    (list) => {
      players = list;
      renderScoreboard();
      syncScoresToGameState(list);
    },
    (list) => {
      submissions = list;
      renderFeed();
    }
  );
}

export function exitHostMode() {
  unsubscribeHostCollections();
}

export function syncHostGameState(state) {
  liveState = state;
  document.getElementById("btn-toggle-lock").textContent = state.locked ? "Unlock" : "Lock";
  document.getElementById("btn-toggle-reveal").textContent = state.revealed ? "Hide" : "Reveal";
  renderFeed();
}
function awardBtn(playerId) {
  return `<button class="btn-small btn-award" data-award="${playerId}">+1 pt</button>`;
}

function wireAwardButtons(container) {
  container.querySelectorAll("[data-award]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await adjustPlayerScore(btn.dataset.award, 1);
      btn.textContent = "Added!";
      setTimeout(() => { btn.textContent = "+1 pt"; }, 900);
    });
  });
}

function renderFeed() {
  const feed = document.getElementById("host-feed");
  const roundSubs = submissions.filter((s) => s.roundId === liveState.roundId);
  document.getElementById("host-submission-count").textContent = roundSubs.length;

  if (!roundSubs.length) {
    feed.innerHTML = `<p class="muted">No submissions yet for this round.</p>`;
    return;
  }

  if (liveState.mode === "buzzer") {
    const sorted = [...roundSubs].sort((a, b) => {
      const ta = a.submittedAt?.toMillis?.() ?? a.clientTime;
      const tb = b.submittedAt?.toMillis?.() ?? b.clientTime;
      return ta - tb;
    });
    const first = sorted[0].submittedAt?.toMillis?.() ?? sorted[0].clientTime;
    feed.innerHTML = sorted.map((s, i) => {
      const t = s.submittedAt?.toMillis?.() ?? s.clientTime;
      const delta = i === 0 ? "FIRST!" : `+${((t - first) / 1000).toFixed(2)}s`;
      return `<div class="feed-item ${i === 0 ? "winner" : ""}">
        <div class="feed-top">
          <span><strong>#${i + 1} ${esc(s.playerName)}</strong> — <span class="gold-text">${delta}</span></span>
          ${awardBtn(s.playerId)}
        </div>
      </div>`;
    }).join("");
    wireAwardButtons(feed);
    return;
  }

  if (!liveState.revealed) {
    feed.innerHTML = `<p class="muted">${roundSubs.length} locked in. Tap <strong>Reveal</strong> to show answers!</p>`;
    return;
  }

  if (liveState.mode === "trivia") {
    feed.innerHTML = roundSubs.map((s) => `
      <div class="feed-item">
        <div class="feed-top">
          <span><strong>${esc(s.playerName)}:</strong> ${esc(s.textAnswer || "")}</span>
          ${awardBtn(s.playerId)}
        </div>
      </div>
    `).join("");
  } else if (liveState.mode === "price") {
    const target = liveState.actualPrice;
    const underOnly = liveState.withoutGoingOver;
    let bestDiff = Infinity;
    let winnerId = null;
    if (typeof target === "number") {
      roundSubs.forEach((s) => {
        if (underOnly && s.numericGuess > target) return;
        const diff = Math.abs(target - s.numericGuess);
        if (diff < bestDiff) { bestDiff = diff; winnerId = s.playerId; }
      });
    }
    feed.innerHTML = roundSubs.map((s) => `
      <div class="feed-item ${s.playerId === winnerId ? "winner" : ""}">
        <div class="feed-top">
          <span><strong>${esc(s.playerName)}:</strong> $${Number(s.numericGuess).toFixed(2)}</span>
          ${awardBtn(s.playerId)}
        </div>
      </div>
    `).join("");
  } else if (liveState.mode === "pictionary") {
    feed.innerHTML = roundSubs.map((s) => `
      <div class="feed-item">
        <div class="feed-top">
          <strong>${esc(s.playerName)}</strong>
          ${awardBtn(s.playerId)}
        </div>
        <img src="${s.drawingData}" alt="sketch"/>
      </div>
    `).join("");
  }
  wireAwardButtons(feed);
}

function renderScoreboard() {
  const board = document.getElementById("host-scoreboard");
  const sorted = [...players].sort((a, b) => (b.score || 0) - (a.score || 0));
  board.innerHTML = sorted.map((p) => `
    <div class="score-item">
      <span><strong>${esc(p.name)}</strong>: <span class="gold-text">${p.score || 0} pts</span></span>
      <div class="score-actions">
        <button class="btn-small" data-id="${p.id}" data-delta="-1">-1</button>
        <button class="btn-small" data-id="${p.id}" data-delta="1">+1</button>
        <button class="btn-small" data-id="${p.id}" data-del="1">✕</button>
      </div>
    </div>
  `).join("");

  board.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.del) removePlayer(btn.dataset.id);
      else adjustPlayerScore(btn.dataset.id, Number(btn.dataset.delta));
    });
  });
}

function esc(str) {
  return String(str).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}
