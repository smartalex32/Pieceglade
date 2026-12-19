import type { GridPreset } from "./puzzle-grids";

export type TableAccessibility = {
  mirrored: boolean;
  textScale: number;
  highContrast: boolean;
  thickOutlines: boolean;
  reduceMotion: boolean;
  spokenLabels: boolean;
};

// Guest and each named player start here. Store overrides with the player.
export const defaultTableAccessibility: Readonly<TableAccessibility> =
  Object.freeze({
    mirrored: false,
    textScale: 100,
    highContrast: false,
    thickOutlines: false,
    reduceMotion: false,
    spokenLabels: true,
  });

// Old saves can omit the field. Keep valid preferences if another field is invalid.
export function readTableAccessibility(value: unknown): TableAccessibility {
  const saved: Partial<Record<keyof TableAccessibility, unknown>> =
    value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const defaults = defaultTableAccessibility;
  const textScale = saved.textScale;

  return {
    mirrored:
      typeof saved.mirrored === "boolean" ? saved.mirrored : defaults.mirrored,
    textScale:
      typeof textScale === "number" &&
      Number.isInteger(textScale) &&
      textScale >= 100 &&
      textScale <= 200
        ? textScale
        : defaults.textScale,
    highContrast:
      typeof saved.highContrast === "boolean"
        ? saved.highContrast
        : defaults.highContrast,
    thickOutlines:
      typeof saved.thickOutlines === "boolean"
        ? saved.thickOutlines
        : defaults.thickOutlines,
    reduceMotion:
      typeof saved.reduceMotion === "boolean"
        ? saved.reduceMotion
        : defaults.reduceMotion,
    spokenLabels:
      typeof saved.spokenLabels === "boolean"
        ? saved.spokenLabels
        : defaults.spokenLabels,
  };
}

export function resolveTableAccessibility(
  currentPlayer: unknown,
  systemReducesMotion: boolean,
): TableAccessibility {
  const settings = readTableAccessibility(currentPlayer);
  return {
    ...settings,
    reduceMotion: systemReducesMotion || settings.reduceMotion,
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
  table.toggleAttribute("data-table-mirrored", settings.mirrored);
  table.toggleAttribute("data-table-contrast", settings.highContrast);
  table.toggleAttribute("data-table-thick-outlines", settings.thickOutlines);
  table.toggleAttribute("data-table-reduced-motion", settings.reduceMotion);
}
