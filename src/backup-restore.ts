import { prepareBackup } from "./backup";
import {
  inspectBackup,
  selectedBackupEntries,
  type ImportEntry,
} from "./backup-import";
import { findArtwork } from "./catalogue";
import {
  planBackupMerge,
  TableConflict,
  undoBackupMerge,
  type BackupScope,
} from "./guest-save";
import { sizeText } from "./offline-collections";

const countLabel = (count: number, label: string, plural = `${label}s`) =>
  `${count} ${count === 1 ? label : plural}`;

async function availableSpace() {
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
  return estimate?.quota !== undefined && estimate.usage !== undefined
    ? Math.max(0, estimate.quota - estimate.usage)
    : undefined;
}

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
  dialog.className = "storage-panel restore-dialog";
  dialog.setAttribute("aria-labelledby", "restore-title");
  dialog.innerHTML = `<h2 id="restore-title" tabindex="-1">Restore from a backup</h2><div></div>`;
  const restore = mountBackupRestore(
    dialog,
    dialog.querySelector("div")!,
    pinRevision,
    canRestore,
    () => dialog.close(),
  );
  dialog.addEventListener("cancel", (event) => {
    if (restore.busy()) event.preventDefault();
  });
  dialog.addEventListener(
    "close",
    () => {
      dialog.remove();
      if (restore.saved()) changed();
      else opener.focus();
    },
    { once: true },
  );
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector<HTMLElement>("h2")!.focus();
}

