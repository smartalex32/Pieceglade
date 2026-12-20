import { openBackupPreview } from "./backup-preview";
import {
  nameKey,
  profileDeletion,
  TableConflict,
  type readStorageUsage,
} from "./guest-save";
import { grownUpGate } from "./grown-up-gate";
import { PinChanged } from "./household-pin";

export async function confirmProfileDeletion(
  owners: Awaited<ReturnType<typeof readStorageUsage>>,
  id: string,
  pinRevision: number,
  backupStatus: HTMLElement,
  canDelete: () => boolean,
) {
  const preview = await profileDeletion(id, pinRevision);
  const dialog = document.createElement("dialog");
  dialog.className = "storage-panel";
  dialog.setAttribute("aria-labelledby", "delete-profile-title");
  dialog.innerHTML = `
    <h2 id="delete-profile-title" tabindex="-1"></h2>
    <p>This permanently removes the profile, preferences and all of the player’s data listed below.</p>
    <ul class="profile-loss"></ul>
    <p>Family photo puzzles stay playable. Other players keep their saves and history. Deletion also clears backup restore undo on this device.</p>
    <form class="player-form backup-form">
      <label for="delete-profile-name"></label>
      <input id="delete-profile-name" autocomplete="off" required>
      <p role="status"></p>
      <div class="player-actions">
        <button type="button" class="secondary cancel-delete-profile">Cancel</button>
        <button type="button" class="secondary backup-delete-profile"></button>
        <button type="submit" class="primary"></button>
      </div>
    </form>`;
  const title = dialog.querySelector("h2")!;
  title.textContent = `Delete ${preview.name}’s profile?`;
  const list = dialog.querySelector(".profile-loss")!;
  const count = (number: number, singular: string, plural: string) =>
    `${number} ${number === 1 ? singular : plural}`;
  for (const label of [
    count(preview.boards, "saved puzzle", "saved puzzles"),
    `Puzzle Journal with ${count(preview.finishes, "finish", "finishes")}, records and play activity`,
    `Stickers and rewards, including ${count(preview.awards, "achievement", "achievements")}`,
    `${count(preview.personal.length, "personal photo puzzle", "personal photo puzzles")}${preview.personal.length ? ` (${preview.personal.join(", ")})` : ""}`,
    ...(preview.originals
      ? [
          count(
            preview.originals,
            "uncropped original of a family photo",
            "uncropped originals of family photos",
          ),
        ]
      : []),
    ...(preview.hasFavourites ? ["Favourites"] : []),
    ...(preview.damaged ? ["Saved items this device couldn’t read"] : []),
  ]) {
    const item = document.createElement("li");
    item.textContent = label;
    list.append(item);
  }
  dialog.querySelector("label")!.textContent =
    `Type ${preview.name} to confirm`;
  const form = dialog.querySelector("form")!;
  const name = form.querySelector("input")!;
  const status = form.querySelector<HTMLElement>("[role=status]")!;
  const cancel = form.querySelector<HTMLButtonElement>(
    ".cancel-delete-profile",
  )!;
  const backup = form.querySelector<HTMLButtonElement>(
    ".backup-delete-profile",
  )!;
  const remove = form.querySelector<HTMLButtonElement>("[type=submit]")!;
  backup.textContent = `Back up ${preview.name} first`;
  remove.textContent = `Delete ${preview.name}`;
  let busy = false;
  let deleted = false;

  backup.addEventListener("click", () =>
    openBackupPreview(owners, pinRevision, backup, backupStatus, id),
  );
  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener("cancel", (event) => {
    if (busy) event.preventDefault();
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    const entered = name.value;
    if (nameKey(entered) !== nameKey(preview.name)) {
      status.textContent = "Type the player’s name to confirm.";
      name.focus();
      return;
    }
    if (!canDelete()) {
      status.textContent = "Save the open board before deleting this player.";
      return;
    }
    busy = true;
    [name, cancel, backup, remove].forEach(
      (control) => (control.disabled = true),
    );
    try {
      const proof = await grownUpGate("delete-profile");
      if (proof === undefined || !dialog.open) return;
      if (proof !== pinRevision) throw new PinChanged();
      if (!canDelete()) throw new TableConflict();
      await profileDeletion(id, proof, { name: entered, stamp: preview.stamp });
      deleted = true;
      dialog.close();
    } catch (error) {
      status.textContent =
        error instanceof TableConflict
          ? "This profile’s saved data changed. Cancel and review the latest list."
          : error instanceof PinChanged
            ? "The household PIN changed. Reopen Storage and backup to try again."
            : "The profile could not be deleted. Try again.";
    } finally {
      busy = false;
      [name, cancel, backup, remove].forEach(
        (control) => (control.disabled = false),
      );
      if (dialog.open) name.focus();
    }
  });
  return new Promise<boolean>((resolve) => {
    dialog.addEventListener(
      "close",
      () => {
        dialog.remove();
        resolve(deleted);
      },
      { once: true },
    );
    document.body.append(dialog);
    dialog.showModal();
    title.focus();
  });
}
