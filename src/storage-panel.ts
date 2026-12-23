import { confirmAction } from "./confirm-dialog";
import { confirmProfileDeletion } from "./profile-deletion";
import { mountBackupRestore } from "./backup-restore";
import { findArtwork } from "./catalogue";
import { backupStatus } from "./backup";
import { openBackupPreview } from "./backup-preview";
import {
  backupUndoAvailable,
  erasePlayerJournal,
  readStorageUsage,
  removeStorageAttempt,
  TableConflict,
  undoBackupMerge,
} from "./guest-save";
import { grownUpGate } from "./grown-up-gate";
import {
  cachedCollections,
  changeDownload,
  refreshCollections,
  sizeText,
} from "./offline-collections";
import "./storage-panel.css";

type Owner = Awaited<ReturnType<typeof readStorageUsage>>[number];
type Board = Owner["boards"][number];

export async function openStoragePanel(
  protects: (owner: Owner, board: Board) => boolean,
  changed: (owner: string | null, attempt: string) => Promise<void>,
  retry: () => Promise<void>,
  canRestore: () => boolean,
  restored: () => void,
  journalChanged: (owner: string | null) => Promise<void>,
  canErase: (owner: string | null) => boolean,
  current: string | null,
  // The Journal's Privacy tab starts straight at one of the delete actions.
  erasing?: "timing" | "journal",
) {
  if (document.querySelector("dialog[open]")) return;
  const pin = await grownUpGate("storage");
  if (pin === undefined || document.querySelector("dialog[open]")) return;
  const pinRevision = pin;
  const dialog = document.createElement("dialog");
  dialog.className = "storage-panel storage-manager";
  dialog.setAttribute("aria-labelledby", "storage-title");
  const opener = document.activeElement;
  dialog.innerHTML = `
    <header class="storage-header">
      <h2 id="storage-title" tabindex="-1">Storage and backup</h2>
      <button type="button" class="secondary storage-done">Lock and go back</button>
    </header>
    <p class="storage-status" role="status">Checking storage…</p>
    <button type="button" class="secondary storage-undo" hidden>Undo</button>
    <div class="storage-grid">
      <section class="storage-card storage-saved-card" aria-labelledby="storage-saved-title">
        <h3 id="storage-saved-title">Saved on this device</h3>
        <div class="storage-summary">
          <p class="storage-totals"></p>
          <p class="storage-estimate"></p>
        </div>
        <ul class="storage-players" id="storage-players"></ul>
        <div class="storage-list-actions">
          <button type="button" class="secondary storage-all" aria-controls="storage-players" aria-expanded="false" hidden>View all players</button>
          <button type="button" class="secondary storage-details" data-manage="device">Storage details</button>
        </div>
      </section>
      <section class="storage-card storage-backup-card" aria-labelledby="storage-backup-title">
        <h3 id="storage-backup-title">Back up</h3>
        <p>Browsers can remove data. Keep a copy elsewhere.</p>
        <p class="backup-status" role="status">Checking backup status…</p>
        <button type="button" class="secondary open-backup" disabled>Make a backup file</button>
      </section>
      <section class="storage-card storage-restore-card" aria-labelledby="storage-restore-title">
        <div class="storage-restore-intro">
          <h3 id="storage-restore-title">Restore from a backup</h3>
          <p>Checked first. Nothing changes until you confirm.</p>
        </div>
        <div class="storage-restore"></div>
        <button type="button" class="secondary undo-restore" hidden>Undo last backup restore</button>
      </section>
    </div>
    <section class="storage-detail">
      <div class="storage-detail-heading">
        <button type="button" class="secondary storage-back">Back</button>
        <h3 tabindex="-1"></h3>
      </div>
      <div class="storage-items"></div>
    </section>`;
  const title = dialog.querySelector<HTMLElement>("h2")!;
  const items = dialog.querySelector<HTMLElement>(".storage-items")!;
  const players = dialog.querySelector<HTMLElement>(".storage-players")!;
  const heading = dialog.querySelector<HTMLElement>(".storage-detail h3")!;
  const status = dialog.querySelector<HTMLElement>(".storage-status")!;
  const undo = dialog.querySelector<HTMLButtonElement>(".storage-undo")!;
  const backup = dialog.querySelector<HTMLButtonElement>(".open-backup")!;
  const lastBackup = dialog.querySelector<HTMLElement>(".backup-status")!;
  const restoreHost = dialog.querySelector<HTMLElement>(".storage-restore")!;
  const undoRestore = dialog.querySelector<HTMLButtonElement>(".undo-restore")!;
  let undoRestoreId: string | undefined;
  let restore: ReturnType<typeof mountBackupRestore>;
  let finished = false;
  // The owner id, "guest" or "pictures" while its saved data is on screen.
  let view: string | undefined;
  function afterRestore() {
    finished = true;
    dialog.close();
    restored();
  }
  dialog.querySelector<HTMLElement>(".storage-details")!.onclick = () =>
    showView("device");
  const all = dialog.querySelector<HTMLButtonElement>(".storage-all")!;
  // A large household starts short, so the overview needs no scrolling.
  function showPlayers(expanded: boolean) {
    all.setAttribute("aria-expanded", String(expanded));
    all.textContent = expanded ? "Show fewer" : "View all players";
    for (const item of players.querySelectorAll<HTMLElement>("[data-extra]"))
      item.hidden = !expanded;
  }
  all.onclick = () => showPlayers(all.getAttribute("aria-expanded") !== "true");
  function resetRestore() {
    dialog.classList.remove("restoring");
    const root = document.createElement("div");
    restoreHost.replaceChildren(root);
    restore = mountBackupRestore(dialog, root, pinRevision, canRestore, () => {
      if (restore.saved()) return afterRestore();
      resetRestore();
      restoreHost.querySelector("input")!.focus();
    });
    root.querySelector("input")!.addEventListener("change", () => {
      dialog.classList.add("restoring");
    });
  }
  function showView(next: string | undefined) {
    const previous = view;
    view = next;
    void run(async () => {}).then(() => {
      if (view) heading.focus();
      else
        dialog
          .querySelector<HTMLElement>(`[data-manage="${previous}"]`)
          ?.focus();
    });
  }
  dialog
    .querySelector(".storage-back")!
    .addEventListener("click", () => showView(undefined));
  undoRestore.addEventListener("click", async () => {
    const id = undoRestoreId;
    if (busy || restore.busy() || !id || !canRestore()) return;
    const confirmed = await confirmAction(
      {
        title: "Undo the last backup restore?",
        message: "Saved data goes back to how it was before the restore.",
        action: "Undo restore",
      },
      undoRestore,
    );
    if (!confirmed || busy || restore.busy() || !canRestore()) return;
    busy = true;
    try {
      await undoBackupMerge(pinRevision, id);
      afterRestore();
    } catch {
      status.textContent =
        "The undo copy expired or saved data changed after the restore.";
    } finally {
      busy = false;
    }
  });
  let expiration: number | undefined;
  let busy = false;
  let refreshId = 0;
  dialog.querySelector(".storage-done")!.addEventListener("click", () => {
    if (!busy && !restore.busy()) dialog.close();
  });
  dialog.addEventListener("cancel", (event) => {
    if (busy || restore.busy()) event.preventDefault();
  });
  dialog.addEventListener(
    "close",
    () => {
      window.clearTimeout(expiration);
      dialog.remove();
      // Leaving after a restore must still reload the restored saves.
      if (restore.saved() && !finished) return restored();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      else
        document
          .querySelector<HTMLElement>(
            ".welcome-play, .table-header button, .finish h1, .journal-tabs [aria-current]",
          )
          ?.focus();
    },
    { once: true },
  );

  function row(name: string, details = "") {
    const item = document.createElement("li");
    const label = document.createElement("strong");
    label.textContent = name;
    const text = document.createElement("span");
    text.textContent = details;
    item.append(label, text);
    return item;
  }

  function button(
    item: HTMLElement,
    label: string,
    action: () => Promise<void>,
    confirm?: (control: HTMLButtonElement) => Promise<boolean>,
  ) {
    const control = document.createElement("button");
    control.type = "button";
    control.className = "secondary";
    control.textContent = label;
    control.addEventListener("click", async () => {
      // Ask before run() disables the buttons, so cancelling keeps focus here.
      if (busy || restore.busy()) return;
      if (confirm && !(await confirm(control))) return;
      await run(action);
    });
    item.append(control);
  }

  async function run(action: () => Promise<void>) {
    if (busy || restore.busy()) return;
    busy = true;
    // The inline restore manages its own buttons.
    const buttons = "button:not(.storage-restore button)";
    for (const button of dialog.querySelectorAll<HTMLButtonElement>(buttons))
      button.disabled = true;
    try {
      await action();
      await refresh();
    } catch (error) {
      status.textContent =
        error instanceof TableConflict
          ? "This saved item changed, or the time to undo expired. Review the latest list."
          : "The change could not be saved. Try again.";
      await refresh().catch(() => {});
    } finally {
      busy = false;
      for (const button of dialog.querySelectorAll<HTMLButtonElement>(buttons))
        button.disabled = false;
      if (!dialog.contains(document.activeElement)) title.focus();
    }
  }

  function offerUndo(
    offer: Awaited<ReturnType<typeof removeStorageAttempt>>,
    owner: Owner,
    board: Board,
  ) {
    window.clearTimeout(expiration);
    undo.hidden = !offer;
    undo.onclick = null;
    if (!offer) return;
    undo.onclick = () =>
      void run(async () => {
        if (protects(owner, board)) {
          status.textContent =
            "Save the open board before restoring this item.";
          return;
        }
        await offer.restore();
        undo.hidden = true;
        undo.onclick = null;
        status.textContent = "Item restored.";
        await changed(owner.id, board.id);
      });
    expiration = window.setTimeout(
      () => {
        undo.hidden = true;
        undo.onclick = null;
        if (status.textContent?.includes("10 seconds"))
          status.textContent = "Undo expired.";
      },
      Math.max(0, offer.expires - Date.now()),
    );
  }

  async function erase(owner: Owner, scope: "timing" | "journal") {
    await erasePlayerJournal(owner.id, owner.name, scope, pinRevision);
    status.textContent =
      scope === "timing"
        ? `Time and activity deleted for ${owner.name}.`
        : `Journal deleted for ${owner.name}.`;
    try {
      await journalChanged(owner.id);
    } catch {
      status.textContent += " Reload to update the displayed Journal.";
    }
  }

  function confirmJournal(
    owner: Owner,
    owners: Owner[],
    opener: HTMLButtonElement,
  ) {
    const confirmation = document.createElement("dialog");
    confirmation.className = "storage-panel journal-erasure";
    confirmation.setAttribute("aria-labelledby", "delete-journal-title");
    confirmation.setAttribute("aria-describedby", "delete-journal-summary");
    confirmation.innerHTML = `
      <h2 id="delete-journal-title" tabindex="-1"></h2>
      <form class="player-form backup-form">
        <p id="delete-journal-summary">This permanently deletes this player’s finishes, stickers, achievements, and time and activity. Saved puzzles, photos and preferences stay.</p>
        <button type="button" class="secondary journal-backup">Back up this player first</button>
        <p class="journal-erase-status" role="status"></p>
        <label for="journal-player-name">Type the player’s name to confirm</label>
        <input id="journal-player-name" required autocomplete="off" spellcheck="false" autocapitalize="off">
        <div class="player-actions">
          <button type="button" class="secondary journal-cancel">Cancel</button>
          <button type="submit" class="primary" disabled>Delete Journal</button>
        </div>
      </form>`;
    const title = confirmation.querySelector("h2")!;
    title.textContent = `Delete the Journal for ${owner.name}?`;
    const form = confirmation.querySelector("form")!;
    const name = form.querySelector("input")!;
    const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
    const message = form.querySelector<HTMLElement>(".journal-erase-status")!;
    const exportButton =
      form.querySelector<HTMLButtonElement>(".journal-backup")!;
    exportButton.onclick = () =>
      openBackupPreview(owners, pinRevision, exportButton, message, owner.id);
    form.querySelector<HTMLButtonElement>(".journal-cancel")!.onclick = () =>
      confirmation.close();
    name.oninput = () => {
      submit.disabled = name.value !== owner.name;
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      if (busy || name.value !== owner.name || !canErase(owner.id)) return;
      confirmation.close();
      void run(() => erase(owner, "journal"));
    };
    confirmation.addEventListener(
      "close",
      () => {
        confirmation.remove();
        opener.focus();
      },
      { once: true },
    );
    document.body.append(confirmation);
    confirmation.showModal();
    title.focus();
  }

  async function refresh() {
    const request = ++refreshId;
    const [owners, estimate, persistent, , undoAvailable] = await Promise.all([
      readStorageUsage(),
      navigator.storage?.estimate?.().catch(() => undefined),
      navigator.storage?.persisted?.().catch(() => undefined),
      refreshCollections(),
      backupUndoAvailable().catch(() => undefined),
    ]);
    if (request !== refreshId || !dialog.open) return;
    const packs = cachedCollections();
    const photoBytes = owners
      .flatMap(({ photos }) => photos)
      .reduce((sum, photo) => sum + photo.bytes, 0);
    const progressBytes = owners.reduce(
      (sum, owner) => sum + owner.progressBytes,
      0,
    );
    const preferenceBytes = owners.reduce(
      (sum, owner) => sum + owner.preferenceBytes,
      0,
    );
    const cacheBytes = packs.reduce((sum, pack) => sum + pack.bytes, 0);
    dialog.querySelector(".storage-totals")!.textContent =
      `${sizeText(cacheBytes + photoBytes + progressBytes + preferenceBytes)} used`;
    dialog.querySelector(".storage-estimate")!.textContent = [
      estimate?.usage !== undefined && estimate.quota !== undefined
        ? `About ${sizeText(Math.max(0, estimate.quota - estimate.usage))} free`
        : "",
      // Guest is not a named player.
      owners.length > 1
        ? `${owners.length - 1} ${owners.length === 2 ? "player" : "players"}`
        : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const names = new Map(
      owners.flatMap(({ photos }) =>
        photos.map(({ id, name }) => [id, name] as const),
      ),
    );
    const ownerKey = (owner: Owner) => owner.id ?? "guest";
    function manageRow(
      key: string,
      name: string,
      bytes: number,
      damaged = false,
    ) {
      const item = row(name, sizeText(bytes));
      if (damaged) {
        const warning = document.createElement("small");
        warning.textContent = "Some saved items can’t be read";
        item.querySelector("strong")!.append(warning);
      }
      const control = document.createElement("button");
      control.type = "button";
      control.className = "secondary";
      control.textContent = damaged ? "Review" : "Manage";
      control.dataset.manage = key;
      control.setAttribute(
        "aria-label",
        key === "pictures"
          ? "Manage downloaded pictures"
          : damaged
            ? `Review ${name}’s unreadable saved items`
            : `Manage ${name}’s saved data`,
      );
      control.onclick = () => showView(key);
      item.append(control);
      return item;
    }
    // The current player and unreadable saves always show, then fill to three.
    const shown = new Set(
      owners.filter(
        (owner) => owner.damaged || (current !== null && owner.id === current),
      ),
    );
    for (const owner of owners) if (shown.size < 3) shown.add(owner);
    players.replaceChildren(
      ...owners.map((owner) => {
        const item = manageRow(
          ownerKey(owner),
          owner.name,
          owner.progressBytes +
            owner.preferenceBytes +
            owner.photos.reduce((sum, photo) => sum + photo.bytes, 0),
          owner.damaged,
        );
        if (!shown.has(owner)) item.dataset.extra = "";
        return item;
      }),
      ...(packs.length
        ? [manageRow("pictures", "Downloaded pictures", cacheBytes)]
        : []),
    );
    all.hidden = shown.size === owners.length;
    showPlayers(all.getAttribute("aria-expanded") === "true");
    const selected = owners.find((owner) => ownerKey(owner) === view);
    if (
      view &&
      view !== "device" &&
      !selected &&
      !(view === "pictures" && packs.length)
    )
      view = undefined;
    dialog.dataset.view = view ? "detail" : "";
    heading.textContent = selected
      ? `${selected.name}’s saved data`
      : view === "device"
        ? "Storage details"
        : "Downloaded pictures";
    const list = document.createElement("ul");
    for (const owner of selected ? [selected] : []) {
      const id = owner.id;
      if (owner.damaged)
        list.append(
          row(
            "Some saved items can’t be read.",
            "They have been left unchanged. If something is missing, restore it from a backup file.",
          ),
        );
      const timing = row("Time and activity", sizeText(owner.timingBytes));
      const journal = row("Finishes and awards", sizeText(owner.journalBytes));
      for (const [index, board] of owner.boards.entries()) {
        const name =
          names.get(board.artwork) ??
          findArtwork(board.artwork)?.title ??
          "Photo puzzle (deleted)";
        const item = row(
          `${name} · ${board.grid} · Save ${index + 1}${board.date == null ? "" : ` · ${new Date(board.date).toLocaleDateString()}`}`,
          `${
            board.board
              ? board.finish
                ? "Saved board and finish"
                : "Saved board"
              : "Finish"
          } · ${sizeText(board.bytes)}`,
        );
        list.append(item);
        if (owner.damaged || protects(owner, board)) continue;
        for (const action of board.board
          ? (["clear", "delete"] as const)
          : (["delete"] as const)) {
          button(
            item,
            action === "clear" ? "Clear board" : "Delete attempt",
            async () => {
              if (protects(owner, board)) return;
              const offer = await removeStorageAttempt(
                owner.id,
                board.id,
                board.version,
                action,
                pinRevision,
              );
              offerUndo(offer, owner, board);
              status.textContent = `${action === "clear" ? "Board cleared." : "Attempt deleted."}${offer ? " Undo is available for 10 seconds." : ""}`;
              await changed(owner.id, board.id);
              await retry();
            },
            async (control) =>
              !protects(owner, board) &&
              confirmAction(
                action === "clear"
                  ? {
                      title: "Clear this saved board?",
                      message: `${name}. The board and its recovery copy are removed. Any finish and earned awards will stay.`,
                      action: "Clear board",
                    }
                  : {
                      title: "Delete this attempt?",
                      message: `${name}. Its progress, finish and records will be removed from totals. Earned awards will stay.`,
                      action: "Delete attempt",
                    },
                control,
              ),
          );
        }
      }
      for (const photo of owner.photos)
        list.append(row(photo.name, `Photo puzzle · ${sizeText(photo.bytes)}`));
      list.append(
        row("Preferences and favourites", sizeText(owner.preferenceBytes)),
        timing,
        journal,
      );
      if (!owner.damaged) {
        const erasable = () => {
          if (canErase(owner.id)) return true;
          status.textContent =
            "Save the open board before deleting time and activity.";
          return false;
        };
        button(
          timing,
          "Delete time and activity",
          async () => {
            if (erasable()) await erase(owner, "timing");
          },
          async (control) =>
            erasable() &&
            confirmAction(
              {
                title: `Delete time and activity for ${owner.name}?`,
                message: "Finishes, stickers and achievements will stay.",
                action: "Delete time and activity",
              },
              control,
            ),
        );
        timing.querySelector("button")!.dataset.eraseAction = "timing";
        const control = document.createElement("button");
        control.type = "button";
        control.className = "secondary";
        control.textContent = "Delete Journal";
        control.dataset.eraseAction = "journal";
        control.onclick = () => {
          if (!busy && canErase(owner.id))
            confirmJournal(owner, owners, control);
          else if (!busy)
            status.textContent =
              "Save the open board before deleting the Journal.";
        };
        journal.append(control);
      }
      if (id !== null) {
        const profile = row("Player profile");
        button(profile, `Delete ${owner.name}’s profile`, async () => {
          if (!canErase(id)) {
            status.textContent =
              "Save the open board before deleting this player.";
            return;
          }
          if (
            await confirmProfileDeletion(
              owners,
              id,
              pinRevision,
              lastBackup,
              () => canErase(id),
            )
          ) {
            status.textContent = `${owner.name}’s profile deleted.`;
            // This panel may still hold a short-lived attempt undo for this profile.
            undo.hidden = true;
            undo.onclick = null;
            window.clearTimeout(expiration);
          }
        });
        list.append(profile);
      }
    }
    for (const pack of view === "pictures" ? packs : []) {
      const item = row(pack.title, sizeText(pack.bytes));
      button(
        item,
        "Remove cached art",
        async () => {
          if (!(await changeDownload(pack.id, "remove")))
            throw new Error("Cache removal failed");
          status.textContent = "Cached artwork removed.";
          await retry();
        },
        (control) =>
          confirmAction(
            {
              title: `Remove the offline artwork for ${pack.title}?`,
              message: "Saved puzzles and finishes will stay.",
              action: "Remove cached art",
            },
            control,
          ),
      );
      list.append(item);
    }
    if (view === "device") {
      const standalone =
        matchMedia("(display-mode: standalone)").matches ||
        matchMedia("(display-mode: fullscreen)").matches ||
        (navigator as Navigator & { standalone?: boolean }).standalone === true;
      list.append(
        row("Downloaded pictures", `About ${sizeText(cacheBytes)}`),
        row("Photos", `About ${sizeText(photoBytes)}`),
        row("Saved puzzles and finishes", `About ${sizeText(progressBytes)}`),
        row("Preferences and favourites", `About ${sizeText(preferenceBytes)}`),
        row(
          "Keeping your data",
          persistent === undefined
            ? "This browser can’t say whether it will keep saved data. Keep a backup file."
            : persistent
              ? "This browser has agreed to keep saved data when space runs low. Clearing website data still removes it."
              : "This browser may remove saved data if the device runs low on space. Keep a backup file.",
        ),
        row(
          "Installed app",
          standalone
            ? "Pieceglade is open as an installed app."
            : "Pieceglade is open in a browser tab. It can’t tell from here whether it is also installed.",
        ),
      );
    }
    items.replaceChildren(list);
    undoRestoreId = undoAvailable;
    undoRestore.hidden = !undoRestoreId;
    undoRestore.disabled = !canRestore();
    backup.disabled = false;
    backup.onclick = () =>
      openBackupPreview(owners, pinRevision, backup, lastBackup);
    const previousStatus = lastBackup.textContent;
    void backupStatus(pinRevision).then(
      (message) => {
        if (
          request === refreshId &&
          dialog.open &&
          lastBackup.textContent === previousStatus
        )
          lastBackup.textContent = message;
      },
      () => {
        if (
          request === refreshId &&
          dialog.open &&
          lastBackup.textContent === previousStatus
        )
          lastBackup.textContent = "Backup status could not be read.";
      },
    );
  }

  resetRestore();
  document.body.append(dialog);
  dialog.showModal();
  title.focus();
  try {
    if (erasing) view = current ?? "guest";
    await refresh();
    if (status.textContent === "Checking storage…") status.textContent = "";
    if (erasing)
      dialog
        .querySelector<HTMLButtonElement>(`[data-erase-action="${erasing}"]`)
        ?.click();
  } catch {
    status.textContent =
      "Storage usage could not be read. Close and try again.";
  }
}
