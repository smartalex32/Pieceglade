import type { GridPreset } from "./puzzle-grids";

const maximumTableTextScale = 150;

export type TableAccessibility = {
  textScale: number;
  highContrast: boolean;
  thickOutlines: boolean;
  spokenLabels: boolean;
  soundDefault: boolean;
};

// Guest and each named player start here. Store overrides with the player.
export const defaultTableAccessibility: Readonly<TableAccessibility> =
  Object.freeze({
    textScale: 100,
    highContrast: false,
    thickOutlines: false,
    spokenLabels: true,
    soundDefault: false,
  });

// Old saves can omit the field. Keep valid preferences if another field is invalid.
export function readTableAccessibility(value: unknown): TableAccessibility {
  const saved: Partial<Record<keyof TableAccessibility, unknown>> =
    value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const defaults = defaultTableAccessibility;
  const textScale = saved.textScale;

  return {
    textScale:
      typeof textScale === "number" &&
      Number.isInteger(textScale) &&
      textScale >= 100 &&
      textScale <= 200
        ? Math.min(textScale, maximumTableTextScale)
        : defaults.textScale,
    highContrast:
      typeof saved.highContrast === "boolean"
        ? saved.highContrast
        : defaults.highContrast,
    thickOutlines:
      typeof saved.thickOutlines === "boolean"
        ? saved.thickOutlines
        : defaults.thickOutlines,
    spokenLabels:
      typeof saved.spokenLabels === "boolean"
        ? saved.spokenLabels
        : defaults.spokenLabels,
    soundDefault:
      typeof saved.soundDefault === "boolean"
        ? saved.soundDefault
        : defaults.soundDefault,
  };
}

// Apply to the existing table root on render and when current settings change.
export function applyTableAccessibility(
  table: HTMLElement,
  mode: GridPreset["mode"],
  settings: TableAccessibility,
) {
  table.dataset.tableMode = mode;
  table.style.setProperty(
    "--table-text-scale",
    String(settings.textScale / 100),
  );
  table.toggleAttribute("data-table-scaled", settings.textScale > 100);
  table.toggleAttribute("data-table-contrast", settings.highContrast);
  table.toggleAttribute("data-table-thick-outlines", settings.thickOutlines);
}

const accessToggles = {
  highContrast: "High contrast",
  thickOutlines: "Thick outlines",
} as const;

type TableToggle = keyof typeof accessToggles;

function switchField(settings: TableAccessibility, key: TableToggle) {
  return `<label class="puzzle-setting-switch"><input type="checkbox" role="switch" name="table-${key}" ${settings[key] ? "checked" : ""} /> ${accessToggles[key]}</label>`;
}

export function accessibilityFields(value: unknown) {
  const settings = readTableAccessibility(value);
  const sizes = new Set([
    settings.textScale,
    ...Array.from(
      { length: (maximumTableTextScale - 100) / 10 + 1 },
      (_, index) => 100 + index * 10,
    ),
  ]);
  return `<fieldset class="table-accessibility-fields">
    <legend>Table accessibility</legend>
    <label class="table-text-size">Table text size
      <select name="table-text-scale">
        ${[...sizes]
          .sort((a, b) => a - b)
          .map(
            (size) =>
              `<option value="${size}" ${size === settings.textScale ? "selected" : ""}>${size}%</option>`,
          )
          .join("")}
      </select>
    </label>
    ${switchField(settings, "highContrast")}
    ${switchField(settings, "thickOutlines")}
  </fieldset>`;
}

export function readAccessibilityFields(root: ParentNode, previous: unknown) {
  const settings = readTableAccessibility(previous);
  const scale = root.querySelector<HTMLSelectElement>(
    '[name="table-text-scale"]',
  );
  if (scale) settings.textScale = Number(scale.value);
  for (const key of Object.keys(accessToggles) as TableToggle[]) {
    const toggle = root.querySelector<HTMLInputElement>(
      `[name="table-${key}"]`,
    );
    if (toggle) settings[key] = toggle.checked;
  }
  return settings;
}
