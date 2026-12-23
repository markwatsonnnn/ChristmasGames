import { getPlayerProfile, clearPlayerProfile, registerPlayer, subscribeGameState } from "./state.js?v=10";
import { initGuest, renderGuestState, updateLiveScoreBar, getSelectedAvatar } from "./guest.js?v=10";
import { initHost, verifyPin, enterHostMode, exitHostMode, syncHostGameState } from "./host.js?v=10";

let isHost = sessionStorage.getItem("xmas_is_host") === "1";
let isJoining = false;
let latestScores = {};

function showView(view) {
  ["view-join", "view-guest", "view-host"].forEach((id) => {
    document.getElementById(id).classList.toggle("hidden", id !== view);
  });
}

function setHostActive(active) {
  isHost = active;
  sessionStorage.setItem("xmas_is_host", active ? "1" : "0");
  document.getElementById("btn-host-toggle").textContent = active ? "Exit Host" : "Host";
  if (active) {
    enterHostMode();
    showView("view-host");
  } else {
    exitHostMode();
    const { name } = getPlayerProfile();
    showView(name ? "view-guest" : "view-join");
  }
}

initGuest();
initHost();

const profile = getPlayerProfile();
if (profile.name) updateLiveScoreBar(latestScores);
if (isHost) setHostActive(true);
else showView(profile.name ? "view-guest" : "view-join");

document.getElementById("btn-join").addEventListener("click", async () => {
  const name = document.getElementById("input-player-name").value.trim();
  const btn = document.getElementById("btn-join");
  const errEl = document.getElementById("join-error");
  if (!name || isJoining) return;
  isJoining = true;
  errEl.classList.add("hidden");
  btn.disabled = true;
  btn.textContent = "Joining...";
  try {
    document.getElementById("join-notice").classList.add("hidden");
    await registerPlayer(name, getSelectedAvatar());
    updateLiveScoreBar(latestScores);
    showView("view-guest");
  } catch (err) {
    errEl.textContent = `Could not join: ${err?.message || "check connection"}`;
    errEl.classList.remove("hidden");
  } finally {
    isJoining = false;
    btn.disabled = false;
    btn.textContent = "Enter the Parlor";
  }
});

document.getElementById("btn-host-toggle").addEventListener("click", () => {
  if (isHost) { setHostActive(false); return; }
  document.getElementById("pin-error").classList.add("hidden");
  document.getElementById("input-pin").value = "";
  document.getElementById("modal-pin").classList.remove("hidden");
});
document.getElementById("btn-close-pin").addEventListener("click", () => {
  document.getElementById("modal-pin").classList.add("hidden");
});
document.getElementById("btn-unlock-host").addEventListener("click", () => {
  const pin = document.getElementById("input-pin").value.trim();
  if (verifyPin(pin)) {
    document.getElementById("modal-pin").classList.add("hidden");
    setHostActive(true);
  } else {
    document.getElementById("pin-error").classList.remove("hidden");
  }
});

subscribeGameState(
  (state) => {
    const current = getPlayerProfile();
    if (!isJoining && current.name && state.kicked?.[current.id] === true) {
      clearPlayerProfile();
      document.getElementById("live-scorebar").classList.add("hidden");
      document.getElementById("input-player-name").value = "";
      document.getElementById("join-notice").classList.remove("hidden");
      if (!isHost) showView("view-join");
    }
    latestScores = state.scores || {};
    renderGuestState(state);
    syncHostGameState(state);
  },
  (err) => {
    const el = document.getElementById("guest-status-msg");
    if (el) el.textContent = `Connection issue: ${err?.message || err}`;
  }
);
