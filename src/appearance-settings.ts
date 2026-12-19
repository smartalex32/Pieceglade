import type { PlayerPreferences } from "./guest-save";
import type { PlayPermissions } from "./play-rules";
import { bindPreferences, preferencesFields } from "./appearance-form";

export function appearanceSettings(
  player: PlayerPreferences,
  named: boolean,
  save: (preferences: PlayerPreferences) => Promise<void>,
  onSaved: () => void,
  permissions?: PlayPermissions,
) {
  const dialog = document.createElement("dialog");
  dialog.className = "player-dialog appearance-dialog";
  dialog.setAttribute("aria-labelledby", "appearance-title");
  dialog.innerHTML = `<h2 id="appearance-title" tabindex="-1" autofocus>Player preferences</h2>
    <form class="player-form">
      ${preferencesFields(player, named, permissions, false)}
      <p class="player-feedback" role="status"></p>
      <div class="player-actions">
        <button class="secondary cancel-preferences" type="button">Cancel</button>
        <button class="primary" type="submit">Save preferences</button>
      </div>
    </form>`;
  const form = dialog.querySelector("form")!;
  const feedback = dialog.querySelector(".player-feedback")!;
  const controls = form.querySelectorAll(
    "input:not(:disabled), select:not(:disabled), button:not(:disabled)",
  );
  const readPreferences = bindPreferences(form, player);
  let pending = false;
  dialog.addEventListener("close", () => dialog.remove());
  dialog.addEventListener("cancel", (event) => {
    if (pending) event.preventDefault();
  });
  form
    .querySelector(".cancel-preferences")!
    .addEventListener("click", () => dialog.close());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (pending) return;
    pending = true;
    controls.forEach((control) => control.setAttribute("disabled", ""));
    feedback.textContent = "Saving preferences…";
    try {
      await save(readPreferences());
      dialog.close();
      onSaved();
    } catch (error) {
      pending = false;
      controls.forEach((control) => control.removeAttribute("disabled"));
      feedback.textContent =
        error instanceof Error ? error.message : "Try again.";
      form.querySelector<HTMLButtonElement>('[type="submit"]')!.focus();
    }
  });
  document.body.append(dialog);
  dialog.showModal();
}
