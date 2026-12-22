import type { TableAccessibility } from "./table-accessibility";
import { appearances, defaultLook } from "./appearance";
import { bindPreferences, preferencesFields } from "./appearance-form";
import { grownUpGate, profilePrivacy } from "./grown-up-gate";
import { avatars, profileLimit, type Profile } from "./guest-save";

const avatarIcons = ["🦕", "🚀", "🐰", "🦊", "🐢", "🦋"];

export function avatar(name: Profile["avatar"]) {
  const index = avatars.indexOf(name);
  return `<span class="player-avatar avatar-${index}" aria-hidden="true">${avatarIcons[index]}</span>`;
}

export const guestAvatar =
  '<span class="player-avatar guest-avatar" aria-hidden="true">👤</span>';

export function dismissPlayerMenu(menu: HTMLDialogElement) {
  if (!menu.dispatchEvent(new Event("cancel", { cancelable: true })))
    return false;
  menu.close();
  return true;
}

export function playerPicker(
  opener: HTMLButtonElement,
  profiles: Profile[],
  active: string | null,
  actions: {
    select: (id: string | null) => Promise<void>;
    create: (
      profile: Omit<Profile, "id">,
      keepGuest: boolean,
      pinRevision: number,
    ) => Promise<void>;
  },
  keepGuest: boolean,
  guestLook = defaultLook,
  guestAccessibility?: TableAccessibility,
) {
  const dialog = document.createElement("dialog");
  const anchor = opener.closest(".player-menu-anchor");
  dialog.id = "player-picker";
  dialog.setAttribute("aria-labelledby", "player-dialog-title");
  dialog.addEventListener("close", () => {
    // Changing between the menu and form reopens the same dialog.
    if (!dialog.open) {
      opener.setAttribute("aria-expanded", "false");
      dialog.remove();
    }
  });
  dialog.addEventListener("keydown", (event) => {
    if (!dialog.classList.contains("player-menu")) return;
    if (event.key === "Escape") {
      event.preventDefault();
      dismissPlayerMenu(dialog);
      if (!dialog.open) opener.focus({ preventScroll: true });
    } else if (
      (event.key === "ArrowDown" || event.key === "ArrowUp") &&
      event.target instanceof HTMLButtonElement &&
      event.target.matches(".player-card")
    ) {
      const adjacent =
        event.key === "ArrowDown"
          ? event.target.nextElementSibling
          : event.target.previousElementSibling;
      if (adjacent instanceof HTMLButtonElement) {
        event.preventDefault();
        adjacent.focus();
      }
    }
  });
  dialog.addEventListener("focusout", (event) => {
    if (
      dialog.classList.contains("player-menu") &&
      event.relatedTarget instanceof HTMLElement &&
      !anchor?.contains(event.relatedTarget) &&
      !document.querySelector("dialog:modal")
    )
      dismissPlayerMenu(dialog);
  });
  let pending = false;
  dialog.addEventListener("cancel", (event) => {
    if (pending) event.preventDefault();
  });

  async function run(action: () => Promise<void>, message: string) {
    if (pending) return;
    pending = true;
    const activeControl = document.activeElement;
    const controls = Array.from(
      dialog.querySelectorAll<
        HTMLInputElement | HTMLButtonElement | HTMLSelectElement
      >("button:enabled, input:enabled, select:enabled"),
    );
    controls.forEach((control) => (control.disabled = true));
    const feedback = dialog.querySelector<HTMLElement>(".player-feedback")!;
    feedback.textContent = message;
    try {
      await action();
      if (dialog.open) dialog.close();
    } catch (error) {
      controls.forEach((control) => (control.disabled = false));
      feedback.textContent =
        error instanceof Error ? error.message : "Try again.";
      if (
        activeControl instanceof HTMLElement &&
        dialog.contains(activeControl)
      )
        activeControl.focus();
    } finally {
      pending = false;
    }
  }

  function list() {
    if (!anchor) return;
    if (dialog.open) dialog.close();
    dialog.className = "player-dialog player-menu home-panel";
    dialog.innerHTML = `
      <h2 id="player-dialog-title">Who’s playing?</h2>
      <div class="player-list"></div>
      <div class="player-actions">
        <button class="secondary add-player" ${profiles.length >= profileLimit ? "disabled" : ""}>Add a player</button>
        <button class="secondary grown-ups-entry">Grown-ups</button>
        <button class="secondary close-players">Close</button>
      </div>
      ${profiles.length >= profileLimit ? '<p class="player-limit">All eight player profiles are in use.</p>' : ""}
      <p class="player-feedback" role="status"></p>
      <p class="player-privacy">${profilePrivacy}</p>`;
    const cards = dialog.querySelector(".player-list")!;
    for (const player of [...profiles, null]) {
      const isCurrent = (player?.id ?? null) === active;
      const button = document.createElement("button");
      button.className = player ? "player-card" : "player-card guest-card";
      if (isCurrent) button.setAttribute("aria-current", "true");
      button.innerHTML = `${player ? avatar(player.avatar) : guestAvatar}
        <strong></strong><small>${isCurrent ? "Current player" : player ? appearances[player.look?.appearance ?? defaultLook.appearance].name : "Play without a profile"}</small>`;
      button.querySelector("strong")!.textContent = player?.name ?? "Guest";
      button.addEventListener("click", () => {
        if (isCurrent) dialog.close();
        else
          void run(
            () => actions.select(player?.id ?? null),
            "Switching player…",
          );
      });
      cards.append(button);
    }
    dialog
      .querySelector(".add-player")!
      .addEventListener("click", () => void openForm(false));
    dialog
      .querySelector(".grown-ups-entry")!
      .addEventListener("click", () => void grownUpGate("settings"));
    dialog
      .querySelector(".close-players")!
      .addEventListener("click", () => dismissPlayerMenu(dialog));
    anchor.append(dialog);
    const page = anchor.closest(".appearance-page");
    const scrollport =
      page && getComputedStyle(page).overflowY === "auto"
        ? page.getBoundingClientRect()
        : undefined;
    const bottom = Math.min(window.innerHeight, scrollport?.bottom ?? Infinity);
    const height = bottom - Math.max(0, scrollport?.top ?? 0);
    const available = bottom - opener.getBoundingClientRect().bottom - 16;
    dialog.style.setProperty("--player-menu-room", `${available}px`);
    dialog.style.setProperty("--player-menu-preferred", `${height * 0.75}px`);
    opener.focus({ preventScroll: true });
    dialog.show();
    opener.setAttribute("aria-expanded", "true");
    if (dialog.getBoundingClientRect().bottom > bottom)
      dialog.scrollIntoView({ block: "nearest" });
    dialog
      .querySelector<HTMLButtonElement>(".player-card")!
      .focus({ preventScroll: true });
  }

  async function openForm(converting: boolean) {
    const pinRevision = await grownUpGate("add");
    if (!opener.isConnected || (!converting && !dialog.open)) return;
    if (pinRevision !== undefined) form(converting, pinRevision);
  }

  function form(converting: boolean, pinRevision: number) {
    if (dialog.open) dialog.close();
    opener.setAttribute("aria-expanded", "false");
    dialog.className = "player-dialog";
    document.body.append(dialog);
    const initial = {
      look: converting ? guestLook : defaultLook,
      accessibility: converting ? guestAccessibility : undefined,
    };
    dialog.innerHTML = `
      <h2 id="player-dialog-title">${converting ? "Keep Guest as a profile" : "New player"}</h2>
      ${converting ? "<p>Your Guest table and its recovery copy will move to this player.</p>" : ""}
      <form class="player-form new-player-form">
        <div class="player-identity">
        <label for="player-name">Name</label>
        <input id="player-name" name="name" maxlength="40" required autocomplete="off" />
        <fieldset><legend>Picture</legend><div class="avatar-options">
          ${avatars.map((name, index) => `<label><input type="radio" name="avatar" value="${name}" aria-label="${name}" ${index === 0 ? "checked" : ""} />${avatar(name)}</label>`).join("")}
        </div></fieldset>
        </div>
        ${preferencesFields(initial, true)}
        <p class="player-feedback" id="player-form-status" role="status"></p>
        <div class="player-actions">
          <button type="button" class="secondary cancel-player">Cancel</button>
          <button type="submit" class="primary">${converting ? "Keep Guest table" : "Create player"}</button>
        </div>
      </form>`;
    const nameInput = dialog.querySelector<HTMLInputElement>("#player-name")!;
    nameInput.setAttribute("aria-describedby", "player-form-status");
    dialog.querySelector(".cancel-player")!.addEventListener("click", () => {
      if (converting) dialog.close();
      else list();
    });
    const playerForm = dialog.querySelector("form")!;
    const readPreferences = bindPreferences(playerForm, initial, true);
    playerForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget as HTMLFormElement);
      const profile = {
        name: nameInput.value,
        avatar: fields.get("avatar") as Profile["avatar"],
        ...readPreferences(),
      };
      void run(
        () => actions.create(profile, converting, pinRevision),
        "Saving player…",
      );
    });
    opener.focus({ preventScroll: true });
    dialog.showModal();
    nameInput.focus();
  }

  if (keepGuest) {
    if (profiles.length < profileLimit) void openForm(true);
  } else list();
}
