import { offlineRegistration } from "./app-update";
import "./offline-help.css";

let offlineStatus =
  "Open Pieceglade online once to prepare Dino Valley for offline play.";

function showOfflineStatus(message: string) {
  offlineStatus = message;
  const status = document.querySelector(".offline-status");
  if (status) status.textContent = message;
}

let activeCheck: { controller: ServiceWorker; cancel: () => void } | undefined;

function checkOfflineShell() {
  const controller = navigator.serviceWorker?.controller;
  if (!controller || activeCheck?.controller === controller) return;
  activeCheck?.cancel();
  showOfflineStatus("Checking Dino Valley for offline play…");
  const channel = new MessageChannel();
  const settle = (ready: boolean) => {
    cancel();
    showOfflineStatus(
      ready
        ? "Dino Valley is ready to play offline on this browser."
        : "Offline setup did not finish. Reopen Pieceglade when you’re online to try again.",
    );
  };
  const timeout = window.setTimeout(() => settle(false), 10_000);
  function cancel() {
    window.clearTimeout(timeout);
    channel.port1.close();
    activeCheck = undefined;
  }
  activeCheck = { controller, cancel };
  channel.port1.onmessage = ({ data }) => settle(data === true);
  try {
    controller.postMessage("prepare-offline", [channel.port2]);
  } catch {
    settle(false);
  }
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener(
    "controllerchange",
    checkOfflineShell,
  );
  window.addEventListener("online", checkOfflineShell);
  if (navigator.serviceWorker.controller) checkOfflineShell();
  else showOfflineStatus("Preparing Dino Valley for offline play…");
  void offlineRegistration
    ?.then((registration) => {
      const installing = registration.installing;
      installing?.addEventListener("statechange", () => {
        if (
          installing.state === "redundant" &&
          !navigator.serviceWorker.controller
        )
          showOfflineStatus(
            "Offline setup did not finish. Reopen Pieceglade when you’re online to try again.",
          );
      });
    })
    .catch(() => {
      if (!navigator.serviceWorker.controller)
        showOfflineStatus(
          "Offline setup is unavailable. Reopen Pieceglade when you’re online to try again.",
        );
    });
}

export function addOfflineHelp(home: HTMLElement, empty: boolean) {
  const help = document.createElement("div");
  help.className = "offline-help";
  help.innerHTML = `
    ${
      empty
        ? `<section class="offline-recovery" aria-labelledby="offline-recovery-title">
      <h2 id="offline-recovery-title">No Guest table saved in this browser</h2>
      <p>If you’ve played here before, the browser may have cleared its website data. Keep any backup file somewhere safe. Backup restore is unavailable in this build.</p>
    </section>`
        : ""
    }
    <button class="offline-help-trigger" type="button">Home Screen &amp; storage help</button>
    <dialog class="offline-help-dialog" aria-labelledby="offline-help-title">
      <form method="dialog">
        <div class="offline-help-heading">
          <img src="/icons/pieceglade-180.png" alt="" width="44" height="44" />
          <h2 id="offline-help-title" tabindex="-1" autofocus>Add to your Home Screen</h2>
        </div>
        <p>In Safari on iPad or iPhone:</p>
        <ol class="offline-help-steps">
          <li>Tap Share</li>
          <li>Tap Add to Home Screen</li>
        </ol>
        <p>In other browsers, look for Install or Add to Home Screen in the menu.</p>
        <p class="offline-status" role="status"></p>
        <h3>Storage and backup recovery</h3>
        <p>Your Guest table stays on this device. The browser can clear website data, even for an installed app. If you have a backup file, keep a copy outside the browser. Backup import and export are unavailable in this build.</p>
        <button class="secondary">Done</button>
      </form>
    </dialog>`;
  help.querySelector(".offline-status")!.textContent = offlineStatus;
  home.append(help);
  const trigger = help.querySelector("button")!;
  trigger.addEventListener("click", () => {
    checkOfflineShell();
    trigger.focus();
    help.querySelector("dialog")!.showModal();
  });
}
