import { getPlayerProfile, clearPlayerProfile, registerPlayer, subscribeGameState } from "./state.js?v=9";
import { initGuest, renderGuestState, updateLiveScoreBar, getSelectedAvatar } from "./guest.js?v=9";
import { initHost, verifyPin, enterHostMode, exitHostMode, syncHostGameState } from "./host.js?v=9";

let isHost = sessionStorage.getItem("xmas_is_host") === "1";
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
  if (!name) return;
  document.getElementById("join-notice").classList.add("hidden");
  await registerPlayer(name, getSelectedAvatar());
  updateLiveScoreBar(latestScores);
  showView("view-guest");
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
    const kickedAt = state.kicked?.[current.id];
    if (current.name && kickedAt && kickedAt > current.joinedAt) {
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
