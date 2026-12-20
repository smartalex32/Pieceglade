import {
  inspectBackup,
  selectedBackupEntries,
  type ImportEntry,
} from "./backup-import";
import { findArtwork } from "./catalogue";
import { planBackupMerge, TableConflict, undoBackupMerge } from "./guest-save";
import { sizeText } from "./offline-collections";

const countLabel = (count: number, label: string, plural = `${label}s`) =>
  `${count} ${count === 1 ? label : plural}`;

function itemLabel(item: ImportEntry, items: ImportEntry[]) {
  const player = items.find(
    (row) => row.kind === "player" && row.owner === item.owner,
  );
  const name =
    player?.kind === "player"
      ? (player.data.profile?.name ?? "Guest")
      : "Family";
  switch (item.kind) {
    case "device":
      return "Last selected player";
    case "player":
      return `${name} · Player and favourites`;
    case "achievements":
      return `${name} · Achievements`;
    case "photo":
      return `${name} · Photo puzzle ${item.data.number}`;
    case "attempt":
    case "completion": {
      const art =
        item.kind === "attempt" ? item.data.current.artwork : item.data.artwork;
      const title = findArtwork(art)?.title ?? "Photo puzzle";
      const grid =
        item.kind === "attempt" ? item.data.current.grid : item.data.grid;
      return `${name} · ${title} · ${grid} · ${item.kind === "attempt" ? "Saved board" : "Finish"}`;
    }
  }
}

