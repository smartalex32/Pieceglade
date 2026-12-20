import { readPlayActivity, type PlayActivity } from "./active-play";
import type { TableAttempt, TableCut } from "./guest-save";
import { engineVersion } from "./puzzle";
import { findGrid, tableModes, type GridPreset } from "./puzzle-grids";
import { seededEngineVersion } from "./seeded-cut";

type PuzzleDefinition = TableCut & {
  attemptId: string;
  artwork: string;
  pieces: number;
  rules: { turning: boolean };
};

export type Completion = PuzzleDefinition & {
  finishedAt: number | null;
  photoDeleted?: true;
  awardOnly?: true;
  activity?: PlayActivity;
  mode?: GridPreset["mode"];
  recordsEnabled?: boolean;
};

export class CompletionError extends Error {
  constructor() {
    super(
      "Puzzle finishes could not be read. Their data is still on this device.",
    );
  }
}

export function pieceCount(attempt: TableAttempt) {
  return findGrid(attempt.grid)!.count;
}

export function isFinished(attempt: TableAttempt) {
  return attempt.placed.length === pieceCount(attempt);
}

export function puzzleDefinition(attempt: TableAttempt): PuzzleDefinition {
  const grid = findGrid(attempt.grid)!;
  const cut: TableCut =
    attempt.engineVersion === seededEngineVersion
      ? {
          engineVersion: attempt.engineVersion,
          grid: attempt.grid,
          artworkVersion: attempt.artworkVersion,
          seed: attempt.seed,
        }
      : { engineVersion, grid: "2x2" };
  return {
    ...cut,
    attemptId: attempt.id,
    artwork: attempt.artwork,
    pieces: grid.count,
    rules: { turning: attempt.layout?.turning ?? false },
  };
}

export function completionFor(
  attempt: TableAttempt,
  finishedAt: number | null,
): Completion | undefined {
  if (attempt.placed.length !== findGrid(attempt.grid)?.count) return;
  const activity = readPlayActivity(attempt.activity);
  return {
    ...puzzleDefinition(attempt),
    finishedAt,
    ...(activity && { activity }),
    ...(attempt.boardHelp && { mode: attempt.boardHelp.mode }),
  };
}

export function journalCompletionFor(
  attempt: TableAttempt,
  finishedAt: number | null,
) {
  return attempt.journalErased ? undefined : completionFor(attempt, finishedAt);
}

export function matchesCompletion(saved: Completion, attempt: TableAttempt) {
  return samePuzzle(saved, puzzleDefinition(attempt));
}

export function samePuzzle(a: PuzzleDefinition, b: PuzzleDefinition) {
  return (
    a.artwork === b.artwork &&
    a.grid === b.grid &&
    a.engineVersion === b.engineVersion &&
    a.rules.turning === b.rules.turning &&
    (a.engineVersion !== seededEngineVersion ||
      (b.engineVersion === seededEngineVersion &&
        a.seed === b.seed &&
        a.artworkVersion === b.artworkVersion))
  );
}

export function validCompletion(
  id: string,
  value: unknown,
): value is Completion {
  if (!value || typeof value !== "object") return false;
  const row = value as Completion;
  const grid = typeof row.grid === "string" && findGrid(row.grid);
  return Boolean(
    id &&
    row.attemptId === id &&
    grid &&
    row.pieces === grid.count &&
    typeof row.artwork === "string" &&
    row.artwork &&
    typeof row.rules?.turning === "boolean" &&
    (row.finishedAt === null ||
      (Number.isSafeInteger(row.finishedAt) && row.finishedAt >= 0)) &&
    (row.engineVersion === engineVersion
      ? row.grid === "2x2" && row.rules.turning === false
      : row.engineVersion === seededEngineVersion &&
        typeof row.artworkVersion === "string" &&
        row.artworkVersion &&
        Number.isInteger(row.seed) &&
        row.seed >= 0 &&
        row.seed <= 0xffffffff),
  );
}

export function decodeCompletions(value: unknown) {
  if (value === undefined) return new Map<string, Completion>();
  const saved = value as { schema?: unknown; records?: unknown } | null;
  if (
    saved?.schema !== 1 ||
    !saved.records ||
    Object.getPrototypeOf(saved.records) !== Object.prototype
  )
    throw new CompletionError();
  const records = new Map<string, Completion>();
  for (const [id, row] of Object.entries(saved.records)) {
    if (!validCompletion(id, row)) throw new CompletionError();
    const { activity: rawActivity, mode, recordsEnabled, ...record } = row;
    const activity = readPlayActivity(rawActivity);
    records.set(id, {
      ...record,
      ...(activity && { activity }),
      ...(mode && tableModes.includes(mode) && { mode }),
      ...(recordsEnabled === false && { recordsEnabled }),
    });
  }
  return records;
}

export function completionHistory(
  records: ReadonlyMap<string, Completion>,
  attempts: readonly TableAttempt[],
  includeAwardOnly = false,
) {
  const history = new Map(records);
  for (const attempt of attempts) {
    if (history.has(attempt.id)) continue;
    const legacy = journalCompletionFor(attempt, null);
    if (legacy) history.set(attempt.id, legacy);
  }
  return [...history.values()].filter(
    (row) => includeAwardOnly || !row.awardOnly,
  );
}

export function completionTotals(
  history: readonly Completion[],
  attempts: readonly TableAttempt[],
) {
  const placedByAttempt = new Map(
    attempts
      .filter(({ journalErased }) => !journalErased)
      .map(({ id, placed }) => [id, new Set(placed).size]),
  );
  const finishes = new Map(history.map((row) => [row.attemptId, row]));
  for (const row of finishes.values())
    placedByAttempt.set(row.attemptId, row.pieces);
  return {
    finishes: finishes.size,
    uniquePictures: new Set(
      [...finishes.values()].map(({ artwork }) => artwork),
    ).size,
    piecesPlaced: [...placedByAttempt.values()].reduce(
      (sum, count) => sum + count,
      0,
    ),
  };
}
