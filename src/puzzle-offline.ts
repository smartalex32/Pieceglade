import { starter, type Artwork } from "./catalogue";
import { grownUpGate } from "./grown-up-gate";
import {
  changeDownload,
  pictureDownload,
  refreshCollections,
} from "./offline-collections";
import { isPhotoId } from "./photo-puzzles";

const trash =
  '<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';

/** Offline status and actions for the one picture in an open puzzle dialog. */
export function mountPuzzleOffline(
  dialog: HTMLDialogElement,
  next: Element,
  art: Artwork,
  deletePhoto?: () => void,
) {
  const panel = document.createElement("div");
  panel.className = "puzzle-offline";
  panel.tabIndex = -1;
  // The live region stays in place so changes are announced. It has no status
  // role, which belongs to the dialog's piece-size summary.
  panel.innerHTML = '<p class="puzzle-offline-state" aria-live="polite"></p>';
  const state = panel.querySelector("p")!;
  const controls = document.createElement("div");
  panel.append(controls);
  next.before(panel);
  const custom = isPhotoId(art.id);
  let checked = false;
  let rendered = "";

  const button = (action: string, content: string, extra = "") =>
    `<button type="button" class="secondary" data-offline="${action}" ${extra}>${content}</button>`;
  const remove = (label: string, disabled = false) =>
    button(
      "remove",
      trash,
      `aria-label="${label}" title="${label}" ${disabled ? "disabled" : ""}`,
    );

  function view(): {
    text: string;
    actions?: string;
    alert?: string;
  } {
    if (art.id === starter.id) return { text: "Built in · always on device" };
    if (custom)
      return {
        text: "On this device",
        actions: deletePhoto && remove(`Delete photo puzzle: ${art.title}`),
      };
    const { status, removeFailed } = pictureDownload(art);
    if (!status)
      return {
        text: checked
          ? "Offline download isn’t available right now."
          : "Checking this device…",
      };
    const { state, target } = status;
    const ready = status.pictures.includes(art.src);
    const incomplete = status.incomplete.includes(art.src);
    const mine = !target || target === art.src;
    if (state === "removing" && mine) return { text: "Removing…" };
    if (state === "downloading" && target === art.src)
      return {
        text: "Downloading…",
        actions: `<progress aria-label="${art.title} download progress"></progress>${button("remove", "Cancel", `aria-label="Cancel and remove ${art.title}"`)}`,
      };
    const busy = state === "downloading" || state === "removing";
    const label = `Remove downloaded ${art.title}`;
    const alert = removeFailed
      ? "Couldn’t remove this download. Try again."
      : "";
    if (ready)
      return { text: "Downloaded", actions: remove(label, busy), alert };
    if (busy && !target)
      return { text: "Downloading with its collection…", alert };
    const download = button(
      "download",
      incomplete ? "Retry download" : "Download for offline",
      busy || !navigator.onLine ? "disabled" : "",
    );
    return {
      text: busy
        ? "Another download is in progress."
        : incomplete
          ? "Download incomplete"
          : navigator.onLine
            ? "Not downloaded"
            : "Not downloaded · needs a connection",
      actions: download + (incomplete ? remove(label, busy) : ""),
      alert:
        alert ||
        (incomplete && !busy
          ? "Download did not finish. Check your connection or free up space, then try again."
          : ""),
    };
  }

  function render() {
    const { text, actions = "", alert = "" } = view();
    if (state.textContent !== text) state.textContent = text;
    const html = `${actions}${alert ? `<p role="alert">${alert}</p>` : ""}`;
    if (html === rendered) return;
    const focused = controls.contains(document.activeElement);
    controls.innerHTML = rendered = html;
    if (focused)
      (panel.querySelector<HTMLElement>("button:enabled") ?? panel).focus({
        preventScroll: true,
      });
  }

  panel.addEventListener("click", async (event) => {
    const clicked = (event.target as Element).closest<HTMLElement>(
      "[data-offline]",
    );
    const action = clicked?.dataset.offline;
    if (!action) return;
    // WebKit leaves a tapped button unfocused, so a closing dialog can't return.
    clicked.focus({ preventScroll: true });
    if (custom) return deletePhoto?.();
    const { id, status } = pictureDownload(art);
    // Removing a finished download takes the same check as Offline collections.
    if (
      action === "remove" &&
      status?.pictures.includes(art.src) &&
      (await grownUpGate("offline")) === undefined
    )
      return;
    if (!dialog.isConnected) return;
    void changeDownload(
      id,
      action === "download" ? "download" : "remove",
      art.src,
    );
  });

  render();
  if (custom || art.id === starter.id) return;
  const events = ["offline-collections-change", "online", "offline"];
  events.forEach((name) => window.addEventListener(name, render));
  dialog.addEventListener(
    "close",
    () => events.forEach((name) => window.removeEventListener(name, render)),
    { once: true },
  );
  void refreshCollections().then(() => {
    checked = true;
    render();
  });
}
