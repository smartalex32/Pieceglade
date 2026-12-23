import { backupStatusLabel, prepareBackup, recordBackup } from "./backup";
import { findArtwork } from "./catalogue";
import type { BackupScope, readStorageUsage } from "./guest-save";
import { sizeText } from "./offline-collections";
import { isOmittedPhotoId, isPhotoId } from "./photo-puzzles";

type Owners = Awaited<ReturnType<typeof readStorageUsage>>;

export function openBackupPreview(
  owners: Owners,
  pinRevision: number,
  opener: HTMLButtonElement,
  status: HTMLElement,
  onlyPlayer?: string | null,
) {
  const dialog = document.createElement("dialog");
  dialog.className = "storage-panel storage-manager backup-preview";
  dialog.setAttribute("aria-labelledby", "backup-title");
  dialog.innerHTML = `
    <header class="storage-header">
      <h2 id="backup-title" tabindex="-1">What should the backup include?</h2>
    </header>
    <form class="player-form backup-form">
      <div class="backup-columns">
      <div class="backup-choices">
      <label>Backup scope <select name="scope">
        <option value="everything">Everything</option>
        <option value="player">One player</option>
        <option value="puzzle">One puzzle</option>
      </select></label>
      <label hidden>Player <select name="player"></select></label>
      <label hidden>Puzzle <select name="puzzle"></select></label>
      <label><input type="checkbox" name="photos"> Include permitted photos</label>
      <p class="backup-photo-note">Omitting a photo also omits its saved boards.</p>
      </div>
      <div class="backup-summary">
      <p>Anyone with this unencrypted file can read its player data, progress and photos.</p>
      <p class="backup-estimate" role="status" tabindex="-1"></p>
      <ul class="backup-photos" aria-label="Included photos" hidden></ul>
      </div>
      </div>
      <div class="player-actions">
        <button type="button" class="secondary cancel-backup">Cancel</button>
        <button type="submit" class="primary" disabled>Save backup file</button>
      </div>
    </form>`;
  const form = dialog.querySelector("form")!;
  const [scope, player, puzzle] = form.querySelectorAll("select");
  const include = form.querySelector<HTMLInputElement>('[name="photos"]')!;
  const estimate = dialog.querySelector<HTMLElement>(".backup-estimate")!;
  const photoList = dialog.querySelector<HTMLUListElement>(".backup-photos")!;
  const save = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  const cancel = form.querySelector<HTMLButtonElement>(".cancel-backup")!;
  const namedPhotos = new Map(
    owners.flatMap((owner) =>
      owner.photos.map((photo) => [photo.id, { ...photo, owner }] as const),
    ),
  );
  const puzzles = owners.flatMap((owner) =>
    [
      ...new Set([
        ...owner.boards.map(({ artwork }) => artwork),
        ...owner.backupArtwork,
        ...owner.photos.map(({ id }) => id),
      ]),
    ]
      .filter((artwork) => {
        const photo = namedPhotos.get(artwork);
        if (photo)
          return (
            photo.owner === owner ||
            (owner.id !== null && photo.visibility === "family")
          );
        return Boolean(
          findArtwork(artwork) ||
          isPhotoId(artwork) ||
          isOmittedPhotoId(artwork),
        );
      })
      .map((artwork, index) => {
        const photo = namedPhotos.get(artwork);
        const name =
          photo?.name ??
          findArtwork(artwork)?.title ??
          `Deleted photo puzzle ${index + 1}`;
        const creator =
          photo && photo.owner !== owner ? ` from ${photo.owner.name}` : "";
        return {
          player: owner.id,
          artwork,
          label: `${owner.name} · ${name}${creator}`,
        };
      }),
  );
  owners.forEach(({ name }, index) =>
    player.add(new Option(name, String(index))),
  );
  puzzles.forEach(({ label }, index) =>
    puzzle.add(new Option(label, String(index))),
  );
  scope.options[2].disabled = !puzzles.length;
  if (onlyPlayer !== undefined) {
    scope.value = "player";
    scope.parentElement!.hidden = true;
    player.selectedIndex = owners.findIndex(({ id }) => id === onlyPlayer);
    const label = document.createElement("p");
    label.textContent = `Backup for ${owners[player.selectedIndex].name}`;
    player.parentElement!.after(label);
  }
  let request = 0;
  let busy = false;
  let preview: Awaited<ReturnType<typeof prepareBackup>> | undefined;

  function selection(): BackupScope {
    if (onlyPlayer !== undefined) return { kind: "player", player: onlyPlayer };
    if (scope.value === "player")
      return { kind: "player", player: owners[player.selectedIndex].id };
    if (scope.value === "puzzle") {
      const { player, artwork } = puzzles[puzzle.selectedIndex];
      return { kind: "puzzle", player, artwork };
    }
    return { kind: "everything" };
  }

  async function refresh() {
    const version = ++request;
    preview = undefined;
    save.disabled = true;
    player.parentElement!.hidden =
      onlyPlayer !== undefined || scope.value !== "player";
    puzzle.parentElement!.hidden = scope.value !== "puzzle";
    photoList.hidden = true;
    photoList.replaceChildren();
    const chosen = selection();
    estimate.textContent = "Estimating backup size…";
    try {
      const next = await prepareBackup(chosen, include.checked, pinRevision);
      if (request !== version || !dialog.open) return;
      preview = next;
      const photoContents = next.photos.length
        ? `${next.photos.length} photo ${next.photos.length === 1 ? "puzzle" : "puzzles"} included.`
        : include.checked
          ? "No permitted photos in this scope."
          : "No photos included.";
      estimate.textContent = `Estimated size ${sizeText(next.file.size)}. ${photoContents} ${next.filename}`;
      for (const photo of next.photos) {
        const item = document.createElement("li");
        const name = namedPhotos.get(photo.id);
        const owner = owners.find(({ id }) => id === photo.owner);
        item.textContent = `${name?.name ?? `Photo puzzle ${photo.number ?? ""}`.trim()} · ${owner?.name ?? "Player"} · ${photo.original ? "Crop and uncropped original" : "Puzzle crop"}`;
        photoList.append(item);
      }
      photoList.hidden = !next.photos.length;
      save.disabled = false;
    } catch {
      if (request === version)
        estimate.textContent =
          "The backup could not be prepared. Check storage or reopen the grown-up controls.";
    }
  }

  form.addEventListener("change", (event) => {
    if (event.target !== include) include.checked = false;
    void refresh();
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy || !preview) return;
    busy = true;
    const shown = preview;
    const controls = [scope, player, puzzle, include, save, cancel];
    controls.forEach((control) => (control.disabled = true));
    try {
      const current = await prepareBackup(
        shown.marker.scope,
        shown.marker.includePhotos,
        pinRevision,
      );
      const sent =
        shown.marker.contents === current.marker.contents &&
        (await current.deliver(() => {
          const url = URL.createObjectURL(current.file);
          const link = document.createElement("a");
          link.href = url;
          link.download = current.filename;
          dialog.append(link);
          link.click();
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        }));
      if (!sent) {
        include.checked = false;
        await refresh();
        estimate.textContent = `Saved data or permissions changed. Review the preview again. ${estimate.textContent}`;
        estimate.focus();
        return;
      }
      estimate.textContent = `Download started for ${current.filename} · ${sizeText(current.file.size)}. Keep a copy on another device, drive or cloud folder you trust.`;
      try {
        await recordBackup(current.marker);
        status.textContent = `${backupStatusLabel(current.marker)} No changes in the backed-up data.`;
      } catch {
        estimate.textContent += " Backup status could not be updated.";
      }
      preview = undefined;
      photoList.hidden = true;
      form.querySelectorAll("label").forEach((label) => (label.hidden = true));
      dialog.querySelector<HTMLElement>(".backup-photo-note")!.hidden = true;
      save.hidden = true;
      cancel.textContent = "Done";
      cancel.disabled = false;
      cancel.focus();
    } catch {
      preview = undefined;
      estimate.textContent =
        "The backup could not be downloaded. Close and reopen the preview to try again.";
      estimate.focus();
    } finally {
      busy = false;
      controls.forEach(
        (control) => (control.disabled = control === save && !preview),
      );
      scope.options[2].disabled = !puzzles.length;
    }
  });
  dialog.addEventListener("cancel", (event) => {
    if (busy) event.preventDefault();
  });
  cancel.addEventListener("click", () => dialog.close());
  dialog.addEventListener(
    "close",
    () => {
      dialog.remove();
      opener.focus();
    },
    { once: true },
  );
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector("h2")!.focus();
  void refresh();
}
