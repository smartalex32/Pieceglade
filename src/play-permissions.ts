import { savePlayPermissions, type Profile } from "./guest-save";
import { gridPresets } from "./puzzle-grids";
import type { PlayPermissions } from "./play-rules";

export function editPlayPermissions(
  player: Profile,
  pinRevision: number,
  onSaved: (player: Profile) => void,
) {
  const initial = player.permissions ?? {};
  const pieceLimits = new Set(gridPresets.map(({ count }) => count));
  // A preset can change without changing the limit a grown-up chose.
  if (initial.maxPieces !== undefined) pieceLimits.add(initial.maxPieces);
  const startingChoices = {
    ...initial,
    photos: initial.photos ?? "allow",
    photoSharing: initial.photoSharing ?? "grown-ups",
    photoBackups: initial.photoBackups ?? "grown-ups",
    keepPhotoOriginals: initial.keepPhotoOriginals !== false,
    allowTurning: initial.allowTurning === false ? false : undefined,
    allowTimer: initial.allowTimer === false ? false : undefined,
    requireGhost: initial.requireGhost === true ? true : undefined,
  };
  const dialog = document.createElement("dialog");
  dialog.className = "player-dialog appearance-dialog permissions-dialog";
  dialog.setAttribute("aria-labelledby", "permissions-title");
  dialog.innerHTML = `<h2 id="permissions-title">Play permissions</h2>
    <p class="permissions-player"></p>
    <form class="player-form">
      <div class="preference-grid">
      <div class="preference-column">
      <fieldset class="play-profile-options">
        <legend>Rules and required help</legend>
        <label>Maximum pieces <select name="maxPieces">
          <option value="">All sizes</option>
          ${[...pieceLimits]
            .sort((a, b) => a - b)
            .map((count) => `<option>${count}</option>`)
            .join("")}
        </select></label>
        <label class="puzzle-setting-switch"><input type="checkbox" role="switch" name="allowTurning"> Allow turning on new puzzles</label>
        <label class="puzzle-setting-switch"><input type="checkbox" role="switch" name="allowTimer"> Allow timer display</label>
        <label>Break reminder <select name="breakAfterMinutes">
          <option value="">Off</option>
          ${[15, 30, 60].map((minutes) => `<option value="${minutes}">${minutes} active minutes</option>`).join("")}
        </select></label>
        <label class="puzzle-setting-switch"><input type="checkbox" role="switch" name="requireGhost"> Keep at least a Faint ghost</label>
        <label>Hints <select name="hints">
          <option value="">Player choice</option><option value="required">Keep on</option><option value="off">Keep off</option>
        </select></label>
      </fieldset>
      </div>
      <div class="preference-column">
      <fieldset class="play-profile-options">
        <legend>Photos</legend>
        <label>Make photo puzzles <select name="photos">
          <option value="allow">Allow</option>
          <option value="ask">Ask each time</option>
          <option value="off">Off</option>
        </select></label>
        <p>Turning creation off keeps saved photo puzzles playable.</p>
        <label>Share with the family <select name="photoSharing">
          <option value="grown-ups">Grown-ups only</option>
          <option value="anyone">Anyone</option>
          <option value="off">Off</option>
        </select></label>
        <label>Backups that contain photos <select name="photoBackups">
          <option value="grown-ups">Grown-ups only</option>
          <option value="anyone">Anyone</option>
          <option value="never">Never include photos</option>
        </select></label>
        <label class="puzzle-setting-switch"><input type="checkbox" role="switch" name="keepPhotoOriginals"> Keep uncropped photos saved earlier</label>
        <p>New photo puzzles keep only the crop.</p>
        <label class="confirm-originals" hidden><input type="checkbox" name="confirmOriginals"><span>Remove kept uncropped photos for this player. Their puzzle crops stay playable.</span></label>
      </fieldset>
      </div>
      </div>
      <div class="permissions-footer">
        <p>Open puzzles keep their size and turning. Required help applies to open puzzles too.</p>
        <p class="player-feedback" role="status"></p>
        <div class="player-actions">
          <button type="button" class="secondary cancel-permissions">Cancel</button>
          <button type="submit" class="primary">Save permissions</button>
        </div>
      </div>
    </form>`;
  dialog.querySelector(".permissions-player")!.textContent = player.name;
  const form = dialog.querySelector("form")!;
  const field = (name: string) =>
    form.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
  field("photos").value = startingChoices.photos;
  field("photoSharing").value = startingChoices.photoSharing;
  field("photoBackups").value = startingChoices.photoBackups;
  const originals = field("keepPhotoOriginals");
  const confirmOriginals = field("confirmOriginals");
  const confirmLabel = form.querySelector<HTMLElement>(".confirm-originals")!;
  originals.checked = startingChoices.keepPhotoOriginals;
  originals.addEventListener("change", () => {
    confirmLabel.hidden =
      originals.checked || !startingChoices.keepPhotoOriginals;
    confirmOriginals.checked = false;
    confirmOriginals.required = !confirmLabel.hidden;
  });
  field("maxPieces").value = initial.maxPieces?.toString() ?? "";
  field("breakAfterMinutes").value =
    initial.breakAfterMinutes?.toString() ?? "";
  field("hints").value = initial.hints ?? "";
  field("allowTurning").checked = initial.allowTurning !== false;
  field("allowTimer").checked = initial.allowTimer !== false;
  field("requireGhost").checked = initial.requireGhost === true;
  const controls = form.querySelectorAll<
    HTMLInputElement | HTMLSelectElement | HTMLButtonElement
  >("input, select, button");
  let pending = false;
  dialog
    .querySelector(".cancel-permissions")!
    .addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  dialog.addEventListener("cancel", (event) => {
    if (pending) event.preventDefault();
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (pending) return;
    const edited: PlayPermissions = {
      breakAfterMinutes: Number(field("breakAfterMinutes").value) || undefined,
      photos: field("photos").value as PlayPermissions["photos"],
      photoSharing: field("photoSharing")
        .value as PlayPermissions["photoSharing"],
      photoBackups: field("photoBackups")
        .value as PlayPermissions["photoBackups"],
      keepPhotoOriginals: originals.checked,
      maxPieces: Number(field("maxPieces").value) || undefined,
      hints: (field("hints").value || undefined) as PlayPermissions["hints"],
      allowTurning: field("allowTurning").checked ? undefined : false,
      allowTimer: field("allowTimer").checked ? undefined : false,
      requireGhost: field("requireGhost").checked ? true : undefined,
    };
    pending = true;
    controls.forEach((control) => {
      control.disabled = true;
    });
    try {
      const saved = await savePlayPermissions(
        player.id,
        startingChoices,
        edited,
        pinRevision,
        confirmOriginals.checked,
      );
      dialog.close();
      onSaved(saved);
    } catch (error) {
      dialog.querySelector(".player-feedback")!.textContent =
        error instanceof Error ? error.message : "Could not save permissions.";
      pending = false;
      controls.forEach((control) => {
        control.disabled = false;
      });
    }
  });
  document.body.append(dialog);
  dialog.showModal();
}
