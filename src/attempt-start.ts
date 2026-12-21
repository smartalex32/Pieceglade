import { defaultSnap, emptyLayout } from "./attempt-layout";
import type { BoardHelp, TableAttempt, TableCut } from "./guest-save";
import type { Players } from "./player-roster";
import {
  checkNewAttempt,
  newPlayDefaults,
  type LiveHelp,
  type PlayOwner,
} from "./play-rules";
import { engineVersion } from "./puzzle";
import { defaultGrid, findGrid, type GridPreset } from "./puzzle-grids";
import { seededEngineVersion, type SeededCutInputs } from "./seeded-cut";
import { studioView } from "./studio-tools";
import { PlayRuleError } from "./table-save-errors";

export const fixedCut = { engineVersion, grid: "2x2" } as const;

export type AttemptCut = TableCut &
  Pick<TableAttempt, "layout" | "boardHelp" | "studio"> & {
    lowerDetail?: boolean;
  };
type RandomWords = (count: number) => Uint32Array;

export function seededAttemptCut(
  artworkVersion: string,
  grid: GridPreset["id"],
  randomWords: RandomWords,
): SeededCutInputs {
  return {
    engineVersion: seededEngineVersion,
    artworkVersion,
    grid,
    seed: randomWords(1)[0],
  };
}

export function openingOrder(cut: TableCut, randomWords: RandomWords) {
  if (cut.engineVersion !== seededEngineVersion) return [2, 0, 3, 1];
  const count = findGrid(cut.grid)!.count;
  const random = randomWords(count);
  const order = Array.from({ length: count }, (_, piece) => piece);
  for (let index = count - 1; index > 0; index--) {
    const swap = random[index] % (index + 1);
    [order[index], order[swap]] = [order[swap], order[index]];
  }
  return order;
}

export function replayOrder(attempt: TableAttempt) {
  return [...attempt.order.slice(1), attempt.order[0]];
}

export const boardMode = (attempt: TableAttempt) =>
  attempt.boardHelp?.mode ?? findGrid(attempt.grid)!.mode;

export function boardHelpSnapshot(
  attempt: TableAttempt,
  choices: LiveHelp,
  mode = boardMode(attempt),
): BoardHelp {
  const { snap, ...help } = choices;
  return {
    mode,
    ...help,
    ...(attempt.engineVersion === engineVersion ? { snap } : {}),
  };
}

export function createAttempt({
  id,
  artwork,
  cut,
  owner,
  order,
  sound,
  photoColours,
}: {
  id: string;
  artwork: string;
  cut: AttemptCut;
  owner: PlayOwner;
  order: number[];
  sound: boolean;
  photoColours?: number[];
}): TableAttempt {
  const grid = findGrid(cut.grid) ?? defaultGrid;
  const defaults = newPlayDefaults(
    "id" in cut
      ? {
          ...owner,
          preferences: {
            ...owner.preferences,
            pinnedMode: cut.boardHelp?.mode ?? grid.mode,
          },
        }
      : owner,
    grid,
  );
  const definition: TableCut =
    cut.engineVersion === seededEngineVersion
      ? {
          engineVersion: cut.engineVersion,
          grid: cut.grid,
          artworkVersion: cut.artworkVersion,
          seed: cut.seed,
        }
      : fixedCut;
  const attempt: TableAttempt = {
    ...definition,
    id,
    artwork,
    placed: [],
    order,
    sound,
  };
  if (cut.engineVersion === seededEngineVersion) {
    const snap = cut.layout?.snap ?? defaults.choices.snap;
    if (cut.layout?.turning || snap !== defaultSnap({ mode: defaults.mode }))
      attempt.layout = emptyLayout(cut.layout?.turning ?? false, snap);
  }
  if (cut.lowerDetail || cut.studio?.lowerDetail)
    attempt.studio = studioView({ lowerDetail: true });
  if (photoColours) attempt.photoColours = photoColours;
  attempt.boardHelp =
    cut.boardHelp ??
    boardHelpSnapshot(attempt, defaults.choices, defaults.mode);
  return attempt;
}

export function attemptStartError(owner: PlayOwner, attempt: TableAttempt) {
  const rules = checkNewAttempt(owner, {
    grid: attempt.grid,
    turning: attempt.layout?.turning ?? false,
  });
  if (!rules.ok) return new PlayRuleError(rules.reasons);
}

export function withRecentGrid(
  roster: Players,
  player: string | null,
  grid: string,
): Players {
  const profile = roster.profiles.find(({ id }) => id === player);
  const recent = profile ? profile.recentGrids : roster.guestRecentGrids;
  if (recent?.[0] === grid) return roster;
  const recentGrids = [
    grid,
    ...(recent ?? []).filter((entry) => entry !== grid),
  ];
  return profile
    ? {
        ...roster,
        profiles: roster.profiles.map((entry) =>
          entry.id === profile.id ? { ...entry, recentGrids } : entry,
        ),
      }
    : { ...roster, guestRecentGrids: recentGrids };
}
