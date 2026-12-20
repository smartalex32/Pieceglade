import { confirmProfileDeletion } from "./profile-deletion";
import { openBackupRestore } from "./backup-restore";
import { findArtwork } from "./catalogue";
import { backupStatus } from "./backup";
import { openBackupPreview } from "./backup-preview";
import {
  backupUndoAvailable,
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
  canDeletePlayer: (id: string) => boolean,
) {
  if (document.querySelector("dialog[open]")) return;
  const pin = await grownUpGate("storage");
  if (pin === undefined || document.querySelector("dialog[open]")) return;
  const pinRevision = pin;
  const dialog = document.createElement("dialog");
  dialog.className = "storage-panel";
  dialog.setAttribute("aria-labelledby", "storage-title");
  const opener = document.activeElement;
  dialog.innerHTML = `
    <h2 id="storage-title" tabindex="-1">Storage and backup</h2>
    <p>Pieceglade saves in this browser. The browser can remove website data, so keep a backup file somewhere else too.</p>
    <p class="storage-estimate"></p>
    <p class="storage-persistence"></p>
    <p class="storage-install"></p>
    <p class="backup-status" role="status">Checking backup status…</p>
    <button type="button" class="secondary open-backup" disabled>Make a backup file</button>
    <button type="button" class="secondary open-restore">Restore from a backup</button>
    <button type="button" class="secondary undo-restore" hidden>Undo last backup restore</button>
    <p class="storage-totals"></p>
    <p class="storage-status" role="status">Checking storage…</p>
    <button type="button" class="secondary storage-undo" hidden>Undo</button>
    <div class="storage-items"></div>
    <button type="button" class="secondary storage-done">Lock and go back</button>`;
  const title = dialog.querySelector<HTMLElement>("h2")!;
  const items = dialog.querySelector<HTMLElement>(".storage-items")!;
  const status = dialog.querySelector<HTMLElement>(".storage-status")!;
  const undo = dialog.querySelector<HTMLButtonElement>(".storage-undo")!;
  const backup = dialog.querySelector<HTMLButtonElement>(".open-backup")!;
  const lastBackup = dialog.querySelector<HTMLElement>(".backup-status")!;
  const restore = dialog.querySelector<HTMLButtonElement>(".open-restore")!;
  const undoRestore = dialog.querySelector<HTMLButtonElement>(".undo-restore")!;
  let undoRestoreId: string | undefined;
  function afterRestore() {
    dialog.close();
    restored();
  }
  restore.addEventListener("click", () => {
    if (!busy)
      openBackupRestore(pinRevision, restore, canRestore, afterRestore);
  });
  undoRestore.addEventListener("click", async () => {
    const id = undoRestoreId;
    if (busy || !id || !canRestore()) return;
    if (!window.confirm("Undo the last backup restore?")) return;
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
    if (!busy) dialog.close();
  });
  dialog.addEventListener("cancel", (event) => {
    if (busy) event.preventDefault();
  });
  dialog.addEventListener(
    "close",
    () => {
      window.clearTimeout(expiration);
      dialog.remove();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      else
        document
          .querySelector<HTMLElement>(
            ".welcome-play, .table-header button, .finish h1",
          )
          ?.focus();
    },
    { once: true },
  );

  function row(name: string, kind: string, owner: string, bytes: number) {
    const item = document.createElement("li");
    const label = document.createElement("strong");
    label.textContent = name;
    const details = document.createElement("span");
    details.textContent = `${kind} · ${owner} · ${sizeText(bytes)}`;
    item.append(label, details);
    return item;
  }

  function button(
    item: HTMLElement,
    label: string,
    action: () => Promise<void>,
  ) {
    const control = document.createElement("button");
    control.type = "button";
    control.className = "secondary";
    control.textContent = label;
    control.addEventListener("click", () => void run(action));
    item.append(control);
  }

  async function run(action: () => Promise<void>) {
    if (busy) return;
    busy = true;
    for (const button of dialog.querySelectorAll("button"))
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
      for (const button of dialog.querySelectorAll("button"))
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
    const cacheBytes = packs.reduce((sum, pack) => sum + pack.bytes, 0);
    const standalone =
      matchMedia("(display-mode: standalone)").matches ||
      matchMedia("(display-mode: fullscreen)").matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    dialog.querySelector(".storage-estimate")!.textContent =
      estimate?.usage !== undefined && estimate.quota !== undefined
        ? `Browser estimate ${sizeText(estimate.usage)} used · ${sizeText(Math.max(0, estimate.quota - estimate.usage))} available to this site`
        : "The browser could not estimate available space.";
    dialog.querySelector(".storage-persistence")!.textContent =
      persistent === undefined
        ? "Persistent storage status unavailable."
        : persistent
          ? "Persistent storage granted. The browser is less likely to clear this data."
          : "Persistent storage has not been granted.";
    dialog.querySelector(".storage-install")!.textContent = standalone
      ? "Running as an installed app."
      : "Running in a browser tab. Installation elsewhere cannot be detected here.";
    dialog.querySelector(".storage-totals")!.textContent =
      `Estimated item usage · Collections ${sizeText(cacheBytes)} · Photo puzzles ${sizeText(photoBytes)} · Progress and finishes ${sizeText(progressBytes)}`;
    const list = document.createElement("ul");
    const names = new Map(
      owners.flatMap(({ photos }) =>
        photos.map(({ id, name }) => [id, name] as const),
      ),
    );
    for (const owner of owners) {
      const subtotal = row(
        owner.name,
        "Player total",
        owner.name,
        owner.progressBytes +
          owner.photos.reduce((sum, photo) => sum + photo.bytes, 0),
      );
      list.append(subtotal);
      const id = owner.id;
      if (id !== null)
        button(subtotal, `Delete ${owner.name}’s profile`, async () => {
          if (!canDeletePlayer(id)) {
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
              () => canDeletePlayer(id),
            )
          ) {
            status.textContent = `${owner.name}’s profile deleted.`;
            // This panel may still hold a short-lived attempt undo for this profile.
            undo.hidden = true;
            undo.onclick = null;
            window.clearTimeout(expiration);
          }
        });
      if (owner.damaged)
        subtotal.append(" Some saved items could not be read.");
      for (const [index, board] of owner.boards.entries()) {
        const name =
          names.get(board.artwork) ??
          findArtwork(board.artwork)?.title ??
          "Photo puzzle (deleted)";
        const item = row(
          `${name} · ${board.grid} · Save ${index + 1}${board.date == null ? "" : ` · ${new Date(board.date).toLocaleDateString()}`}`,
          board.board
            ? board.finish
              ? "Saved board and finish"
              : "Saved board"
            : "Finish",
          owner.name,
          board.bytes,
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
              const description =
                action === "clear"
                  ? "Clear this saved board and its recovery copy? Any finish and earned awards will stay."
                  : "Delete this attempt? Its progress, finish and records will be removed from totals. Earned awards will stay.";
              if (
                protects(owner, board) ||
                !window.confirm(`${name}\n\n${description}`)
              )
                return;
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
          );
        }
      }
      for (const photo of owner.photos)
        list.append(row(photo.name, "Photo puzzle", owner.name, photo.bytes));
    }
    for (const pack of packs) {
      const item = row(pack.title, "Cached artwork", "Everyone", pack.bytes);
      button(item, "Remove cached art", async () => {
        if (
          !window.confirm(
            `Remove the offline artwork for ${pack.title}? Saved puzzles and finishes will stay.`,
          )
        )
          return;
        if (!(await changeDownload(pack.id, "remove")))
          throw new Error("Cache removal failed");
        status.textContent = "Cached artwork removed.";
        await retry();
      });
      list.append(item);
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

  document.body.append(dialog);
  dialog.showModal();
  title.focus();
  try {
    await refresh();
    if (status.textContent === "Checking storage…") status.textContent = "";
  } catch {
    status.textContent =
      "Storage usage could not be read. Close and try again.";
  }
}
