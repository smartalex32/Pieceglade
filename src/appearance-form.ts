import {
  accessibilityFields,
  readAccessibilityFields,
} from "./table-accessibility";
import { appearances, type Appearance, type Look } from "./appearance";
import {
  ageBands,
  type HelpDefaults,
  type PlayerPreferences,
} from "./guest-save";

import type { PlayPermissions } from "./play-rules";

function suggest(age: PlayerPreferences["age"]) {
  if (!age) return undefined;
  const index = ageBands.indexOf(age);
  const appearance: Appearance =
    index <= 3 ? "playful" : index === 4 ? "adventure" : "classic";
  const help = {
    ghost: "Faint",
    turning: false,
  } as const satisfies HelpDefaults;
  return { appearance, help };
}

export function appearanceChoices(selected: Appearance) {
  return `      <fieldset><legend>Look and feel</legend><div class="appearance-options">
        ${Object.entries(appearances)
          .map(
            ([
              id,
              appearance,
            ]) => `<label class="appearance-choice sample-${id}">
          <input type="radio" name="appearance" value="${id}" ${id === selected ? "checked" : ""} />
          <span class="appearance-swatch" aria-hidden="true"></span>
          <span class="appearance-name">${appearance.name}</span>
        </label>`,
          )
          .join("")}
      </div></fieldset>`;
}

export function preferencesFields(
  player: PlayerPreferences,
  named: boolean,
  permissions?: PlayPermissions,
  creating = true,
) {
  const timer = permissions?.allowTimer !== false;
  const agePicker = `<div class="age-preferences">
      <fieldset><legend>How old? <span>Optional, only for suggestions</span></legend><div class="age-options">
        ${[...ageBands, "Skip"].map((age) => `<label><input type="radio" name="age" value="${age === "Skip" ? "" : age}" ${age === (player.age ?? "Skip") ? "checked" : ""} /><span>${age}</span></label>`).join("")}
      </div></fieldset>
      <div class="age-suggestions" hidden>
        <p class="age-summary" aria-live="polite"></p>
        <button class="secondary" type="button">Use these suggestions</button>
      </div>
    </div>`;
  const look = `<div class="look-preferences">
      ${appearanceChoices(player.look.appearance)}
    </div>`;
  const puzzle = `<fieldset class="play-profile-options" ${creating ? "hidden" : ""}>
      <legend>While puzzling</legend>
      <label><input type="checkbox" role="switch" name="showTimer" ${timer ? "" : 'disabled aria-describedby="timer-limit"'} ${timer && player.showTimer !== false ? "checked" : ""}> Show timer</label>
      ${timer ? "" : '<small id="timer-limit">Timer display is off for this player.</small>'}
      <label><input type="checkbox" name="trackTime" aria-describedby="tracking-description" ${player.trackTime === false ? "" : "checked"}> Track active play time</label>
      <small id="tracking-description">Breaks don’t count. Turning this off keeps recorded time.</small>
      <label><input type="checkbox" name="performanceAnalytics" aria-describedby="performance-description" ${player.performanceAnalytics === false ? "" : "checked"}> Performance analytics</label>
      <small id="performance-description">Compare your pace on this device.</small>
    </fieldset>`;
  const access = accessibilityFields(player.accessibility);
  if (creating) return `${named ? agePicker : ""}${puzzle}${look}${access}`;
  return `<div class="preference-grid">
      <div class="preference-column">${look}${named ? agePicker : ""}</div>
      <div class="preference-column">${puzzle}${access}</div>
    </div>`;
}

export function bindPreferences(
  form: HTMLFormElement,
  initial: PlayerPreferences,
  creating = false,
) {
  let look = { ...initial.look };
  let help = initial.help;
  let showTimer = initial.showTimer;
  let trackTime = initial.trackTime;
  let performanceAnalytics = initial.performanceAnalytics;
  let appearanceEdited = false;
  let helpEdited = false;
  const appearance = form.elements.namedItem("appearance") as RadioNodeList;
  const age = form.elements.namedItem("age") as RadioNodeList | null;
  const suggestion = form.querySelector<HTMLElement>(".age-suggestions");
  const currentAge = () =>
    (age?.value || undefined) as PlayerPreferences["age"];

  function showLook() {
    appearance.value = look.appearance;
  }

  function showSuggestion() {
    if (!suggestion) return;
    const proposal = suggest(currentAge());
    suggestion.hidden =
      !proposal ||
      (!creating && initial.help !== undefined && currentAge() === initial.age);
    if (!proposal || suggestion.hidden) return;
    suggestion.querySelector(".age-summary")!.textContent =
      `Suggested for age ${currentAge()}: ${appearances[proposal.appearance].name}, ${proposal.help.ghost.toLowerCase()} ghost.`;
  }

  suggestion?.querySelector("button")!.addEventListener("click", () => {
    const proposal = suggest(currentAge());
    if (!proposal) return;
    look.appearance = proposal.appearance;
    help = proposal.help;
    appearanceEdited = true;
    helpEdited = true;
    showLook();
  });

  form.addEventListener("change", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    if (input.name === "showTimer") showTimer = input.checked;
    if (input.name === "trackTime") trackTime = input.checked;
    if (input.name === "performanceAnalytics")
      performanceAnalytics = input.checked;
    if (input.name === "age") {
      if (creating) {
        const proposal = suggest(currentAge());
        if (!appearanceEdited)
          look.appearance = proposal?.appearance ?? initial.look.appearance;
        if (!helpEdited) help = proposal?.help;
        showLook();
      }
      showSuggestion();
    }
    if (input.name === "appearance") {
      appearanceEdited = true;
      look.appearance = appearance.value as Appearance;
      showLook();
    }
  });
  showLook();
  showSuggestion();

  return (): PlayerPreferences => ({
    age: currentAge(),
    look,
    help,
    pinnedMode: initial.pinnedMode,
    showTimer,
    trackTime,
    performanceAnalytics,
    accessibility: readAccessibilityFields(form, initial.accessibility),
  });
}
