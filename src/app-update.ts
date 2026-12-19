import { hasPlayLock, releasePlayLock, updateLock } from "./update-lock";
import { snapshotForUpdate } from "./update-storage";
import "./app-update.css";

const workers = navigator.serviceWorker;
let registration: ServiceWorkerRegistration | undefined;
let waiting: ServiceWorker | null = null;
let handover: ServiceWorker | null = null;
let reloadStarted = false;
let applying = false;
let message = "";
let view:
  | {
      home: HTMLElement;
      save: () => Promise<boolean>;
      safe: () => boolean;
    }
  | undefined;

function refresh() {
  const next = registration?.waiting ?? null;
  if (next !== waiting) message = "";
  waiting = next;
  render();
}

export function showUpdateOnHome(
  home: HTMLElement,
  save: () => Promise<boolean>,
  safe: () => boolean,
) {
  view = { home, save, safe };
  if (safe() && reloadAfterHandover()) return;
  render();
}

function render() {
  const home = view?.home;
  if (!home?.isConnected) return;
  const existing = home.querySelector(".app-update");
  if (!waiting || !workers?.controller) {
    existing?.remove();
    return;
  }
  const banner = existing ?? document.createElement("section");
  if (!existing) {
    banner.className = "app-update";
    banner.setAttribute("aria-label", "App update");
    banner.innerHTML = `<p role="status"></p>
      <button type="button" class="primary">Update now</button>`;
    banner
      .querySelector("button")!
      .addEventListener("click", () => void apply());
    home.prepend(banner);
  }
  const button = banner.querySelector("button")!;
  button.hidden = !navigator.locks;
  button.setAttribute("aria-disabled", String(applying));
  if (!existing) {
    requestAnimationFrame(render);
    return;
  }
  banner.querySelector("p")!.textContent =
    message ||
    (navigator.locks
      ? "New pictures and fixes are ready. Your saved puzzles get a safety copy on this device before updating."
      : "New pictures and fixes are ready. After saving, close Pieceglade in every tab or window, then reopen it to update.");
}

async function apply() {
  const current = view;
  const candidate = waiting;
  if (applying || !current?.home.isConnected || !candidate || !navigator.locks)
    return;
  const focusedButton = current.home.querySelector<HTMLButtonElement>(
    ".app-update button:focus",
  );
  let safetyCopyReady = false;
  applying = true;
  message = "Saving before the update…";
  render();
  try {
    if (!(await current.save())) {
      message =
        "Your latest moves still need to be saved. Try Update now again when storage is available.";
      return;
    }
    if (!current.home.isConnected || !current.safe()) return;
    await releasePlayLock();
    await navigator.locks.request(
      updateLock,
      { ifAvailable: true },
      async (lock) => {
        if (!lock || !current.home.isConnected || !current.safe()) {
          message =
            "Finish saving and return to Home in other Pieceglade tabs, then try again.";
          return;
        }
        const app = current.home.closest<HTMLElement>("#app")!;
        app.inert = true;
        try {
          await snapshotForUpdate();
          safetyCopyReady = true;
          if (registration?.waiting !== candidate)
            throw new Error("The waiting worker changed");
          message = "Opening the update…";
          render();
          await activate(candidate);
        } finally {
          if (!reloadStarted) app.inert = false;
        }
      },
    );
  } catch {
    message = safetyCopyReady
      ? "The update is still waiting. Try again, or close Pieceglade in every tab and reopen it after saving."
      : "Pieceglade couldn’t prepare the update. Your saved puzzles are still on this device. Try Update now again.";
  } finally {
    applying = false;
    render();
    if (focusedButton?.isConnected && document.activeElement === document.body)
      focusedButton.focus();
  }
}

function activate(candidate: ServiceWorker) {
  return new Promise<never>((_resolve, reject) => {
    const channel = new MessageChannel();
    const timeout = window.setTimeout(failed, 12_000);
    function stop() {
      clearTimeout(timeout);
      channel.port1.close();
      workers.removeEventListener("controllerchange", changed);
    }
    function failed() {
      stop();
      reject(new Error("Update could not activate safely"));
    }
    function changed() {
      // Keep the exclusive lock until navigation destroys the page.
      if (reloadStarted) stop();
      else failed();
    }
    workers.addEventListener("controllerchange", changed);
    channel.port1.onmessage = ({ data }) => {
      if (data !== true) failed();
    };
    try {
      candidate.postMessage("apply-pieceglade-update", [channel.port2]);
    } catch {
      failed();
    }
  });
}

function reloadAfterHandover() {
  if (
    !handover ||
    workers.controller !== handover ||
    hasPlayLock() ||
    reloadStarted
  )
    return false;
  reloadStarted = true;
  document.querySelector<HTMLElement>("#app")!.inert = true;
  location.reload();
  return true;
}

export const offlineRegistration =
  import.meta.env.PROD && workers ? workers.register("/sw.js") : undefined;

if (workers) {
  workers.addEventListener("message", ({ data, source, ports }) => {
    if (data !== "ready-for-pieceglade-update" || !ports[0]) return;
    if (
      source !== registration?.waiting ||
      !navigator.locks ||
      !workers.controller ||
      !view?.home.isConnected ||
      !view.safe() ||
      hasPlayLock()
    ) {
      ports[0].postMessage(false);
      return;
    }
    handover = source as ServiceWorker;
    ports[0].postMessage(true);
  });
  workers.addEventListener("controllerchange", () => {
    if (!reloadAfterHandover()) refresh();
  });
  void offlineRegistration
    ?.then((registered) => {
      registration = registered;
      refresh();
      registered.installing?.addEventListener("statechange", refresh);
      registered.addEventListener("updatefound", () => {
        registered.installing?.addEventListener("statechange", refresh);
        refresh();
      });
      function check() {
        refresh();
        if (!document.hidden) void registered.update().catch(() => {});
      }
      window.addEventListener("pageshow", check);
      window.addEventListener("online", check);
      document.addEventListener("visibilitychange", check);
    })
    .catch(() => {});
}
