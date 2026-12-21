import { defaultSnap } from "./attempt-layout";
import type { SnapStrength } from "./piece-groups";
import {
  defaultGrid,
  findGrid,
  gridPresets,
  type GridPreset,
} from "./puzzle-grids";

export { defaultGrid as justPlayGrid };

export type TableMode = GridPreset["mode"];
export const ghostLevels = ["Off", "Faint"] as const;
// Older snapshots and backups can still contain this value.
export const savedGhostLevels = [...ghostLevels, "Clear"] as const;

export type LiveHelp = Readonly<{
  snap: SnapStrength;
  ghost: (typeof savedGhostLevels)[number];
  outlines: boolean;
  hints: boolean;
  peek: boolean;
}>;

export type PlayPreferences = Readonly<{
  pinnedMode?: TableMode;
  // Existing profile help values can be read directly as defaults.
  help?: Partial<LiveHelp> & {
    turning?: boolean;
    pieces?: number;
  };
  showTimer?: boolean;
  trackTime?: boolean;
  performanceAnalytics?: boolean;
  timeTrackingRevision?: number;
}>;

export type PhotoPermission = "allow" | "ask" | "off";

export type PlayPermissions = Readonly<{
  // Omitted limits permit existing choices. The count cap is inclusive.
  maxPieces?: number;
  allowTurning?: boolean;
  allowTimer?: boolean;
  breakAfterMinutes?: number;
  minimumSnap?: SnapStrength;
  requireGhost?: boolean;
  hints?: "required" | "off";
  photos?: PhotoPermission;
  photoSharing?: "grown-ups" | "anyone" | "off";
  keepPhotoOriginals?: boolean;
  photoBackups?: "grown-ups" | "anyone" | "never";
}>;

export type PlayOwner =
  | Readonly<{ kind: "guest"; preferences?: PlayPreferences }>
  | Readonly<{
      kind: "named";
      preferences?: PlayPreferences;
      permissions?: PlayPermissions;
    }>;

function permissionsFor(owner: PlayOwner): PlayPermissions {
  return (owner.kind === "named" ? owner.permissions : undefined) ?? {};
}

export function permittedGrids(owner: PlayOwner): readonly GridPreset[] {
  const max = permissionsFor(owner).maxPieces ?? Infinity;
  return gridPresets.filter(({ count }) => count <= max);
}

/**
 * Prefer the last exact grid, then the profile suggestion, then the starter.
 * Clamp an over-limit preference to the largest permitted preset. Returns
 * undefined if the cap leaves no preset.
 */
export function quickPlayGrid(
  owner: PlayOwner,
  lastGridId?: string,
): GridPreset | undefined {
  const allowed = permittedGrids(owner);
  const last = lastGridId === undefined ? undefined : findGrid(lastGridId);
  const suggested = gridPresets.find(
    ({ count }) => count === owner.preferences?.help?.pieces,
  );
  const preferred = last ?? suggested ?? defaultGrid;
  return allowed.includes(preferred) ? preferred : allowed.at(-1);
}

function tableHelp(mode: TableMode): LiveHelp {
  return {
    snap: defaultSnap({ mode }),
    ghost: "Faint",
    outlines: mode !== "Workshop",
    hints: true,
    peek: true,
  };
}

/** Starting choices to seed a new attempt. Persist the selected mode and help. */
export function newPlayDefaults(owner: PlayOwner, grid: GridPreset) {
  const mode = owner.preferences?.pinnedMode ?? grid.mode;
  const defaults = tableHelp(mode);
  const help = owner.preferences?.help;
  const choices: LiveHelp = {
    snap:
      help?.snap === "Gentle" || (!help?.snap && defaults.snap === "Gentle")
        ? "Gentle"
        : "Normal",
    ghost: mode !== "Playroom" && help?.ghost === "Off" ? "Off" : "Faint",
    outlines: mode === "Playroom" || (help?.outlines ?? defaults.outlines),
    hints: mode === "Playroom",
    peek: true,
  };
  return {
    mode,
    turning:
      permissionsFor(owner).allowTurning !== false && (help?.turning ?? false),
    choices,
  };
}

// Ordered by how much assistance each existing engine strength provides.
const snapByAssistance: Record<SnapStrength, number> = {
  Precise: 0,
  Normal: 1,
  Gentle: 2,
};

/**
 * Resolve current help against current permissions. Pass the saved attempt mode
 * (or its grid mode for old saves) and optionally its legacy layout.snap.
 * Use the effective snap for gameplay and persist the player's underlying
 * choice. Any write to layout.snap goes through the snapshot writer because
 * it participates in the checksum.
 */
export function effectiveLiveHelp(
  owner: PlayOwner,
  mode: TableMode,
  choices?: Partial<LiveHelp>,
  legacyLayoutSnap?: SnapStrength,
): LiveHelp {
  const defaults = tableHelp(mode);
  const rules = permissionsFor(owner);
  const snap =
    (choices?.snap ?? legacyLayoutSnap ?? defaults.snap) === "Gentle"
      ? "Gentle"
      : "Normal";
  const ghost = choices?.ghost ?? defaults.ghost;
  const minimumSnap = rules.minimumSnap;
  return {
    snap:
      minimumSnap && snapByAssistance[snap] < snapByAssistance[minimumSnap]
        ? minimumSnap
        : snap,
    ghost:
      mode !== "Playroom" && !rules.requireGhost && ghost === "Off"
        ? "Off"
        : "Faint",
    outlines: mode === "Playroom" || (choices?.outlines ?? defaults.outlines),
    hints: mode === "Playroom" && rules.hints !== "off",
    peek: true,
  };
}

/** Timer visibility follows the current profile choice and permission. */
export function timerVisible(owner: PlayOwner): boolean {
  return (
    permissionsFor(owner).allowTimer !== false &&
    (owner.preferences?.showTimer ?? true)
  );
}

type FixedPlayRules = Readonly<{ grid: string; turning: boolean }>;
type PlayException = "piece-limit" | "turning-forbidden";

/** Label a validated saved attempt while continuing to use its original rules. */
export function existingPlayExceptions(
  owner: PlayOwner,
  attempt: Readonly<{ grid: GridPreset; turning: boolean }>,
): readonly PlayException[] {
  const rules = permissionsFor(owner);
  const exceptions: PlayException[] = [];
  if (attempt.grid.count > (rules.maxPieces ?? Infinity))
    exceptions.push("piece-limit");
  if (attempt.turning && rules.allowTurning === false)
    exceptions.push("turning-forbidden");
  return exceptions;
}

/**
 * Recheck inside the new-attempt transaction with current permissions. Replay
 * and a fresh shuffle create new IDs and use this check. Resume keeps the same
 * attempt.
 */
export function checkNewAttempt(
  owner: PlayOwner,
  attempt: FixedPlayRules,
):
  | { ok: true; grid: GridPreset }
  | {
      ok: false;
      reasons: readonly PlayException[] | readonly ["unknown-grid"];
    } {
  const grid = findGrid(attempt.grid);
  if (!grid) return { ok: false, reasons: ["unknown-grid"] };
  const reasons = existingPlayExceptions(owner, {
    grid,
    turning: attempt.turning,
  });
  return reasons.length ? { ok: false, reasons } : { ok: true, grid };
}
