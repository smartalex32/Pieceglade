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

const snapOptions = ["Gentle", "Normal", "Precise"] as const;
const ghostOptions = ["Off", "Faint", "Clear"] as const;
const sizes = [4, 12, 24, 48, 70, 108, 150] as const;

function suggest(age: PlayerPreferences["age"]) {
  if (!age) return undefined;
  const index = ageBands.indexOf(age);
  const appearance: Appearance =
    index <= 3 ? "playful" : index === 4 ? "adventure" : "classic";
  const help: HelpDefaults = {
    snap: index <= 3 ? "Gentle" : "Normal",
    ghost: "Faint",
    turning: false,
    pieces: sizes[index],
  };
  return { appearance, help };
}

function options(values: readonly (number | string)[]) {
  return values.map((value) => `<option>${value}</option>`).join("");
}

export function preferencesFields(player: PlayerPreferences, named: boolean) {
  return `
    ${
      named
        ? `<div class="age-preferences">
      <fieldset><legend>How old? <span>Optional, only for suggestions</span></legend><div class="age-options">
        ${[...ageBands, "Skip"].map((age) => `<label><input type="radio" name="age" value="${age === "Skip" ? "" : age}" ${age === (player.age ?? "Skip") ? "checked" : ""} /><span>${age}</span></label>`).join("")}
      </div></fieldset>
      <div class="age-suggestions" hidden>
        <p class="age-summary" aria-live="polite"></p>
        <button class="secondary" type="button">Use these suggestions</button>
      </div>
      <fieldset class="help-defaults" hidden>
        <legend>Starting help preferences</legend>
        <div class="help-options">
          <label>Snap <select name="snap">${options(snapOptions)}</select></label>
          <label>Ghost <select name="ghost">${options(ghostOptions)}</select></label>
          <label>Turning <select name="turning"><option>Off</option><option>On</option></select></label>
          <label>Start at <select name="pieces" aria-label="Starting piece count">${options(sizes)}</select></label>
        </div>
        <p>Snap and turning prefill puzzle setup. Just play uses the four-piece table.</p>
      </fieldset>
    </div>`
        : ""
    }
    <div class="look-preferences">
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
    </div>
    ${accessibilityFields(player.accessibility)}`;
}

export function bindPreferences(
  form: HTMLFormElement,
  initial: PlayerPreferences,
  creating = false,
) {
  let look = { ...initial.look };
  let help = initial.help;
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
    helpFields.hidden = !help;
    if (!help) return;
    field("snap").value = help.snap;
    field("ghost").value = help.ghost;
    field("turning").value = help.turning ? "On" : "Off";
    field("pieces").value = String(help.pieces);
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
      helpEdited = true;
      help = {
        snap: field("snap").value as HelpDefaults["snap"],
        ghost: field("ghost").value as HelpDefaults["ghost"],
        turning: field("turning").value === "On",
        pieces: Number(field("pieces").value) as HelpDefaults["pieces"],
      };
    }
    if (!(input instanceof HTMLInputElement)) return;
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
    accessibility: readAccessibilityFields(form),
  });
}
