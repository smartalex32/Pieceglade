import {
  accessibilityFields,
  readAccessibilityFields,
} from "./table-accessibility";
import {
  appearances,
  resolveLook,
  type Appearance,
  type Look,
} from "./appearance";
import {
  ageBands,
  type HelpDefaults,
  type PlayerPreferences,
} from "./guest-save";

import { snapStrengths } from "./attempt-layout";
import { gridPresets, tableModes } from "./puzzle-grids";
import {
  ghostLevels,
  type PlayPermissions,
  type TableMode,
} from "./play-rules";
const sizes = [4, 12, 24, 48, 70, 108, 150] as const;

function suggest(age: PlayerPreferences["age"]) {
  if (!age) return undefined;
  const index = ageBands.indexOf(age);
  const appearance: Appearance =
    index <= 3 ? "playful" : index === 4 ? "adventure" : "classic";
  const help = {
    snap: index <= 3 ? "Gentle" : "Normal",
    ghost: "Faint",
    turning: false,
    pieces: sizes[index],
  } as const satisfies HelpDefaults;
  return { appearance, help };
}

function options(values: readonly (number | string)[]) {
  return values.map((value) => `<option>${value}</option>`).join("");
}

export function preferencesFields(
  player: PlayerPreferences,
  named: boolean,
  permissions?: PlayPermissions,
  creating = true,
) {
  const cap = permissions?.maxPieces;
  const timer = permissions?.allowTimer !== false;
  const section = (title: string, fields: string) =>
    creating
      ? fields
      : `<details class="preference-section"><summary>${title}</summary><div class="preference-fields">${fields}</div></details>`;
  return `
    ${
      named
        ? section(
            "Age suggestions",
            `<div class="age-preferences">
      <fieldset><legend>How old? <span>Optional, only for suggestions</span></legend><div class="age-options">
        ${[...ageBands, "Skip"].map((age) => `<label><input type="radio" name="age" value="${age === "Skip" ? "" : age}" ${age === (player.age ?? "Skip") ? "checked" : ""} /><span>${age}</span></label>`).join("")}
      </div></fieldset>
      <div class="age-suggestions" hidden>
        <p class="age-summary" aria-live="polite"></p>
        <button class="secondary" type="button">Use these suggestions</button>
      </div>

    </div>`,
          )
        : ""
    }
    ${section(
      "Puzzle setup",
      `<fieldset class="play-profile-options help-defaults" ${creating ? "hidden" : ""}>
      <legend>Starting help preferences</legend>
      <label>Table mode <select name="pinnedMode"><option value="">By puzzle size</option>${options(tableModes)}</select></label>
      <label>Snap <select name="snap"><option value="">Table default</option>${options(snapStrengths)}</select></label>
      <label>Ghost <select name="ghost"><option value="">Table default</option>${options(ghostLevels)}</select></label>
      <label>Outlines <select name="outlines"><option value="">Table default</option>${options(["On", "Off"])}</select></label>
      <label>Hints <select name="hints"><option value="">Table default</option>${options(["On", "Off"])}</select></label>
      <label>Turning <select name="turning" ${permissions?.allowTurning === false ? 'disabled aria-describedby="turning-limit"' : ""}><option>Off</option><option>On</option></select></label>
      ${permissions?.allowTurning === false ? '<small id="turning-limit">Turning is off for new puzzles.</small>' : ""}
      <label>Start at <select name="pieces" aria-label="Starting piece count" ${cap !== undefined ? 'aria-describedby="piece-default-limit"' : ""}><option value="">4 pieces</option>${gridPresets.map(({ count }) => `<option value="${count}" ${cap !== undefined && count > cap ? "disabled" : ""}>${count}${cap !== undefined && count > cap ? " · above limit" : ""}</option>`).join("")}</select></label>
      ${cap !== undefined ? `<small id="piece-default-limit">New puzzles can use up to ${cap.toLocaleString("en-US")} pieces.</small>` : ""}
      <label><input type="checkbox" name="showTimer" ${timer ? "" : 'disabled aria-describedby="timer-limit"'}> Show timer</label>
      ${timer ? "" : '<small id="timer-limit">Timer display is off for this player.</small>'}
    </fieldset>`,
    )}
    ${section(
      "Privacy",
      `<fieldset class="play-profile-options" ${creating ? "hidden" : ""}>
      <legend>Privacy</legend>
      <label><input type="checkbox" name="trackTime" aria-describedby="tracking-description" ${player.trackTime === false ? "" : "checked"}> Track active play time</label>
      <small id="tracking-description">Studying the reference counts. Breaks and background time are excluded. Turning tracking off keeps time already recorded.</small>
      <label><input type="checkbox" name="performanceAnalytics" aria-describedby="performance-description" ${player.performanceAnalytics === false ? "" : "checked"}> Performance analytics</label>
      <small id="performance-description">See your pace and compare your fully timed finishes with the same grid, turning and help tier. Calculated on this device.</small>
    </fieldset>`,
    )}
    ${section(
      "Look and feel",
      `<div class="look-preferences">
      <fieldset><legend>Look and feel</legend><div class="appearance-options">
        ${Object.entries(appearances)
          .map(
            ([
              id,
              appearance,
            ]) => `<label class="appearance-choice sample-${id}">
          <input type="radio" name="appearance" value="${id}" ${id === player.look.appearance ? "checked" : ""} />
          <span class="appearance-swatch" aria-hidden="true"></span>
          <span class="appearance-name">${appearance.name}</span>
          <small>${appearance.description}</small>
        </label>`,
          )
          .join("")}
      </div></fieldset>
      <div class="appearance-toggles">
        <label><input type="checkbox" name="nubbin" /> Show Nubbin</label>
        <label><input type="checkbox" name="rewards" /> <span class="reward-label">Show rewards</span></label>
        <label><input type="checkbox" name="celebrations" /> Show celebrations</label>
      </div>
    </div>`,
    )}
    ${section("Table accessibility", accessibilityFields(player.accessibility))}`;
}