export function openBackupRestore(
  pinRevision: number,
  opener: HTMLButtonElement,
  canRestore: () => boolean,
  changed: () => void,
) {
  const dialog = document.createElement("dialog");
  dialog.className = "storage-panel";
  dialog.setAttribute("aria-labelledby", "restore-title");
  dialog.innerHTML = `
    <h2 id="restore-title" tabindex="-1">Restore from a backup</h2>
    <div class="player-form backup-form">
      <label class="restore-file">Open a Pieceglade backup file
        <input type="file" accept=".pgbackup,application/json">
      </label>
      <p class="restore-summary" hidden></p>
      <fieldset hidden><legend>Select intact items to merge</legend></fieldset>
      <p class="restore-differences" hidden></p>
      <p class="restore-status" role="status"></p>
      <div class="player-actions">
        <button type="button" class="secondary restore-cancel">Cancel</button>
        <button type="button" class="secondary restore-undo" hidden>Undo restore</button>
        <button type="button" class="primary restore-merge" hidden>Merge backup</button>
      </div>
    </div>`;
  const title = dialog.querySelector<HTMLElement>("h2")!;
  const input = dialog.querySelector("input")!;
  const summary = dialog.querySelector<HTMLElement>(".restore-summary")!;
  const differences = dialog.querySelector<HTMLElement>(
    ".restore-differences",
  )!;
  const status = dialog.querySelector<HTMLElement>(".restore-status")!;
  const salvage = dialog.querySelector("fieldset")!;
  const cancel = dialog.querySelector<HTMLButtonElement>(".restore-cancel")!;
  const merge = dialog.querySelector<HTMLButtonElement>(".restore-merge")!;
  const undo = dialog.querySelector<HTMLButtonElement>(".restore-undo")!;
  let busy = false;
  let revision = 0;
  let saved = false;
  let backup: Awaited<ReturnType<typeof inspectBackup>> | undefined;
  let plan: Awaited<ReturnType<typeof planBackupMerge>> | undefined;
  let selected: ImportEntry[] = [];
  let entries: ImportEntry[] = [];
  let safety = true;

  function fail(error: unknown) {
    status.textContent =
      error instanceof TableConflict
        ? "Saved data changed. Review the file again."
        : error instanceof SyntaxError
          ? "This backup is damaged or incomplete."
          : error instanceof Error
            ? error.message || "The backup could not be merged."
            : "The backup could not be merged.";
  }

  async function preview() {
    if (!backup) return;
    const request = ++revision;
    plan = undefined;
    safety = true;
    differences.hidden = true;
    entries = selectedBackupEntries(backup, selected);
    merge.hidden = !entries.length;
    merge.disabled = true;
    merge.textContent = salvage.hidden
      ? "Merge backup"
      : "Merge selected intact items";
    if (!entries.length) {
      if (!salvage.hidden)
        status.textContent =
          "Select intact items and their player and photo dependencies.";
      return;
    }
    status.textContent = "Checking differences…";
    try {
      const [result, estimate] = await Promise.all([
        planBackupMerge(entries, pinRevision),
        navigator.storage?.estimate?.().catch(() => undefined),
      ]);
      if (!dialog.open || request !== revision) return;
      plan = result;
      const { added, updated, players, finishes, photos, other, skipped } =
        plan.counts;
      const parts = [
        players && countLabel(players, "new player"),
        added && countLabel(added, "new saved board"),
        updated && countLabel(updated, "newer saved board"),
        finishes &&
          countLabel(
            finishes,
            "new or updated finish",
            "new or updated finishes",
          ),
        photos && countLabel(photos, "new or updated photo"),
        other && countLabel(other, "settings, favourites or award update"),
      ].filter(Boolean);
      differences.textContent = plan.changed
        ? `Changes on this device: ${parts.join(", ")}. Allow about ${sizeText(plan.bytes)} with the undo copy.`
        : "No changes to merge.";
      differences.hidden = false;
      const missing = selected.length - entries.length;
      const free =
        estimate?.quota !== undefined && estimate.usage !== undefined
          ? Math.max(0, estimate.quota - estimate.usage)
          : undefined;
      status.textContent = [
        skipped &&
          `${skipped} items will be skipped because they conflict with existing data or exceed player capacity.`,
        missing &&
          `${missing} selected items need their player or photo selected too.`,
        free !== undefined &&
          plan.bytes > free &&
          `About ${sizeText(plan.bytes - free)} more space may be needed. Free space in Storage and try again if the merge fails.`,
        !canRestore() && "Save the open puzzle before restoring a backup.",
      ]
        .filter(Boolean)
        .join(" ");
      merge.disabled = !plan.changed || !canRestore();
    } catch (error) {
      if (dialog.open && request === revision) fail(error);
    }
  }

  input.addEventListener("change", async () => {
    const request = ++revision;
    const file = input.files?.[0];
    backup = undefined;
    plan = undefined;
    summary.hidden = differences.hidden = salvage.hidden = merge.hidden = true;
    while (salvage.children.length > 1) salvage.lastChild!.remove();
    status.textContent = file ? "Checking format and checksums…" : "";
    if (!file) return;
    try {
      const inspected = await inspectBackup(file);
      if (!dialog.open || request !== revision) return;
      backup = inspected;
      const { items, damaged, envelopeIntact, scope, createdAt } = inspected;
      const damagedFile = damaged > 0 || !envelopeIntact;
      const count = (kind: ImportEntry["kind"]) =>
        items.filter((item) => item.kind === kind).length;
      const scopeName = {
        everything: "Everything",
        player: "One player",
        puzzle: "One puzzle",
      }[scope.kind];
      const contents = [
        countLabel(count("player"), "player record"),
        countLabel(count("attempt"), "saved board"),
        countLabel(count("completion"), "finish", "finishes"),
        countLabel(count("photo"), "photo"),
      ];
      summary.textContent = `${damagedFile ? "Damaged backup · " : ""}${scopeName} · ${createdAt.slice(0, 10)}. Contains ${contents.join(", ")}.`;
      summary.hidden = false;
      selected = damagedFile ? [] : items;
      if (!damagedFile) {
        await preview();
        return;
      }
      status.textContent = `The backup did not pass all checks. ${damaged ? `${countLabel(damaged, "item")} failed validation or had missing dependencies. ` : ""}No saved data has changed.`;
      if (!items.length) return;
      salvage.hidden = false;
      for (const item of items) {
        const label = document.createElement("label");
        const box = document.createElement("input");
        box.type = "checkbox";
        label.append(box, itemLabel(item, items));
        salvage.append(label);
        box.addEventListener("change", () => {
          selected = box.checked
            ? [...selected, item]
            : selected.filter((row) => row !== item);
          void preview();
        });
      }
    } catch (error) {
      if (dialog.open && request === revision) fail(error);
    }
  });

  function lock(pending: boolean) {
    busy = pending;
    input.disabled =
      cancel.disabled =
      undo.disabled =
      salvage.disabled =
        pending;
    merge.disabled = pending || !plan?.changed;
  }
  merge.addEventListener("click", async () => {
    if (busy || !plan?.changed || !canRestore()) return;
    lock(true);
    status.textContent = "Merging backup…";
    try {
      await planBackupMerge(entries, pinRevision, plan.stamp, safety);
      saved = true;
      plan = undefined;
      merge.hidden = salvage.hidden = differences.hidden = true;
      dialog.querySelector<HTMLElement>(".restore-file")!.hidden = true;
      undo.hidden = !safety;
      status.textContent = safety
        ? "Backup merged. You can undo this restore from Storage for seven days if these saves stay unchanged."
        : "Backup merged. There was no room for an undo copy.";
      cancel.textContent = "Done";
      cancel.disabled = false;
      cancel.focus();
    } catch (error) {
      if (
        error instanceof DOMException &&
        error.name === "QuotaExceededError" &&
        safety
      ) {
        safety = false;
        merge.textContent = "Merge without an undo copy";
        status.textContent =
          "There was not enough space to merge with an undo copy. No saved data changed.";
      } else {
        plan = undefined;
        fail(error);
      }
    } finally {
      lock(false);
    }
  });
  undo.addEventListener("click", async () => {
    if (busy || !canRestore()) return;
    lock(true);
    try {
      await undoBackupMerge(pinRevision);
      undo.hidden = true;
      status.textContent = "Backup merge undone.";
    } catch {
      status.textContent =
        "The undo copy expired or saved data changed after the merge.";
    } finally {
      lock(false);
      cancel.focus();
    }
  });
  cancel.addEventListener("click", () => {
    if (!busy) dialog.close();
  });
  dialog.addEventListener("cancel", (event) => {
    if (busy) event.preventDefault();
  });
  dialog.addEventListener(
    "close",
    () => {
      dialog.remove();
      if (saved) changed();
      else opener.focus();
    },
    { once: true },
  );
  document.body.append(dialog);
  dialog.showModal();
  title.focus();
}