export function mountBackupRestore(
  dialog: HTMLDialogElement,
  root: HTMLElement,
  pinRevision: number,
  canRestore: () => boolean,
  close: () => void,
) {
  const open = () => dialog.open && root.isConnected;
  root.innerHTML = `
    <div class="player-form backup-form">
      <div class="restore-content">
        <label class="restore-file">Open a Pieceglade backup file
          <input type="file" accept=".pgbackup,application/json">
        </label>
        <p class="restore-summary" hidden></p>
        <fieldset hidden><legend>Select intact items to merge</legend></fieldset>
        <p class="restore-differences" hidden></p>
        <section class="restore-replacement" hidden>
          <h3 tabindex="-1">Replace saved data?</h3>
          <p class="restore-loss"></p>
          <p class="restore-space"></p>
          <p class="restore-recovery"></p>
          <button type="button" class="secondary restore-export" hidden>Export recovery backup</button>
          <label class="restore-proof" hidden>Reopen the saved recovery file
            <input type="file" accept=".pgbackup,application/json">
          </label>
        </section>
        <p class="restore-status" role="status"></p>
      </div>
      <div class="player-actions">
        <button type="button" class="secondary restore-cancel">Cancel</button>
        <button type="button" class="secondary restore-undo" hidden>Undo restore</button>
        <button type="button" class="secondary restore-replace" hidden>Replace…</button>
        <button type="button" class="primary restore-confirm" hidden>Confirm replacement</button>
        <button type="button" class="primary restore-merge" hidden>Merge backup</button>
      </div>
    </div>`;
  const input = root.querySelector("input")!;
  const summary = root.querySelector<HTMLElement>(".restore-summary")!;
  const differences = root.querySelector<HTMLElement>(".restore-differences")!;
  const status = root.querySelector<HTMLElement>(".restore-status")!;
  const salvage = root.querySelector("fieldset")!;
  const cancel = root.querySelector<HTMLButtonElement>(".restore-cancel")!;
  const merge = root.querySelector<HTMLButtonElement>(".restore-merge")!;
  const undo = root.querySelector<HTMLButtonElement>(".restore-undo")!;
  const replace = root.querySelector<HTMLButtonElement>(".restore-replace")!;
  const confirm = root.querySelector<HTMLButtonElement>(".restore-confirm")!;
  const replacement = root.querySelector<HTMLElement>(".restore-replacement")!;
  const loss = root.querySelector<HTMLElement>(".restore-loss")!;
  const space = root.querySelector<HTMLElement>(".restore-space")!;
  const recovery = root.querySelector<HTMLElement>(".restore-recovery")!;
  const exportButton =
    root.querySelector<HTMLButtonElement>(".restore-export")!;
  const proof = root.querySelector<HTMLInputElement>(".restore-proof input")!;
  const proofLabel = proof.parentElement!;
  let replaceScope: BackupScope | undefined;
  let replacePlan: typeof plan;
  let exported: Awaited<ReturnType<typeof prepareBackup>> | undefined;
  let verified: ImportEntry[] | undefined;
  let free: number | undefined;
  let localCopy = true;
  let replaced = false;
  let restoreId: string | undefined;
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
      const [result, available] = await Promise.all([
        planBackupMerge(entries, pinRevision, backup.scope.kind),
        availableSpace(),
      ]);
      if (!open() || request !== revision) return;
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
      free = available;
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
      replace.hidden = !replaceScope || !salvage.hidden;
      replace.disabled = !canRestore();
    } catch (error) {
      if (open() && request === revision) fail(error);
    }
  }

  input.addEventListener("change", async () => {
    const request = ++revision;
    const file = input.files?.[0];
    backup = undefined;
    replaceScope = undefined;
    replace.hidden = true;
    plan = undefined;
    summary.hidden = differences.hidden = salvage.hidden = merge.hidden = true;
    while (salvage.children.length > 1) salvage.lastChild!.remove();
    status.textContent = file ? "Checking format and checksums…" : "";
    if (!file) return;
    try {
      const inspected = await inspectBackup(file);
      if (!open() || request !== revision) return;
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
        if (scope.kind !== "puzzle") replaceScope = scope;
        else if (scope.artwork !== null)
          replaceScope = { ...scope, artwork: scope.artwork };
        else
          summary.textContent +=
            " This file omits the photo identity. Merge is available for its intact history.";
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
      if (open() && request === revision) fail(error);
    }
  });

  function showRecovery() {
    const next = replacePlan!;
    localCopy = free === undefined || next.bytes <= free;
    space.textContent = `Estimated space needed ${sizeText(next.bytes)} with a ${sizeText(next.copyBytes)} safety copy. ${free === undefined ? "Available space could not be estimated." : `About ${sizeText(free)} available.`}`;
    recovery.textContent = localCopy
      ? "Pieceglade keeps an undo copy on this device for seven days while the affected saves stay unchanged."
      : `The safety copy needs about ${sizeText(Math.max(0, next.bytes - (free ?? 0)))} more space. Free space in Storage or export a recovery backup before replacing.`;
    exportButton.hidden = localCopy;
  }

  replace.addEventListener("click", async () => {
    const scope = replaceScope;
    if (busy || !scope || !canRestore()) return;
    lock(true);
    status.textContent = "Checking what would be replaced…";
    try {
      [replacePlan, free] = await Promise.all([
        planBackupMerge(entries, pinRevision, scope.kind, undefined, true, {
          scope,
        }),
        availableSpace(),
      ]);
      if (!replacePlan.changed) {
        status.textContent = "There is no saved data to replace.";
        return;
      }
      const affected = replacePlan.loss!;
      const target =
        scope.kind === "everything"
          ? "all players on this device"
          : scope.kind === "player"
            ? affected.player
            : `${affected.puzzle} for ${affected.player}`;
      const counts = [
        affected.boards && countLabel(affected.boards, "saved board"),
        affected.finishes &&
          countLabel(affected.finishes, "finish", "finishes"),
        affected.photos &&
          countLabel(affected.photos, "photo to remove", "photos to remove"),
        affected.originals &&
          countLabel(
            affected.originals,
            "uncropped original to remove",
            "uncropped originals to remove",
          ),
        affected.awards && countLabel(affected.awards, "achievement"),
        affected.favourites && countLabel(affected.favourites, "favourite"),
        affected.profiles && countLabel(affected.profiles, "player profile"),
      ].filter(Boolean);
      loss.textContent = counts.length
        ? `Replacing ${target} clears ${counts.join(", ")} before loading the backup.`
        : `Replace the saved data for ${target} with this backup.`;
      const examples = [...affected.boardsShown, ...affected.photosShown];
      if (examples.length)
        loss.textContent += ` Affected saves include ${examples.join(", ")}.`;
      if (affected.settings)
        loss.textContent +=
          " This includes player preferences such as appearance and puzzle defaults.";
      if (scope.kind === "player")
        loss.textContent +=
          " Shared family photos stay available to other players.";
      replacement.hidden = confirm.hidden = false;
      replace.hidden =
        merge.hidden =
        differences.hidden =
        summary.hidden =
          true;
      input.parentElement!.hidden = true;
      status.textContent = "";
      showRecovery();
      replacement.querySelector("h3")!.focus();
    } catch (error) {
      fail(error);
    } finally {
      lock(false);
    }
  });

  exportButton.addEventListener("click", async () => {
    const scope = replaceScope;
    if (busy || !scope || !replacePlan || !canRestore()) return;
    lock(true);
    exported = undefined;
    verified = undefined;
    proof.value = "";
    proofLabel.hidden = true;
    status.textContent = "Preparing recovery backup…";
    try {
      const current = await prepareBackup(scope, true, pinRevision);
      const checked = await inspectBackup(current.file);
      const checkedPlan = await planBackupMerge(
        entries,
        pinRevision,
        scope.kind,
        undefined,
        true,
        {
          scope,
          recovery: checked.items,
        },
      );
      if (checkedPlan.stamp !== replacePlan.stamp) throw new TableConflict();
      if (
        checked.damaged ||
        !checked.envelopeIntact ||
        !checkedPlan.covered ||
        (checked.scope.kind === "puzzle" && checked.scope.artwork === null)
      ) {
        status.textContent =
          "A backup file cannot recover all of the data this replacement would remove. Free up space for an on-device safety copy.";
        return;
      }
      if (
        !(await current.deliver(() => {
          const url = URL.createObjectURL(current.file);
          const link = document.createElement("a");
          link.href = url;
          link.download = current.filename;
          dialog.append(link);
          link.click();
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
        }))
      )
        throw new TableConflict();
      exported = current;
      proofLabel.hidden = false;
      recovery.textContent =
        "Anyone with the unencrypted recovery file can read its saved data and permitted photos. Keep it somewhere you trust.";
      status.textContent = `Download requested for ${current.filename}. Reopen the saved file to verify your copy.`;
    } catch (error) {
      fail(error);
    } finally {
      lock(false);
    }
  });

  proof.addEventListener("change", async () => {
    const file = proof.files?.[0];
    if (!file || !exported || busy) return;
    lock(true);
    verified = undefined;
    try {
      if (
        file.size !== exported.file.size ||
        (await file.text()) !== (await exported.file.text())
      ) {
        status.textContent =
          "Choose the recovery file just exported from this preview.";
        return;
      }
      verified = (await inspectBackup(file)).items;
      status.textContent =
        "Recovery file verified. After replacement, recovery requires restoring that file. On-device undo will be unavailable.";
    } catch (error) {
      fail(error);
    } finally {
      lock(false);
    }
  });

  confirm.addEventListener("click", async () => {
    const scope = replaceScope;
    if (
      busy ||
      !replacePlan ||
      !scope ||
      !canRestore() ||
      (!localCopy && !verified)
    )
      return;
    lock(true);
    status.textContent = "Replacing saved data…";
    try {
      const result = await planBackupMerge(
        entries,
        pinRevision,
        scope.kind,
        replacePlan.stamp,
        localCopy,
        {
          scope,
          recovery: verified,
        },
      );
      restoreId = result.restoreId;
      replaced = saved = true;
      replacement.hidden = confirm.hidden = differences.hidden = true;
      summary.hidden = false;
      undo.hidden = !localCopy;
      status.textContent = localCopy
        ? "Backup replaced saved data. Undo from here or from Storage for seven days if the affected saves stay unchanged."
        : "Backup replaced saved data. On-device undo is unavailable. To recover your previous saves, open the verified recovery file in Restore from a backup and choose Replace. That replacement needs its own safety copy or verified export.";
      cancel.textContent = "Done";
    } catch (error) {
      if (
        error instanceof DOMException &&
        error.name === "QuotaExceededError"
      ) {
        status.textContent =
          "There was not enough space. No saved data changed.";
        if (localCopy) {
          localCopy = false;
          exportButton.hidden = false;
          recovery.textContent =
            "Free space in Storage or export a recovery backup to continue.";
        }
      } else {
        replacePlan = undefined;
        fail(error);
      }
    } finally {
      lock(false);
      if (saved) cancel.focus();
    }
  });

  function lock(pending: boolean) {
    busy = pending;
    input.disabled =
      cancel.disabled =
      undo.disabled =
      salvage.disabled =
        pending;
    merge.disabled = pending || !plan?.changed || !canRestore();
    replace.disabled = pending || !canRestore();
    confirm.disabled =
      pending || !replacePlan || (!localCopy && !verified) || !canRestore();
    exportButton.disabled = pending || !replacePlan;
    proof.disabled = pending;
  }
  merge.addEventListener("click", async () => {
    if (busy || !backup || !plan?.changed || !canRestore()) return;
    lock(true);
    status.textContent = "Merging backup…";
    try {
      restoreId = (
        await planBackupMerge(
          entries,
          pinRevision,
          backup.scope.kind,
          plan.stamp,
          safety,
        )
      ).restoreId;
      saved = true;
      plan = undefined;
      replace.hidden =
        merge.hidden =
        salvage.hidden =
        differences.hidden =
          true;
      root.querySelector<HTMLElement>(".restore-file")!.hidden = true;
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
    if (busy || !restoreId || !canRestore()) return;
    lock(true);
    try {
      await undoBackupMerge(pinRevision, restoreId);
      undo.hidden = true;
      status.textContent = replaced
        ? "Backup replacement undone."
        : "Backup merge undone.";
    } catch {
      status.textContent =
        "The undo copy expired or saved data changed after the restore.";
    } finally {
      lock(false);
      cancel.focus();
    }
  });
  cancel.addEventListener("click", () => {
    if (!busy) close();
  });
  return { busy: () => busy, saved: () => saved };
}