export function bindPreferences(
  form: HTMLFormElement,
  initial: PlayerPreferences,
  creating = false,
) {
  let look = { ...initial.look };
  let help = initial.help;
  let pinnedMode = initial.pinnedMode;
  let showTimer = initial.showTimer;
  let trackTime = initial.trackTime;
  let performanceAnalytics = initial.performanceAnalytics;
  let appearanceEdited = false;
  let helpEdited = false;
  const appearance = form.elements.namedItem("appearance") as RadioNodeList;
  const age = form.elements.namedItem("age") as RadioNodeList | null;
  const nubbin = form.querySelector<HTMLInputElement>('[name="nubbin"]')!;
  const rewards = form.querySelector<HTMLInputElement>('[name="rewards"]')!;
  const celebrations = form.querySelector<HTMLInputElement>(
    '[name="celebrations"]',
  )!;
  const rewardLabel = form.querySelector(".reward-label")!;
  const suggestion = form.querySelector<HTMLElement>(".age-suggestions");
  const helpFields = form.querySelector<HTMLFieldSetElement>(".help-defaults");
  const field = (name: string) =>
    form.querySelector<HTMLSelectElement>(`select[name="${name}"]`)!;
  const currentAge = () =>
    (age?.value || undefined) as PlayerPreferences["age"];

  function showLook() {
    const style = resolveLook(look);
    appearance.value = look.appearance;
    nubbin.checked = style.nubbin;
    rewards.checked = style.rewards;
    celebrations.checked = style.celebrations;
    rewardLabel.textContent =
      look.appearance === "playful"
        ? "Show stickers"
        : look.appearance === "adventure"
          ? "Show badges"
          : "Show rewards";
  }

  function showHelp() {
    if (!helpFields) return;
    helpFields.hidden = creating && !help;
    field("snap").value = help?.snap ?? "";
    field("ghost").value = help?.ghost ?? "";
    field("turning").value =
      help?.turning && !field("turning").disabled ? "On" : "Off";
    field("pieces").value = help?.pieces?.toString() ?? "";
    for (const name of ["outlines", "hints"] as const) {
      const value = help?.[name];
      field(name).value = value === undefined ? "" : value ? "On" : "Off";
    }
    field("pinnedMode").value = pinnedMode ?? "";
    const timer = form.querySelector<HTMLInputElement>('[name="showTimer"]')!;
    timer.checked = !timer.disabled && showTimer === true;
  }

  function showSuggestion() {
    if (!suggestion) return;
    const proposal = suggest(currentAge());
    suggestion.hidden =
      !proposal ||
      (!creating && initial.help !== undefined && currentAge() === initial.age);
    if (!proposal || suggestion.hidden) return;
    suggestion.querySelector(".age-summary")!.textContent =
      `Suggested for age ${currentAge()}: ${appearances[proposal.appearance].name}, ${proposal.help.snap.toLowerCase()} snap, ${proposal.help.ghost.toLowerCase()} ghost, turning off and ${proposal.help.pieces} pieces.`;
  }

  suggestion?.querySelector("button")!.addEventListener("click", () => {
    const proposal = suggest(currentAge());
    if (!proposal) return;
    look.appearance = proposal.appearance;
    help = proposal.help;
    appearanceEdited = true;
    helpEdited = true;
    showLook();
    showHelp();
  });

  form.addEventListener("change", (event) => {
    const input = event.target;
    if (input instanceof HTMLSelectElement && helpFields?.contains(input)) {
      if (input.name === "pinnedMode")
        pinnedMode = (input.value || undefined) as TableMode | undefined;
      else {
        helpEdited = true;
        const value =
          input.name === "pieces"
            ? Number(input.value) || undefined
            : ["turning", "outlines", "hints"].includes(input.name)
              ? input.value
                ? input.value === "On"
                : undefined
              : input.value || undefined;
        help = { ...help, [input.name]: value };
      }
    }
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
        showHelp();
      }
      showSuggestion();
    }
    if (input.name === "appearance") {
      appearanceEdited = true;
      look.appearance = appearance.value as Appearance;
      showLook();
    }
    if (input === nubbin) look.nubbin = nubbin.checked;
    if (input === rewards) look.rewards = rewards.checked;
    if (input === celebrations) look.celebrations = celebrations.checked;
  });
  showLook();
  showHelp();
  showSuggestion();

  return (): PlayerPreferences => ({
    age: currentAge(),
    look,
    help,
    pinnedMode,
    showTimer,
    trackTime,
    performanceAnalytics,
    accessibility: readAccessibilityFields(form),
  });
}
