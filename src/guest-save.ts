import {
  achievementProgress,
  readAchievementEvidence,
  type AchievementEvidence,
} from "./achievements";
import { readPlayActivity, type PlayActivity } from "./active-play";
import {
  readTableAccessibility,
  type TableAccessibility,
} from "./table-accessibility";
import {
  readAttemptHistory,
  recordAttemptMove,
  sameAttemptRules,
  stepAttemptHistory,
  type AttemptHistory,
} from "./attempt-history";
import {
  layoutPayload,
  snapStrengths,
  validAttemptLayout,
  type AttemptLayout,
} from "./attempt-layout";
import {
  openDatabase,
  readyForSaves,
  saveSchemaVersion as schemaVersion,
} from "./update-storage";
import { acquireSaveLock } from "./update-lock";
import { defaultLook, type Look } from "./appearance";
import {
  CompletionError,
  completionFor,
  completionHistory,
  decodeCompletions,
  matchesCompletion,
  samePuzzle,
  type Completion,
} from "./completions";
import {
  encodePhoto,
  isPhotoId,
  photoKey,
  readPhotoPuzzles,
  setPhotoPuzzles,
  type PhotoPuzzle,
  type StoredPhoto,
} from "./photo-puzzles";
import { achievementCatalogue, findArtwork } from "./catalogue";
import { favouriteKey, readFavourites } from "./favourites";
import {
  authorizePhotoPicker,
  invalidatePhotoPermission,
  photoPermissionVersion,
} from "./photo-permission-version";
import { checkPinRevision, pinKey } from "./household-pin";
import { engineVersion } from "./puzzle";
import { findGrid, tableModes } from "./puzzle-grids";
import {
  hashText,
  seededEngineVersion,
  type SeededCutInputs,
} from "./seeded-cut";

import {
  checkNewAttempt,
  ghostLevels,
  type LiveHelp,
  type PlayOwner,
  type PlayPermissions,
  type PlayPreferences,
  type TableMode,
} from "./play-rules";

export type BoardHelp = Omit<LiveHelp, "snap"> & {
  mode: TableMode;
  // The original four-piece engine has no layout.
  snap?: LiveHelp["snap"];
};

const guestKey = "table";
export const playersKey = "players";

export type TableCut =
  { engineVersion: typeof engineVersion; grid: "2x2" } | SeededCutInputs;

export type TableAttempt = TableCut & {
  id: string;
  artwork: string;
  placed: number[];
  order: number[];
  layout?: AttemptLayout;
  boardHelp?: BoardHelp;
  sound?: boolean;
  activity?: PlayActivity;
  photoColours?: number[];
  studio?: import("./studio-tools").StudioView;
};

type Snapshot = TableAttempt & { checksum: string; history?: AttemptHistory };
type HistoryDirection = "undo" | "redo";

function withoutHistory(snapshot: Snapshot): Snapshot;
function withoutHistory(snapshot: Snapshot | null): Snapshot | null;
function withoutHistory(snapshot: Snapshot | null): Snapshot | null {
  if (!snapshot) return snapshot;
  const { history: _, activity: rawActivity, ...board } = snapshot;
  const activity = readPlayActivity(rawActivity);
  return activity ? { ...board, activity } : board;
}

export function pieceCount(attempt: TableAttempt) {
  return findGrid(attempt.grid)!.count;
}

type SnapshotPair = {
  current: Snapshot | null;
  previous: Snapshot | null;
  touched?: number;
  created?: number;
};

type TableRecord = SnapshotPair & { schema: number; revision: number };
type ArchivedPair = SnapshotPair & { current: Snapshot };
type Archive = { schema: number; pairs: ArchivedPair[] };
export type SavedAttempt = {
  attempt: TableAttempt;
  touched?: number;
  created?: number;
};
export class ArchiveError extends Error {
  constructor() {
    super(
      "The saved attempt archive could not be read. Its data is still on this device.",
    );
  }
}

function archiveKey(player: string | null) {
  return `attempts:${tableKey(player)}`;
}

function completionKey(player: string | null) {
  return `completions:${tableKey(player)}`;
}

export class TableConflict extends Error {}

export const avatars = [
  "Dinosaur",
  "Rocket",
  "Rabbit",
  "Fox",
  "Turtle",
  "Butterfly",
] as const;
export const ageBands = [
  "2–3",
  "4",
  "5",
  "6–7",
  "8–12",
  "Teen",
  "Grown-up",
] as const;
export const profileLimit = 8;

export type HelpDefaults = NonNullable<PlayPreferences["help"]>;

export type PlayerPreferences = PlayPreferences & {
  age?: (typeof ageBands)[number];
  look: Look;
  accessibility?: TableAccessibility;
};

export type Profile = PlayPreferences & {
  id: string;
  name: string;
  avatar: (typeof avatars)[number];
  age?: (typeof ageBands)[number];
  look?: Look;
  permissions?: PlayPermissions;
  recentGrids?: string[];
  accessibility?: TableAccessibility;
};

type Players = {
  profiles: Profile[];
  active: string | null;
  guestLook?: Look;
  guestPlay?: PlayPreferences;
  guestRecentGrids?: string[];
  guestAccessibility?: TableAccessibility;
};

export function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

function tableKey(player: string | null) {
  return player === null ? guestKey : `table:${player}`;
}

function checksum(snapshot: TableAttempt) {
  const payload: unknown[] = [
    snapshot.id,
    snapshot.artwork,
    snapshot.grid,
    snapshot.engineVersion,
    snapshot.placed,
    snapshot.order,
  ];
  if (snapshot.engineVersion === seededEngineVersion) {
    payload.push(snapshot.artworkVersion, snapshot.seed);
  }
  if (snapshot.photoColours !== undefined) payload.push(snapshot.photoColours);
  if (snapshot.layout !== undefined)
    payload.push(layoutPayload(snapshot.layout));
  if (snapshot.boardHelp) {
    const { mode, snap, ghost, outlines, hints, peek } = snapshot.boardHelp;
    payload.push([mode, snap, ghost, outlines, hints, peek]);
  }
  // Sound is live presentation metadata. Older builds can still open this board.
  return hashText(JSON.stringify(payload)).toString(16);
}

function validPieces(values: unknown, count: number): values is number[] {
  return (
    Array.isArray(values) &&
    new Set(values).size === values.length &&
    [...values].every(
      (value) => Number.isInteger(value) && value >= 0 && value < count,
    )
  );
}

function validSnapshot(value: unknown): value is Snapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Snapshot;
  const art =
    typeof snapshot.artwork === "string" &&
    (isPhotoId(snapshot.artwork) || findArtwork(snapshot.artwork));
  const grid = typeof snapshot.grid === "string" && findGrid(snapshot.grid);
  if (!art || !grid || typeof snapshot.id !== "string" || !snapshot.id)
    return false;
  const validCut =
    snapshot.engineVersion === engineVersion
      ? snapshot.grid === "2x2"
      : snapshot.engineVersion === seededEngineVersion &&
        snapshot.artworkVersion === snapshot.artwork &&
        Number.isInteger(snapshot.seed) &&
        snapshot.seed >= 0 &&
        snapshot.seed <= 0xffffffff;
  return (
    validCut &&
    validPieces(snapshot.placed, grid.count) &&
    validPieces(snapshot.order, grid.count) &&
    snapshot.order.length === grid.count &&
    (snapshot.photoColours === undefined ||
      (snapshot.artwork.startsWith("photo-") &&
        Array.isArray(snapshot.photoColours) &&
        snapshot.photoColours.length === grid.count &&
        [...snapshot.photoColours].every(
          (colour) => Number.isInteger(colour) && colour >= 0 && colour < 8,
        ))) &&
    validLayout(snapshot) &&
    validBoardHelp(snapshot) &&
    snapshot.checksum === checksum(snapshot)
  );
}

function validBoardHelp(attempt: TableAttempt) {
  const help = attempt.boardHelp;
  if (help === undefined) return true;
  return Boolean(
    help &&
    tableModes.includes(help.mode) &&
    ghostLevels.includes(help.ghost) &&
    typeof help.outlines === "boolean" &&
    typeof help.hints === "boolean" &&
    typeof help.peek === "boolean" &&
    (attempt.engineVersion === seededEngineVersion
      ? help.snap === undefined
      : help.snap !== undefined && snapStrengths.includes(help.snap)),
  );
}

function validLayout(attempt: TableAttempt) {
  return (
    attempt.layout === undefined ||
    (attempt.engineVersion === seededEngineVersion &&
      validAttemptLayout(
        attempt.layout,
        attempt,
        findGrid(attempt.grid)!,
        attempt.placed,
        attempt.boardHelp?.mode,
      ))
  );
}

function decodeRecord(value: unknown): TableRecord | undefined {
  if (value === undefined) return undefined;
  const record = value as Partial<TableRecord> | null;
  if (!record || record.schema !== schemaVersion) {
    throw new Error("This table uses an unreadable save version.");
  }
  if (!Number.isSafeInteger(record.revision) || record.revision! < 1) {
    throw new Error("The save revision could not be read.");
  }
  return record as TableRecord;
}

function latestValid(record: SnapshotPair | undefined) {
  if (!record) return null;
  if (validSnapshot(record.current)) return record.current;
  if (validSnapshot(record.previous)) return record.previous;
  return null;
}

function decodeArchive(value: unknown): ArchivedPair[] {
  if (value === undefined) return [];
  const archive = value as Partial<Archive> | null;
  if (archive?.schema !== schemaVersion || !Array.isArray(archive.pairs))
    throw new ArchiveError();
  const ids = new Set<string>();
  for (const pair of archive.pairs) {
    if (
      !validSnapshot(pair?.current) ||
      ids.has(pair.current.id) ||
      (pair.previous !== null &&
        (!validSnapshot(pair.previous) || pair.previous.id !== pair.current.id))
    )
      throw new ArchiveError();
    ids.add(pair.current.id);
  }
  return archive.pairs;
}

function epoch(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0
    ? value
    : undefined;
}

function savedAttempts(pairs: ArchivedPair[]): SavedAttempt[] {
  return pairs.map(({ current, touched, created }) => ({
    attempt: withoutHistory(current),
    touched: epoch(touched),
    created: epoch(created),
  }));
}

function readArchive(value: unknown) {
  try {
    return {
      archived: savedAttempts(decodeArchive(value)),
      archiveDamaged: false,
    };
  } catch {
    return { archived: [], archiveDamaged: true };
  }
}

// Old saves could hold a different attempt in the recovery slot.
function archiveTable(pairs: ArchivedPair[], record: TableRecord | undefined) {
  const current = latestValid(record);
  if (!current) return;
  const previous =
    validSnapshot(record?.previous) && record.previous !== current
      ? record.previous
      : null;
  if (previous && previous.id !== current.id)
    pairs.push({ current: withoutHistory(previous), previous: null });
  pairs.push({
    current: current === record?.current ? current : withoutHistory(current),
    previous: previous?.id === current.id ? withoutHistory(previous) : null,
    touched: record?.touched,
    created: record?.created,
  });
}

export async function readOrWrite<T>(
  mode: IDBTransactionMode,
  keys: string[],
  apply: (values: unknown[], store: IDBObjectStore) => T,
  relatedKeys?: (values: unknown[]) => string[],
): Promise<T> {
  const release = mode === "readwrite" ? await acquireSaveLock() : undefined;
  let close: (() => void) | undefined;
  try {
    await readyForSaves();
    const database = await openDatabase();
    close = () => database.close();
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction("guest", mode);
      const store = transaction.objectStore("guest");
      const requests = keys.map((key) => store.get(key));
      let result: T;
      let error: unknown;
      function finish(values: unknown[]) {
        try {
          result = apply(values, store);
        } catch (cause) {
          error = cause;
          transaction.abort();
        }
      }
      requests.at(-1)!.onsuccess = () => {
        const values = requests.map((request) => request.result);
        try {
          const related =
            relatedKeys?.(values).map((key) => store.get(key)) ?? [];
          const last = related.at(-1);
          if (last)
            last.onsuccess = () =>
              finish([...values, ...related.map((read) => read.result)]);
          else finish(values);
        } catch (cause) {
          error = cause;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(error ?? transaction.error);
    });
  } finally {
    close?.();
    release?.();
  }
}

function tableState(value: unknown, allowHistory = true) {
  const record = decodeRecord(value);
  const active = latestValid(record);
  const history =
    allowHistory && active && active === record?.current
      ? readAttemptHistory(active, active.history)
      : null;
  return {
    revision: record?.revision ?? 0,
    attempt: withoutHistory(active),
    undo: Boolean(history && history.cursor > 0),
    redo: Boolean(history && history.cursor < history.moves.length),
    touched: epoch(record?.touched),
    created: epoch(record?.created),
    earlier:
      record?.current === active && validSnapshot(record?.previous)
        ? withoutHistory(record.previous)
        : null,
    damaged: Boolean(record && record.current !== active),
  };
}

type LoadedTable = Omit<ReturnType<typeof tableState>, "revision"> & {
  revision: number | undefined;
};

function readTable(value: unknown): LoadedTable {
  try {
    return tableState(value);
  } catch {
    return {
      revision: undefined,
      attempt: null,
      undo: false,
      redo: false,
      earlier: null,
      touched: undefined,
      created: undefined,
      damaged: true,
    };
  }
}

function checkRevision(record: TableRecord | undefined, expected: number) {
  if ((record?.revision ?? 0) !== expected) throw new TableConflict();
}

function emptyTable(revision: number): TableRecord {
  return { schema: schemaVersion, revision, current: null, previous: null };
}

export function writeTable(
  player: string | null,
  expectedRevision: number,
  next: TableAttempt | null,
  pinRevision?: number,
  recover = false,
  timeTrackingRevision?: number,
  unsavedMoves: readonly TableAttempt[] = [],
) {
  return updateTable(
    player,
    expectedRevision,
    next,
    undefined,
    pinRevision,
    recover,
    timeTrackingRevision,
    unsavedMoves,
  );
}

export function stepTable(
  player: string | null,
  expectedRevision: number,
  id: string,
  direction: HistoryDirection,
  activity?: PlayActivity,
  trackingRevision?: number,
) {
  const key = tableKey(player);
  return readOrWrite(
    "readwrite",
    [key, completionKey(player), playersKey],
    ([value, journal, roster], store) => {
      const record = decodeRecord(value);
      checkRevision(record, expectedRevision);
      const active = latestValid(record);
      if (!record || !active || active.id !== id) throw new TableConflict();
      const sealed = decodeCompletions(journal).has(id);
      const result =
        active === record.current && !sealed
          ? stepAttemptHistory(active, active.history, direction)
          : ({ kind: "unavailable" } as const);

      let updated = record;
      if (result.kind === "applied") {
        const current = {
          ...result.attempt,
          activity: activityForSave(
            activity,
            readPlayActivity(active.activity),
            playOwner(decodePlayers(roster), player).preferences,
            trackingRevision,
          ),
          checksum: checksum(result.attempt),
          history: result.history,
        };
        if (!validSnapshot(current))
          throw new Error("Invalid puzzle snapshot.");
        const previous =
          validSnapshot(record.previous) && record.previous.id !== id
            ? record.previous
            : active;
        updated = {
          ...record,
          revision: expectedRevision + 1,
          touched: Date.now(),
          current,
          previous: withoutHistory(previous),
        };
      } else if (result.kind === "invalid") {
        updated = {
          ...record,
          revision: expectedRevision + 1,
          current: withoutHistory(active),
        };
      }
      if (updated !== record) store.put(updated, key);
      return {
        ...tableState(updated, !sealed),
        archived: undefined,
        completions: undefined,
        newFinish: undefined,
        achievements: undefined as AchievementEvidence | undefined,
        newAchievementIds: undefined as string[] | undefined,
        historyApplied: result.kind === "applied",
      };
    },
  );
}

function activityForSave(
  activity: PlayActivity | undefined,
  stored: PlayActivity | undefined,
  preferences: PlayPreferences | undefined,
  trackingRevision: number | undefined,
) {
  if (!activity) return stored;
  if ((preferences?.timeTrackingRevision ?? 0) === trackingRevision)
    return activity;
  // A stale tab can retain aid evidence, but cannot extend timing after a privacy change.
  return { ...activity, fullyTimed: false, sessions: stored?.sessions ?? [] };
}

export function checkpointPlayActivity(
  player: string | null,
  expectedRevision: number,
  id: string,
  activity: PlayActivity,
  trackingRevision: number,
) {
  const key = tableKey(player);
  return readOrWrite(
    "readwrite",
    [key, playersKey],
    ([value, roster], store) => {
      const record = decodeRecord(value);
      checkRevision(record, expectedRevision);
      const current = latestValid(record);
      if (
        !record ||
        !current ||
        current.id !== id ||
        completionFor(current, null)
      )
        throw new TableConflict();
      const revision = expectedRevision + 1;
      const accepted = activityForSave(
        activity,
        readPlayActivity(current.activity),
        playOwner(decodePlayers(roster), player).preferences,
        trackingRevision,
      );
      store.put(
        {
          ...record,
          revision,
          [record.current === current ? "current" : "previous"]: {
            ...current,
            activity: accepted,
          },
        },
        key,
      );
      return { revision, activity: accepted };
    },
  );
}

export function resumeTable(
  player: string | null,
  revision: number,
  id: string,
  recover = false,
) {
  return updateTable(player, revision, null, id, undefined, recover);
}

function updateTable(
  player: string | null,
  expectedRevision: number,
  next: TableAttempt | null,
  resumeId?: string,
  pinRevision?: number,
  recover = false,
  trackingRevision?: number,
  unsavedMoves: readonly TableAttempt[] = [],
) {
  if (next && !validLayout(next)) throw new Error("Invalid puzzle layout.");
  const key = tableKey(player);
  const archive = archiveKey(player);
  const finishKey = completionKey(player);
  const photo = next && isPhotoId(next.artwork) ? next.artwork : undefined;
  const keys = [key, playersKey];
  if (pinRevision !== undefined) keys.push(pinKey);
  const incomingId = resumeId ?? next?.id;
  const switchesAttempt = (active: Snapshot | null) =>
    incomingId !== undefined &&
    incomingId !== active?.id &&
    (active !== null || resumeId !== undefined);
  const legacyRecovery = (
    record: TableRecord | undefined,
    active: Snapshot | null,
  ) =>
    validSnapshot(record?.previous) &&
    active &&
    record.previous.id !== active.id
      ? record.previous
      : null;
  const readsArchive = (
    record: TableRecord | undefined,
    active: Snapshot | null,
  ) =>
    switchesAttempt(active) ||
    (!resumeId && Boolean(legacyRecovery(record, active))) ||
    Boolean(completionToWrite(active, next, resumeId, null));
  return readOrWrite(
    "readwrite",
    keys,
    (values, store) => {
      const record = decodeRecord(values[0]);
      checkRevision(record, expectedRevision);
      if (pinRevision !== undefined)
        checkPinRevision(values[keys.indexOf(pinKey)], pinRevision);
      const revision = expectedRevision + 1;
      const touched = Date.now();
      const active = latestValid(record);
      if (photo && active?.id !== next?.id) {
        const roster = decodePlayers(values[1]);
        const visible = canSeePhoto(
          photo,
          player,
          photoOwners(roster, player),
          values.slice(keys.length + Number(readsArchive(record, active)) + 1),
        );
        if (!visible)
          throw new Error("This photo puzzle is no longer available.");
      }
      if (next && !recover && active?.id !== next.id) {
        const roster = decodePlayers(values[1]);
        const owner = playOwner(roster, player);
        const rules = checkNewAttempt(owner, {
          grid: next.grid,
          turning: next.layout?.turning ?? false,
        });
        if (!rules.ok) throw new PlayRuleError(rules.reasons);
        const profile = roster.profiles.find(({ id }) => id === player);
        const recent = profile ? profile.recentGrids : roster.guestRecentGrids;
        const grid = next.grid;
        const recentGrids = [
          grid,
          ...(recent ?? []).filter((entry) => entry !== grid),
        ];
        if (recent?.[0] !== next.grid) {
          const updated = profile
            ? {
                ...roster,
                profiles: roster.profiles.map((entry) =>
                  entry.id === profile.id ? { ...entry, recentGrids } : entry,
                ),
              }
            : { ...roster, guestRecentGrids: recentGrids };
          store.put({ ...updated, schema: schemaVersion }, playersKey);
        }
      }
      const finishValue =
        values[keys.length + Number(readsArchive(record, active))];
      let finishes: ReturnType<typeof decodeCompletions> | undefined;
      if (next && !recover && active?.id === next.id) {
        const activity =
          trackingRevision === undefined
            ? readPlayActivity(active.activity)
            : activityForSave(
                readPlayActivity(next.activity),
                readPlayActivity(active.activity),
                playOwner(decodePlayers(values[1]), player).preferences,
                trackingRevision,
              );
        next = { ...next, activity };
      }
      const finish = completionToWrite(active, next, resumeId, touched);
      if (incomingId || finish) {
        try {
          finishes = decodeCompletions(finishValue);
        } catch (error) {
          // Ordinary saves can continue if the journal is unreadable.
          if (!(error instanceof CompletionError) || recover || finish)
            throw error;
        }
      }
      const candidate =
        next && !resumeId
          ? withoutHistory({
              ...next,
              activity:
                recover && active?.id === next.id
                  ? (active.activity ?? next.activity)
                  : next.activity,
              checksum: checksum(next),
            })
          : null;
      if (candidate && !validSnapshot(candidate))
        throw new Error("Invalid puzzle snapshot.");
      if (
        recover &&
        (!validSnapshot(record?.previous) ||
          record.previous.id !== incomingId ||
          (candidate && record.previous.checksum !== candidate.checksum))
      )
        throw new TableConflict();
      const existing = candidate && finishes?.get(candidate.id);
      if (
        existing &&
        (active?.id !== candidate.id ||
          !completionFor(candidate, null) ||
          !matchesCompletion(existing, candidate))
      )
        throw new Error("This puzzle is already finished.");
      if (
        !recover &&
        candidate &&
        active?.id === candidate.id &&
        !completionFor(active, null)
      ) {
        if (
          !sameAttemptRules(active, candidate) ||
          (active.layout && !candidate.layout)
        )
          throw new Error("The puzzle’s fixed rules cannot change.");
        let before: TableAttempt = active;
        let history = active === record?.current ? active.history : undefined;
        for (const move of [...unsavedMoves, candidate]) {
          const result = recordAttemptMove(before, move, history);
          history =
            result.kind === "recorded" || result.kind === "unchanged"
              ? (result.history ?? undefined)
              : undefined;
          before = move;
        }
        if (history) candidate.history = history;
      }
      if (
        candidate &&
        active?.id === candidate.id &&
        completionFor(active, null) &&
        candidate.checksum !== active.checksum
      )
        throw new Error("This puzzle is already finished.");
      let newFinish: Completion | undefined;
      let achievements: AchievementEvidence | undefined;
      let newAchievementIds: string[] | undefined;
      if (finish && finishes) {
        const existing = finishes.get(finish.attemptId);
        if (existing && !samePuzzle(existing, finish))
          throw new CompletionError();
        if (!existing) {
          const analytics =
            playOwner(decodePlayers(values[1]), player).preferences
              ?.performanceAnalytics !== false;
          if (!analytics) finish.recordsEnabled = false;
          finishes.set(finish.attemptId, finish);
          if (finish.finishedAt !== null) newFinish = finish;
          const attempts = readArchive(values[keys.length]).archived.map(
            ({ attempt }) => attempt,
          );
          if (active) attempts.push(active);
          if (record?.previous && validSnapshot(record.previous))
            attempts.push(record.previous);
          const history = completionHistory(finishes, attempts);
          const previous = readAchievementEvidence(finishValue);
          achievements = achievementProgress(
            history,
            [],
            previous,
            achievementCatalogue,
            analytics,
          ).evidence;
          const known = new Set(previous?.awards.map(([id]) => id));
          newAchievementIds = achievements.awards
            .filter(
              ([id, evidence]) =>
                !known.has(id) && evidence.id === newFinish?.attemptId,
            )
            .map(([id]) => id);
          store.put(
            {
              schema: schemaVersion,
              records: Object.fromEntries(finishes),
              achievements,
            },
            finishKey,
          );
        }
      }
      let updated = emptyTable(revision);
      let archived: SavedAttempt[] | undefined;
      const legacy = legacyRecovery(record, active);
      if (switchesAttempt(active) || (!incomingId && legacy)) {
        const pairs = decodeArchive(values[keys.length]);
        if (
          pairs.some(
            ({ current }) =>
              current.id === active?.id || current.id === legacy?.id,
          )
        )
          throw new ArchiveError();
        if (incomingId) archiveTable(pairs, record);
        else if (legacy)
          pairs.push({ current: withoutHistory(legacy), previous: null });
        const index = pairs.findIndex(
          ({ current }) => current.id === incomingId,
        );
        if (resumeId) {
          if (index < 0) throw new TableConflict();
          const [pair] = pairs.splice(index, 1);
          updated = { ...updated, ...pair, touched };
          if (
            finishes?.has(pair.current.id) &&
            !completionFor(pair.current, null)
          )
            throw new Error("This puzzle is already finished.");
          if (recover) updated.current = withoutHistory(pair.current);
        } else if (next) {
          if (index >= 0) throw new TableConflict();
          updated = {
            ...updated,
            current: candidate,
            touched,
            created: touched,
          };
        }
        if (pairs.length || values[keys.length] !== undefined)
          store.put({ schema: schemaVersion, pairs }, archive);
        archived = savedAttempts(pairs);
      } else if (resumeId) {
        if (finishes?.has(resumeId) && active && !completionFor(active, null))
          throw new Error("This puzzle is already finished.");
        updated = { ...record!, touched };
      } else if (next) {
        let previous = withoutHistory(active);
        if (legacy) {
          try {
            const pairs = decodeArchive(values[keys.length]);
            if (pairs.some(({ current }) => current.id === active?.id))
              throw new ArchiveError();
            if (!pairs.some(({ current }) => current.id === legacy.id)) {
              pairs.push({ current: withoutHistory(legacy), previous: null });
              store.put({ schema: schemaVersion, pairs }, archive);
            }
            archived = savedAttempts(pairs);
          } catch (error) {
            if (!(error instanceof ArchiveError)) throw error;
            // Keep the older board recoverable while the archive is unreadable.
            previous = withoutHistory(legacy);
          }
        }
        updated = {
          ...updated,
          current: candidate,
          previous,
          touched,
          created: active ? record?.created : touched,
        };
      }
      store.put(updated, key);
      return {
        ...tableState(
          updated,
          Boolean(finishes) && !finishes?.has(updated.current?.id ?? ""),
        ),
        archived,
        completions: finish ? finishes : undefined,
        newFinish,
        clearedBoard:
          !next &&
          !resumeId &&
          pinRevision !== undefined &&
          record &&
          active === record.current &&
          validSnapshot(active) &&
          !legacy &&
          recordBytes(record) <= smallStorageDeletion
            ? { record, revision }
            : undefined,
        achievements,
        newAchievementIds,
        historyApplied: false,
      };
    },
    ([value, savedPlayers]) => {
      const record = decodeRecord(value);
      checkRevision(record, expectedRevision);
      const active = latestValid(record);
      const related = readsArchive(record, active) ? [archive] : [];
      if (incomingId || completionToWrite(active, next, resumeId, null))
        related.push(finishKey);
      if (photo && active?.id !== next?.id)
        related.push(
          ...photoOwners(decodePlayers(savedPlayers), player).map(photoKey),
        );
      return related;
    },
  );
}

// A finished board from before the journal schema has no known finish time.
function completionToWrite(
  active: Snapshot | null,
  next: TableAttempt | null,
  resumeId: string | undefined,
  now: number | null,
) {
  if (resumeId) return;
  const previous = active && completionFor(active, null);
  if (!next || (previous && active.id === next.id))
    return previous || undefined;
  return findGrid(next.grid) && completionFor(next, now);
}

function playerTable(
  table: unknown,
  archive: unknown,
  history: unknown,
  photos?: PhotoPuzzle[],
) {
  const canShow = (attempt: TableAttempt | null) =>
    !attempt ||
    !isPhotoId(attempt.artwork) ||
    (photos
      ? photos.some(({ id }) => id === attempt.artwork)
      : Boolean(findArtwork(attempt.artwork)));
  const state = { ...readTable(table), ...readArchive(archive) };
  const attempts = state.archived.map(({ attempt }) => attempt);
  if (state.attempt) attempts.push(state.attempt);
  if (state.earlier) attempts.push(state.earlier);
  if (!canShow(state.attempt)) {
    state.attempt = null;
    state.undo = state.redo = false;
  }
  if (!canShow(state.earlier)) state.earlier = null;
  state.archived = state.archived.filter(({ attempt }) => canShow(attempt));
  let records: Map<string, Completion>;
  try {
    records = decodeCompletions(history);
  } catch (error) {
    if (!(error instanceof CompletionError)) throw error;
    const recovered = completionHistory(new Map(), attempts);
    return {
      ...state,
      completions: recovered,
      rewardHistory: recovered,
      completionDamaged: true,
      achievements: undefined,
      undo: false,
      redo: false,
    };
  }
  const sealed = state.attempt && records.has(state.attempt.id);
  const rewardHistory = completionHistory(records, attempts, true);
  return {
    ...state,
    undo: !sealed && state.undo,
    redo: !sealed && state.redo,
    completions: rewardHistory.filter((row) => !row.awardOnly),
    rewardHistory,
    completionDamaged: false,
    achievements: readAchievementEvidence(history),
  };
}

function decodePlayers(value: unknown): Players {
  if (value === undefined) return { profiles: [], active: null };
  const saved = value as { schema: number } & Players;
  if (saved?.schema !== schemaVersion || !Array.isArray(saved.profiles)) {
    throw new Error("Player profiles use an unreadable save version.");
  }
  return saved;
}

export class PlayRuleError extends Error {
  constructor(reasons: readonly string[]) {
    super(
      `Choose new puzzle settings. ${[
        reasons.includes("piece-limit") &&
          "This size is above the current piece limit.",
        reasons.includes("turning-forbidden") &&
          "Turning is off for new puzzles.",
        reasons.includes("unknown-grid") && "This puzzle size is unavailable.",
      ]
        .filter(Boolean)
        .join(" ")}`,
    );
  }
}

function playOwner(roster: Players, id: string | null): PlayOwner {
  if (id === null) return { kind: "guest", preferences: roster.guestPlay };
  const profile = roster.profiles.find((entry) => entry.id === id);
  if (!profile) throw new ProfileError("This player is unavailable.");
  return {
    kind: "named",
    preferences: profile,
    permissions: profile.permissions,
  };
}

export function readPhotoPermission(id: string | null, pinRevision?: number) {
  return readOrWrite("readonly", [playersKey, pinKey], ([value, pin]) => {
    const roster = decodePlayers(value);
    if (roster.active !== id) return { decision: "player-changed" } as const;
    const owner = playOwner(roster, id);
    const permission =
      owner.kind === "named" ? owner.permissions?.photos : undefined;
    if (permission === "off") return { decision: "off" } as const;
    if (permission === "ask") {
      if (pinRevision === undefined) return { decision: "ask" } as const;
      checkPinRevision(pin, pinRevision);
    }
    return { decision: "open", version: authorizePhotoPicker() } as const;
  });
}

export class PhotoPermissionChanged extends Error {
  constructor(message = "Photo permission changed. Choose a source again.") {
    super(message);
  }
}

function photoOwners(roster: Pick<Players, "profiles">, viewer: string | null) {
  return viewer === null
    ? [null]
    : [
        viewer,
        ...roster.profiles.map(({ id }) => id).filter((id) => id !== viewer),
      ];
}

function visiblePhotos(
  viewer: string | null,
  owners: (string | null)[],
  records: unknown[],
) {
  const seen = new Set<string>();
  return owners.flatMap((owner, index) =>
    readPhotoPuzzles(
      owner === viewer
        ? records[index]
        : (Array.isArray(records[index])
            ? (records[index] as StoredPhoto[])
            : []
          )
            .filter((record) => record?.visibility === "family")
            .map(({ original: _, ...record }) => record),
    )
      .filter(({ id }) => {
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      })
      .map((photo) => ({ ...photo, owner })),
  );
}

export function photoFavouriteScope(roster: unknown, player: string | null) {
  return photoOwners(decodePlayers(roster), player);
}

export function canSeePhoto(
  id: string,
  player: string | null,
  owners: (string | null)[],
  records: unknown[],
) {
  return owners.some(
    (owner, index) =>
      Array.isArray(records[index]) &&
      (records[index] as StoredPhoto[]).some(
        (row) =>
          row?.id === id && (owner === player || row.visibility === "family"),
      ),
  );
}

function photoRecords(value: unknown): StoredPhoto[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new Error("Saved photos could not be read.");
  return value;
}

export const photoChangeKey = "pieceglade:photo-library-change";
const backupPhotoRevisionKey = "photo-backup-revision";

export function readPhotoChange() {
  try {
    return localStorage.getItem(photoChangeKey);
  } catch {
    return undefined;
  }
}

function announcePhotoChange() {
  try {
    localStorage.setItem(photoChangeKey, newId());
  } catch {
    // The save is already committed. Focus and visibility refresh from IndexedDB.
  } finally {
    window.dispatchEvent(new Event(photoChangeKey));
  }
}

export async function changePhotoPuzzle(
  owner: string | null,
  id: string,
  action: "share" | "delete" | "remove-original",
  pinRevision?: number,
) {
  await readOrWrite(
    "readwrite",
    [playersKey, pinKey, photoKey(owner)],
    ([value, pin, stored, ...saves], store) => {
      const roster = decodePlayers(value);
      if (roster.active !== owner)
        throw new PhotoPermissionChanged("The active player changed.");
      const profile = playOwner(roster, owner);
      const records = photoRecords(stored);
      const photo = records.find((record) => record?.id === id);
      if (!photo) throw new Error("This photo puzzle is no longer available.");
      if (action === "share") {
        const permission =
          profile.kind === "named" ? profile.permissions?.photoSharing : "off";
        if (permission === "off")
          throw new Error("Family sharing is off for this player.");
        if (permission !== "anyone") {
          if (pinRevision === undefined)
            throw new Error("Ask a grown-up to share this photo.");
          checkPinRevision(pin, pinRevision);
        }
      }
      if (action !== "share") {
        if (pinRevision === undefined)
          throw new Error("Ask a grown-up to remove this photo.");
        checkPinRevision(pin, pinRevision);
      }
      if (action === "delete") {
        for (const [index, player] of [
          null,
          ...roster.profiles.map(({ id }) => id),
        ].entries()) {
          const [table, archive, history, favourites] = saves.slice(
            index * 4,
            index * 4 + 4,
          );
          deletePhotoAttempts(
            store,
            player,
            id,
            table,
            archive,
            history,
            player === owner ? records : undefined,
          );
          if (Array.isArray(favourites) && favourites.includes(id))
            store.put(
              favourites.filter((entry) => entry !== id),
              favouriteKey(player),
            );
        }
      }
      if (action === "delete") {
        const remaining = records.filter((record) => record?.id !== id);
        if (remaining.length) store.put(remaining, photoKey(owner));
        else store.delete(photoKey(owner));
      } else {
        store.put(
          records.map((record) =>
            record?.id !== id
              ? record
              : action === "share"
                ? { ...record, visibility: "family" }
                : { ...record, original: undefined },
          ),
          photoKey(owner),
        );
      }
      store.put(newId(), backupPhotoRevisionKey);
    },
    ([value]) =>
      action === "delete"
        ? [null, ...decodePlayers(value).profiles.map(({ id }) => id)].flatMap(
            (id) => [
              tableKey(id),
              archiveKey(id),
              completionKey(id),
              favouriteKey(id),
            ],
          )
        : [],
  );
  announcePhotoChange();
}

function deletePhotoAttempts(
  store: IDBObjectStore,
  player: string | null,
  photo: string,
  table: unknown,
  archive: unknown,
  history: unknown,
  ownedPhotos?: StoredPhoto[],
) {
  const record = table as TableRecord | undefined;
  const savedArchive = archive as Partial<Archive> | undefined;
  const pairs = Array.isArray(savedArchive?.pairs) ? savedArchive.pairs : [];
  const savedHistory = history as
    { records?: Record<string, Completion> } | undefined;
  const removed: Snapshot[] = [];
  const keep = (snapshot: Snapshot | null) => {
    if (snapshot?.artwork !== photo) return true;
    removed.push(snapshot);
    return false;
  };
  const remaining = pairs.filter((pair) => {
    const keepCurrent = keep(pair?.current);
    const keepPrevious = keep(pair?.previous);
    return keepCurrent && keepPrevious;
  });
  if (record) {
    const current = keep(record.current) ? record.current : null;
    let previous = keep(record.previous) ? record.previous : null;
    if (
      current !== record.current &&
      validSnapshot(previous) &&
      (archive === undefined || Array.isArray(savedArchive?.pairs))
    ) {
      if (!remaining.some((pair) => pair?.current?.id === previous!.id))
        remaining.push({ current: withoutHistory(previous), previous: null });
      previous = null;
    }
    if (current !== record.current || previous !== record.previous)
      store.put(
        {
          ...record,
          current,
          previous,
          revision: Number.isSafeInteger(record.revision)
            ? record.revision + 1
            : 1,
        },
        tableKey(player),
      );
  }
  if (
    remaining.length !== pairs.length ||
    remaining.some((pair, index) => pair !== pairs[index])
  )
    store.put(
      { schema: schemaVersion, ...savedArchive, pairs: remaining },
      archiveKey(player),
    );

  const records = { ...savedHistory?.records };
  const deleted = new Map<string, Completion>();
  let changed = false;
  for (const [id, row] of Object.entries(records)) {
    if (row?.artwork !== photo) continue;
    changed = true;
    try {
      const finish = decodeCompletions({
        schema: schemaVersion,
        records: { [id]: row },
      }).get(id)!;
      const {
        attemptId,
        artwork,
        pieces,
        rules,
        finishedAt,
        activity,
        grid,
        mode,
        recordsEnabled,
      } = finish;
      const cut: TableCut =
        finish.engineVersion === seededEngineVersion
          ? {
              engineVersion: seededEngineVersion,
              grid,
              seed: finish.seed,
              artworkVersion: finish.artworkVersion,
            }
          : { engineVersion, grid: "2x2" };
      // Keep the commit order used for record comparisons.
      records[id] = {
        ...cut,
        attemptId,
        artwork,
        pieces,
        rules: { turning: rules.turning },
        finishedAt,
        activity,
        ...(mode && { mode }),
        ...(recordsEnabled === false && { recordsEnabled }),
        photoDeleted: true,
        ...(finish.awardOnly && { awardOnly: true as const }),
      };
    } catch (error) {
      if (!(error instanceof CompletionError)) throw error;
      delete records[id];
    }
  }
  for (const snapshot of removed.filter(validSnapshot)) {
    const finish = completionFor(snapshot, null);
    if (
      finish &&
      !Object.hasOwn(records, finish.attemptId) &&
      !deleted.has(finish.attemptId)
    )
      deleted.set(finish.attemptId, { ...finish, photoDeleted: true });
  }
  let achievements = readAchievementEvidence(history);
  if (ownedPhotos) {
    achievements = achievementProgress(
      [],
      readPhotoPuzzles(ownedPhotos),
      achievements,
      achievementCatalogue,
    ).evidence;
    achievements.removedPhotos = (achievements.removedPhotos ?? 0) + 1;
  }
  const hasPhotoAward = achievements?.awards.some(
    ([, evidence]) => evidence.artwork === photo,
  );
  if (hasPhotoAward && achievements) {
    achievements.awards = achievements.awards.map(([key, evidence]) =>
      evidence.artwork !== photo
        ? [key, evidence]
        : [
            key,
            {
              ...evidence,
              id: evidence.id === photo ? "photo-deleted" : evidence.id,
              artwork: "photo-deleted",
            },
          ],
    );
  }
  if (changed || deleted.size || ownedPhotos || hasPhotoAward)
    store.put(
      {
        schema: schemaVersion,
        ...savedHistory,
        ...(achievements && { achievements }),
        records: { ...records, ...Object.fromEntries(deleted) },
      },
      completionKey(player),
    );
}

export async function savePhotoPuzzle(
  id: string | null,
  version: string,
  photo: PhotoPuzzle,
) {
  const key = photoKey(id);
  const encoded = await encodePhoto(photo);
  if (!readPhotoPuzzles([encoded]).length)
    throw new Error("Invalid photo puzzle.");
  await readOrWrite(
    "readwrite",
    [playersKey, key, completionKey(id)],
    ([value, stored, history], store) => {
      const roster = decodePlayers(value);
      if (roster.active !== id) throw new PhotoPermissionChanged();
      const owner = playOwner(roster, id);
      if (owner.kind === "named" && owner.permissions?.photos === "off")
        throw new PhotoPermissionChanged(
          "Photo puzzles are off for this player. A grown-up can change this in Play permissions.",
        );
      if (photoPermissionVersion() !== version)
        throw new PhotoPermissionChanged();
      const rules = checkNewAttempt(owner, {
        grid: photo.grid,
        turning: false,
      });
      if (!rules.ok) throw new PlayRuleError(rules.reasons);
      if (
        encoded.original &&
        owner.kind === "named" &&
        owner.permissions?.keepPhotoOriginals === false
      )
        throw new PhotoPermissionChanged(
          "Keeping originals is off for this player. Return to the crop and clear the option.",
        );
      const existing = photoRecords(stored);
      const number =
        Math.max(
          0,
          ...readPhotoPuzzles(existing).map((entry) => entry.number ?? 0),
        ) + 1;
      const records = [
        ...existing,
        {
          ...encoded,
          owner: id,
          visibility: "personal",
          number,
          createdAt: Date.now(),
        },
      ];
      store.put(records, key);
      store.put(newId(), backupPhotoRevisionKey);
      try {
        const completions = decodeCompletions(history);
        const achievements = achievementProgress(
          [],
          readPhotoPuzzles(records),
          readAchievementEvidence(history),
          achievementCatalogue,
        ).evidence;
        store.put(
          {
            schema: schemaVersion,
            records: Object.fromEntries(completions),
            achievements,
          },
          completionKey(id),
        );
      } catch (error) {
        if (!(error instanceof CompletionError)) throw error;
      }
    },
  );
  return readSavedPhotos(id);
}

export function readSavedPhotos(id: string | null, requireActive = true) {
  return readOrWrite(
    "readonly",
    [playersKey],
    ([value, ...records]) => {
      const roster = decodePlayers(value);
      if (requireActive && roster.active !== id)
        throw new Error("The active player changed. Open Create again.");
      playOwner(roster, id);
      return visiblePhotos(id, photoOwners(roster, id), records);
    },
    ([value]) => photoOwners(decodePlayers(value), id).map(photoKey),
  );
}

export function loadPlayers() {
  return readOrWrite("readonly", [playersKey], ([value]) =>
    decodePlayers(value),
  );
}

export function loadActiveTable() {
  function roster(value: unknown) {
    try {
      const {
        profiles,
        active,
        guestLook,
        guestPlay,
        guestRecentGrids,
        guestAccessibility,
      } = decodePlayers(value);
      const player = profiles.find((profile) => profile.id === active) ?? null;
      return {
        profiles,
        player,
        guestLook,
        guestPlay,
        guestRecentGrids,
        guestAccessibility,
      };
    } catch {
      return {
        profiles: [],
        player: null,
        guestLook: undefined,
        guestPlay: undefined,
        guestRecentGrids: undefined,
        guestAccessibility: undefined,
      };
    }
  }
  return readOrWrite(
    "readonly",
    [playersKey],
    ([value, table, archive, history, ...photos]) => ({
      player: roster(value),
      table,
      archive,
      history,
      photos: visiblePhotos(
        roster(value).player?.id ?? null,
        photoOwners(roster(value), roster(value).player?.id ?? null),
        photos,
      ),
    }),
    ([value]) => {
      const id = roster(value).player?.id ?? null;
      return [
        tableKey(id),
        archiveKey(id),
        completionKey(id),
        ...photoOwners(roster(value), id).map(photoKey),
      ];
    },
  ).then(({ player, table, archive, history, photos }) => {
    setPhotoPuzzles(photos);
    return { ...player, state: playerTable(table, archive, history, photos) };
  });
}

export function readPhotoLibraryState(id: string | null) {
  return readOrWrite(
    "readonly",
    [playersKey, tableKey(id), archiveKey(id), completionKey(id)],
    ([value, table, archive, history, ...records]) => {
      const photos = visiblePhotos(
        id,
        photoOwners(decodePlayers(value), id),
        records,
      );
      return { photos, state: playerTable(table, archive, history, photos) };
    },
    ([value]) => photoOwners(decodePlayers(value), id).map(photoKey),
  );
}

export function selectPlayer(id: string | null) {
  return readOrWrite(
    "readwrite",
    [playersKey, tableKey(id), archiveKey(id), completionKey(id)],
    ([value, table, archive, history, ...photos], store) => {
      const roster = decodePlayers(value);
      const { profiles } = roster;
      if (id !== null && !profiles.some((profile) => profile.id === id)) {
        throw new ProfileError("This player is unavailable.");
      }
      if (roster.active !== id) invalidatePhotoPermission();
      store.put({ ...roster, schema: schemaVersion, active: id }, playersKey);
      return {
        profiles,
        sources: {
          table,
          archive,
          history,
          photos: visiblePhotos(id, photoOwners(roster, id), photos),
        },
        guestLook: roster.guestLook,
        guestPlay: roster.guestPlay,
        guestRecentGrids: roster.guestRecentGrids,
        guestAccessibility: roster.guestAccessibility,
      };
    },
    ([value]) => photoOwners(decodePlayers(value), id).map(photoKey),
  ).then(({ sources, ...result }) => {
    setPhotoPuzzles(sources.photos);
    return {
      ...result,
      state: playerTable(
        sources.table,
        sources.archive,
        sources.history,
        sources.photos,
      ),
    };
  });
}

export class ProfileError extends Error {}

function nameKey(name: string) {
  return name.normalize("NFKC").trim().toLowerCase();
}

export function createProfile(
  details: Omit<Profile, "id">,
  guestRevision: number | undefined,
  pinRevision: number,
) {
  let profile = { ...details, name: details.name.trim(), id: newId() };
  const keys =
    guestRevision === undefined
      ? [playersKey, pinKey]
      : [
          playersKey,
          pinKey,
          guestKey,
          archiveKey(null),
          completionKey(null),
          photoKey(null),
        ];
  return readOrWrite(
    "readwrite",
    keys,
    (values, store) => {
      const [value, pin] = values;
      const [guestTable, guestArchive, history, photos] =
        guestRevision === undefined ? [] : values.slice(2, 6);
      const otherPhotos = values.slice(keys.length);
      checkPinRevision(pin, pinRevision);
      const roster = decodePlayers(value);
      const { profiles } = roster;
      if (profiles.length >= profileLimit) {
        throw new ProfileError("All eight player profiles are in use.");
      }
      const name = nameKey(profile.name);
      if (!name) throw new ProfileError("Enter a name for this player.");
      if (
        name === "guest" ||
        profiles.some((player) => nameKey(player.name) === name)
      ) {
        throw new ProfileError("That name is already in use.");
      }

      let state = playerTable(undefined, undefined, undefined);
      if (guestRevision !== undefined) {
        profile = {
          ...profile,
          help: profile.help ?? roster.guestPlay?.help,
          pinnedMode: profile.pinnedMode ?? roster.guestPlay?.pinnedMode,
          showTimer: profile.showTimer ?? roster.guestPlay?.showTimer,
          trackTime: profile.trackTime ?? roster.guestPlay?.trackTime,
          performanceAnalytics:
            profile.performanceAnalytics ??
            roster.guestPlay?.performanceAnalytics,
          recentGrids: roster.guestRecentGrids,
        };
        const record = decodeRecord(guestTable);
        checkRevision(record, guestRevision);
        state = playerTable(
          record,
          guestArchive,
          history,
          readPhotoPuzzles(photos),
        );
        if (
          !record ||
          (!state.attempt &&
            !state.archived.length &&
            !state.archiveDamaged &&
            !state.completions.length &&
            !state.completionDamaged)
        ) {
          throw new ProfileError("There is no saved Guest table to keep.");
        }
        store.put(record, tableKey(profile.id));
        if (guestArchive !== undefined) {
          if (state.archiveDamaged) throw new ArchiveError();
          store.put(guestArchive, archiveKey(profile.id));
          store.delete(archiveKey(null));
        }
        if (history !== undefined) {
          if (state.completionDamaged) throw new CompletionError();
          store.put(history, completionKey(profile.id));
          store.delete(completionKey(null));
        }
        if (Array.isArray(photos)) {
          store.put(
            photos.map((photo) => ({ ...photo, owner: profile.id })),
            photoKey(profile.id),
          );
          store.delete(photoKey(null));
          store.put(newId(), backupPhotoRevisionKey);
        }
        store.put(emptyTable(record.revision + 1), guestKey);
      }
      const updated = [...profiles, profile];
      invalidatePhotoPermission();
      store.put(
        {
          ...roster,
          schema: schemaVersion,
          profiles: updated,
          active: profile.id,
        },
        playersKey,
      );
      return {
        profile,
        profiles: updated,
        state,
        photos: visiblePhotos(
          profile.id,
          [profile.id, ...roster.profiles.map(({ id }) => id)],
          [photos, ...otherPhotos],
        ),
      };
    },
    ([value]) => decodePlayers(value).profiles.map(({ id }) => photoKey(id)),
  ).then(({ photos, ...result }) => {
    setPhotoPuzzles(photos);
    if (guestRevision !== undefined) announcePhotoChange();
    return result;
  });
}

function mergePreferenceEdits<T extends object>(
  stored: T,
  initial: T,
  edited: T,
): T {
  const result = { ...stored };
  for (const key of Object.keys(edited) as (keyof T)[]) {
    if (edited[key] !== initial[key]) result[key] = edited[key];
  }
  return result;
}

export function savePlayerPreferences(
  id: string | null,
  initial: PlayerPreferences,
  preferences: PlayerPreferences,
) {
  return readOrWrite("readwrite", [playersKey], ([value], store) => {
    const roster = decodePlayers(value);
    const profile = roster.profiles.find((player) => player.id === id);
    if (id !== null && !profile)
      throw new ProfileError("This player is unavailable.");
    const storedLook =
      (profile ? profile.look : roster.guestLook) ?? defaultLook;
    const look = mergePreferenceEdits(
      storedLook,
      initial.look,
      preferences.look,
    );
    const storedPlay = profile ?? roster.guestPlay;
    if (
      profile?.permissions?.allowTimer === false &&
      initial.showTimer !== preferences.showTimer &&
      preferences.showTimer
    )
      throw new ProfileError("A grown-up turned timer display off.");
    if (
      profile?.permissions?.allowTurning === false &&
      initial.help?.turning !== preferences.help?.turning &&
      preferences.help?.turning
    )
      throw new ProfileError("A grown-up turned turning off for new puzzles.");
    const help = mergePlayFields(
      storedPlay?.help,
      initial.help,
      preferences.help,
    );
    const trackTime =
      initial.trackTime === preferences.trackTime
        ? storedPlay?.trackTime
        : preferences.trackTime;
    const play = {
      help,
      pinnedMode:
        initial.pinnedMode === preferences.pinnedMode
          ? storedPlay?.pinnedMode
          : preferences.pinnedMode,
      trackTime,
      performanceAnalytics:
        initial.performanceAnalytics === preferences.performanceAnalytics
          ? storedPlay?.performanceAnalytics
          : preferences.performanceAnalytics,
      timeTrackingRevision:
        (storedPlay?.trackTime !== false) === (trackTime !== false)
          ? storedPlay?.timeTrackingRevision
          : (storedPlay?.timeTrackingRevision ?? 0) + 1,
      showTimer:
        initial.showTimer === preferences.showTimer
          ? storedPlay?.showTimer
          : preferences.showTimer,
    };
    const age =
      initial.age === preferences.age ? profile?.age : preferences.age;
    const storedAccess = profile
      ? profile.accessibility
      : roster.guestAccessibility;
    const accessibility = mergePreferenceEdits(
      { ...storedAccess, ...readTableAccessibility(storedAccess) },
      readTableAccessibility(initial.accessibility),
      readTableAccessibility(
        preferences.accessibility ?? initial.accessibility,
      ),
    );
    const player = profile
      ? { ...profile, ...play, age, look, accessibility }
      : null;
    const profiles = player
      ? roster.profiles.map((entry) => (entry.id === id ? player : entry))
      : roster.profiles;
    const guestLook = player ? roster.guestLook : look;
    const guestPlay = player ? roster.guestPlay : play;
    const guestAccessibility = player
      ? roster.guestAccessibility
      : accessibility;
    store.put(
      {
        ...roster,
        schema: schemaVersion,
        profiles,
        guestLook,
        guestAccessibility,
        guestPlay,
      },
      playersKey,
    );
    return { player, profiles, guestLook, guestAccessibility, guestPlay };
  });
}

function mergePlayFields<T extends object>(
  stored?: T,
  initial?: T,
  edited?: T,
) {
  return edited === undefined
    ? stored
    : mergePreferenceEdits(stored ?? ({} as T), initial ?? ({} as T), edited);
}

export function savePlayPermissions(
  id: string,
  initial: PlayPermissions,
  edited: PlayPermissions,
  pinRevision: number,
  confirmRemoveOriginals = false,
) {
  return readOrWrite(
    "readwrite",
    [playersKey, pinKey, photoKey(id)],
    ([value, pin, photos], store) => {
      checkPinRevision(pin, pinRevision);
      const roster = decodePlayers(value);
      const profile = roster.profiles.find((entry) => entry.id === id);
      if (!profile) throw new ProfileError("This player is unavailable.");
      const permissions = mergePlayFields(profile.permissions, initial, edited);
      if (
        (permissions?.photos ?? "allow") !==
          (profile.permissions?.photos ?? "allow") ||
        (permissions?.keepPhotoOriginals !== false) !==
          (profile.permissions?.keepPhotoOriginals !== false)
      )
        invalidatePhotoPermission();
      if (
        permissions?.keepPhotoOriginals === false &&
        profile.permissions?.keepPhotoOriginals !== false
      ) {
        const records = photoRecords(photos);
        if (records.some((record) => record?.original)) {
          if (!confirmRemoveOriginals)
            throw new Error("Confirm removal of kept originals before saving.");
          store.put(
            records.map((record) =>
              record?.original ? { ...record, original: undefined } : record,
            ),
            photoKey(id),
          );
          store.put(newId(), backupPhotoRevisionKey);
        }
      }
      const player = { ...profile, permissions };
      const profiles = roster.profiles.map((entry) =>
        entry.id === id ? player : entry,
      );
      store.put({ ...roster, schema: schemaVersion, profiles }, playersKey);
      return player;
    },
  ).then((player) => {
    if (confirmRemoveOriginals) announcePhotoChange();
    return player;
  });
}

const smallStorageDeletion = 1_000_000;
export const storageUndoMs = 10_000;

export type BackupScope =
  | { kind: "everything" }
  | { kind: "player"; player: string | null }
  | { kind: "puzzle"; player: string | null; artwork: string };

type BackupSource = {
  items: {
    kind: string;
    owner: string | null;
    id: string | null;
    data: unknown;
  }[];
  photos: (PhotoPuzzle & { owner: string | null })[];
  photoRevision: unknown;
};

function omittedPhotoArtwork(artwork: string) {
  const id = artwork.slice("photo-".length);
  return `omitted-photo:${[0, 8, 16, 24]
    .map((start) =>
      hashText(id.slice(start, start + 8))
        .toString(16)
        .padStart(8, "0"),
    )
    .join("")}`;
}

export function readBackup(
  scope: BackupScope,
  includePhotos: boolean,
  pinRevision: number,
  handoff?: (source: BackupSource) => void,
): Promise<BackupSource> {
  const ownerIds = (roster: Players) => [
    null,
    ...roster.profiles.map(({ id }) => id),
  ];
  const selected = (id: string | null) =>
    scope.kind === "everything" || scope.player === id;
  const inScope = (artwork: string) =>
    scope.kind !== "puzzle" || scope.artwork === artwork;
  const progressKeys = (id: string | null) => [
    tableKey(id),
    archiveKey(id),
    completionKey(id),
    favouriteKey(id),
  ];
  return readOrWrite(
    "readonly",
    [playersKey, pinKey, backupPhotoRevisionKey],
    ([raw, pin, photoRevision, ...data]) => {
      checkPinRevision(pin, pinRevision);
      const roster = decodePlayers(raw);
      const owners = ownerIds(roster);
      const players = owners.filter(selected);
      if (!players.length) throw new TableConflict();
      const records = data.slice(0, owners.length);
      const photos = new Map<string, PhotoPuzzle & { owner: string | null }>();
      const usedPhotos = new Set<string>();
      const profiles = new Map(
        roster.profiles.map((profile) => [profile.id, profile]),
      );
      for (const [index, owner] of owners.entries()) {
        for (const photo of readPhotoPuzzles(records[index])) {
          if (photos.has(photo.id))
            throw new Error("Photo ownership could not be verified.");
          photos.set(photo.id, { ...photo, owner });
        }
      }
      const items: BackupSource["items"] = [];
      for (const [index, player] of players.entries()) {
        const [table, archive, history, favourites] = data.slice(
          owners.length + index * 4,
          owners.length + index * 4 + 4,
        );
        const profile = player === null ? undefined : profiles.get(player);
        const visible = (id: string) =>
          player === null
            ? photos.get(id)?.owner === null
            : canSeePhoto(id, player, owners, records);
        function permitted(artwork: string) {
          if (!inScope(artwork)) return false;
          if (!isPhotoId(artwork)) return true;
          const photo = photos.get(artwork);
          return Boolean(
            includePhotos &&
            photo &&
            visible(artwork) &&
            profile?.permissions?.photoBackups !== "never" &&
            (photo.owner === null ||
              profiles.get(photo.owner)?.permissions?.photoBackups !== "never"),
          );
        }
        function usable(artwork: string) {
          if (!permitted(artwork)) return false;
          if (isPhotoId(artwork)) usedPhotos.add(artwork);
          return true;
        }
        const favs = [...readFavourites(favourites)].filter(usable);
        items.push({
          kind: "player",
          owner: player,
          id: null,
          data: {
            profile,
            ...(player === null && {
              look: roster.guestLook,
              play: roster.guestPlay,
              recentGrids: roster.guestRecentGrids,
              accessibility: roster.guestAccessibility,
            }),
            favourites: favs,
          },
        });
        const record = decodeRecord(table);
        const attempts = new Map(
          decodeArchive(archive).map((pair) => [pair.current.id, pair]),
        );
        const tableAttempt = latestValid(record);
        if (tableAttempt && record) {
          const earlier = record.previous;
          if (
            validSnapshot(earlier) &&
            earlier.id !== tableAttempt.id &&
            !attempts.has(earlier.id)
          )
            attempts.set(earlier.id, { current: earlier, previous: null });
          attempts.set(tableAttempt.id, {
            current: tableAttempt,
            previous:
              earlier !== tableAttempt &&
              validSnapshot(earlier) &&
              earlier.id === tableAttempt.id
                ? earlier
                : null,
            created: record.created,
            touched: record.touched,
          });
        }
        for (const [id, { current, previous, created, touched }] of attempts) {
          if (!usable(current.artwork)) continue;
          items.push({
            kind: "attempt",
            owner: player,
            id,
            data: {
              current,
              previous: previous?.artwork === current.artwork ? previous : null,
              created,
              touched,
              onTable: tableAttempt?.id === id,
            },
          });
        }
        const finishes = completionHistory(
          decodeCompletions(history),
          [...attempts.values()].map(({ current }) => current),
          true,
        );
        for (const finish of finishes) {
          if (!inScope(finish.artwork)) continue;
          let entry = finish;
          if (
            isPhotoId(finish.artwork) &&
            (finish.photoDeleted || !usable(finish.artwork))
          ) {
            if (
              !visible(finish.artwork) &&
              (!finish.photoDeleted || photos.has(finish.artwork))
            )
              continue;
            const artwork = omittedPhotoArtwork(finish.artwork);
            entry = {
              ...finish,
              artwork,
              photoDeleted: true,
              ...(finish.engineVersion === seededEngineVersion && {
                artworkVersion: artwork,
              }),
            };
          }
          items.push({
            kind: "completion",
            owner: player,
            id: finish.attemptId,
            data: entry,
          });
        }
        const evidence = readAchievementEvidence(history);
        if (evidence) {
          const filter = (
            entry: AchievementEvidence["collections"][number],
          ) => {
            const [key, value] = entry;
            if (!inScope(value.artwork)) return [];
            if (!isPhotoId(value.artwork) || usable(value.artwork))
              return [entry];
            if (photos.has(value.artwork) && !visible(value.artwork)) return [];
            const artwork = omittedPhotoArtwork(value.artwork);
            return [
              [
                key,
                {
                  ...value,
                  artwork,
                  id: value.id === value.artwork ? artwork : value.id,
                },
              ] as typeof entry,
            ];
          };
          items.push({
            kind: "achievements",
            owner: player,
            id: null,
            data: {
              awards: evidence.awards.flatMap(filter),
              collections: evidence.collections.flatMap(filter),
              removedPhotos:
                scope.kind === "puzzle" ? undefined : evidence.removedPhotos,
            },
          });
        }
        for (const photo of photos.values())
          if (photo.owner === player) usable(photo.id);
      }
      if (scope.kind === "everything")
        items.push({
          kind: "device",
          owner: null,
          id: null,
          data: { active: roster.active },
        });
      const source = {
        items,
        photoRevision,
        photos: [...usedPhotos].map((id) => {
          const { original, ...photo } = photos.get(id)!;
          return {
            ...photo,
            original:
              selected(photo.owner) &&
              (photo.owner === null ||
                profiles.get(photo.owner)?.permissions?.keepPhotoOriginals !==
                  false)
                ? original
                : undefined,
          };
        }),
      };
      handoff?.(source);
      return source;
    },
    ([raw]) => {
      const owners = ownerIds(decodePlayers(raw));
      return [
        ...owners.map(photoKey),
        ...owners.filter(selected).flatMap(progressKeys),
      ];
    },
  );
}

function recordBytes(value: unknown) {
  return value === undefined
    ? 0
    : new TextEncoder().encode(JSON.stringify(value)).length;
}

function storageBoard(record: TableRecord | undefined, id: string) {
  const current = record?.current;
  const previous = record?.previous;
  if (validSnapshot(current) && current.id === id)
    return {
      ...record,
      current,
      previous: previous?.id === id ? previous : null,
    };
  if (validSnapshot(previous) && previous.id === id)
    return { current: previous, previous: null };
}

function storageVersion(
  board: SnapshotPair | undefined,
  finish: Completion | undefined,
) {
  return JSON.stringify([board, finish]);
}

function finishVersion(finish: Completion | undefined) {
  if (!finish) return;
  const { activity, mode, recordsEnabled, ...definition } = finish;
  return JSON.stringify([definition, activity, mode, recordsEnabled]);
}

export function readStorageUsage() {
  const keysFor = (id: string | null) => [
    tableKey(id),
    archiveKey(id),
    completionKey(id),
    photoKey(id),
    favouriteKey(id),
  ];
  return readOrWrite(
    "readonly",
    [playersKey, pinKey],
    ([value, , ...data]) => {
      const roster = decodePlayers(value);
      return [{ id: null, name: "Guest" }, ...roster.profiles].map(
        ({ id, name }, index) => {
          const [table, archive, history, photos, favourites] = data.slice(
            index * 5,
            index * 5 + 5,
          );
          let record: TableRecord | undefined;
          let damaged = false;
          try {
            record = decodeRecord(table);
          } catch {
            damaged = true;
          }
          const pairs = readArchive(archive);
          damaged ||= pairs.archiveDamaged;
          const finishes = new Map<string, Completion>();
          try {
            for (const [key, finish] of decodeCompletions(history))
              finishes.set(key, finish);
          } catch (error) {
            if (!(error instanceof CompletionError)) throw error;
            damaged = true;
          }
          const rawPairs = pairs.archiveDamaged ? [] : decodeArchive(archive);
          const evidence = readAchievementEvidence(history);
          let favouriteArtwork: string[] = [];
          try {
            favouriteArtwork = [...readFavourites(favourites)];
          } catch {
            // Unreadable favourites do not invalidate the saved boards.
          }
          const ids = new Set([
            ...[record?.current, record?.previous]
              .filter(validSnapshot)
              .map(({ id }) => id),
            ...rawPairs.map(({ current }) => current.id),
            ...[...finishes.values()]
              .filter((row) => !row.awardOnly)
              .map(({ attemptId }) => attemptId),
          ]);
          return {
            id,
            name,
            damaged,
            backupArtwork: [
              ...favouriteArtwork,
              ...[...finishes.values()].map(({ artwork }) => artwork),
              ...[
                ...(evidence?.awards ?? []),
                ...(evidence?.collections ?? []),
              ].map(([, { artwork }]) => artwork),
            ],
            progressBytes:
              recordBytes(table) + recordBytes(archive) + recordBytes(history),
            photos: readPhotoPuzzles(photos).map((photo) => ({
              id: photo.id,
              visibility: photo.visibility,
              name:
                photo.number === 1
                  ? "Photo puzzle"
                  : `Photo puzzle ${photo.number}`,
              bytes:
                photo.master.size +
                (photo.original?.size ?? 0) +
                photo.thumbnails.reduce((sum, image) => sum + image.size, 0),
            })),
            boards: [...ids].flatMap((id) => {
              const board =
                storageBoard(record, id) ??
                rawPairs.find(({ current }) => current.id === id);
              const finish = finishes.get(id);
              const item = board?.current ?? finish;
              return item
                ? [
                    {
                      id,
                      artwork: item.artwork,
                      grid: item.grid,
                      date: epoch(board?.touched) ?? finish?.finishedAt,
                      board: Boolean(board),
                      onTable: Boolean(storageBoard(record, id)),
                      finish: Boolean(
                        finish ||
                        (board?.current && completionFor(board.current, null)),
                      ),
                      bytes: recordBytes(board) + recordBytes(finish),
                      version: storageVersion(board, finish),
                    },
                  ]
                : [];
            }),
          };
        },
      );
    },
    ([value]) =>
      [null, ...decodePlayers(value).profiles.map(({ id }) => id)].flatMap(
        keysFor,
      ),
  );
}

function storagePhotoIds(board: SnapshotPair | undefined) {
  return [board?.current?.artwork, board?.previous?.artwork].filter(
    (id): id is string => Boolean(id && isPhotoId(id)),
  );
}

function checkStoragePhotos(
  board: SnapshotPair | undefined,
  player: string | null,
  roster: Players,
  photos: unknown[],
) {
  const owners = photoOwners(roster, player);
  if (
    storagePhotoIds(board).some(
      (id) => !canSeePhoto(id, player, owners, photos),
    )
  )
    throw new TableConflict();
}

export async function removeStorageAttempt(
  player: string | null,
  id: string,
  version: string,
  action: "clear" | "delete",
  pinRevision: number,
) {
  const key = tableKey(player);
  const archive = archiveKey(player);
  const finishKey = completionKey(player);
  const keys = [key, archive, finishKey, playersKey, pinKey];
  const change = <T>(
    apply: (
      record: TableRecord | undefined,
      pairs: ArchivedPair[],
      finishes: Map<string, Completion>,
      store: IDBObjectStore,
      history: unknown,
      analytics: boolean,
    ) => T,
    restoring?: SnapshotPair,
  ) =>
    readOrWrite(
      "readwrite",
      keys,
      ([table, savedArchive, history, players, pin, ...photos], store) => {
        checkPinRevision(pin, pinRevision);
        const roster = decodePlayers(players);
        const owner = playOwner(roster, player);
        checkStoragePhotos(restoring, player, roster, photos);
        const record = decodeRecord(table);
        if (table !== undefined && !record) throw new TableConflict();
        return apply(
          record,
          decodeArchive(savedArchive),
          decodeCompletions(history),
          store,
          history,
          owner.preferences?.performanceAnalytics !== false,
        );
      },
      ([, , , roster]) =>
        storagePhotoIds(restoring).length
          ? photoOwners(decodePlayers(roster), player).map(photoKey)
          : [],
    );
  const saveArchive = (store: IDBObjectStore, pairs: ArchivedPair[]) => {
    if (pairs.length) store.put({ schema: schemaVersion, pairs }, archive);
    else store.delete(archive);
  };
  const saveFinishes = (
    store: IDBObjectStore,
    records: Map<string, Completion>,
    history: unknown,
    achievements = readAchievementEvidence(history),
  ) =>
    store.put(
      {
        ...(history as object | undefined),
        schema: schemaVersion,
        records: Object.fromEntries(records),
        ...(achievements && { achievements }),
      },
      finishKey,
    );

  const removed = await change(
    (record, pairs, finishes, store, history, analytics) => {
      const onTable = storageBoard(record, id);
      const index = pairs.findIndex(({ current }) => current.id === id);
      if (onTable && index >= 0) throw new ArchiveError();
      const board = onTable ?? pairs[index];
      const priorFinish = finishes.get(id);
      if (
        (!board &&
          (action === "clear" || !priorFinish || priorFinish.awardOnly)) ||
        version !== storageVersion(board, priorFinish)
      )
        throw new TableConflict();
      const finish =
        priorFinish ??
        (board?.current && completionFor(board.current, null)) ??
        undefined;
      const written =
        finish && action === "delete"
          ? { ...finish, awardOnly: true as const }
          : finish;
      let achievementEvidence = readAchievementEvidence(history);
      if (finish && action === "delete") {
        const attempts = [
          record?.current,
          record?.previous,
          ...pairs.map(({ current }) => current),
        ].filter(validSnapshot);
        // Capture earned awards against the original live records before deletion.
        achievementEvidence = achievementProgress(
          completionHistory(finishes, attempts),
          [],
          achievementEvidence,
          achievementCatalogue,
          analytics,
        ).evidence;
      }
      let tableRevision: number | undefined;
      if (onTable && record) {
        tableRevision = record.revision + 1;
        const current = record.current?.id === id ? null : record.current;
        const previous = record.previous?.id === id ? null : record.previous;
        if (
          (current && !validSnapshot(current)) ||
          (previous && !validSnapshot(previous))
        )
          throw new TableConflict();
        store.put(
          {
            ...record,
            revision: tableRevision,
            current: current ?? previous,
            previous: current ? previous : null,
          },
          key,
        );
      } else if (index >= 0) {
        pairs.splice(index, 1);
        saveArchive(store, pairs);
      }
      if (written && written !== priorFinish) {
        finishes.set(id, written);
        saveFinishes(store, finishes, history, achievementEvidence);
      }
      return { record, tableRevision, index, board, priorFinish, written };
    },
  );
  if (
    recordBytes(removed.board) + recordBytes(removed.priorFinish) >
    smallStorageDeletion
  )
    return;
  const expires = Date.now() + storageUndoMs;
  return {
    expires,
    restore: () =>
      change(
        (record, pairs, finishes, store, history) => {
          if (
            Date.now() >= expires ||
            (removed.tableRevision !== undefined &&
              record?.revision !== removed.tableRevision) ||
            storageBoard(record, id) ||
            pairs.some(({ current }) => current.id === id) ||
            finishVersion(finishes.get(id)) !== finishVersion(removed.written)
          )
            throw new TableConflict();
          if (removed.tableRevision !== undefined)
            store.put(
              { ...removed.record, revision: removed.tableRevision + 1 },
              key,
            );
          else if (removed.index >= 0) {
            pairs.splice(removed.index, 0, removed.board as ArchivedPair);
            saveArchive(store, pairs);
          }
          if (removed.written) {
            if (removed.priorFinish) finishes.set(id, removed.priorFinish);
            else finishes.delete(id);
            saveFinishes(store, finishes, history);
          }
        },
        removed.tableRevision === undefined ? removed.board : removed.record,
      ),
  };
}

export function restoreClearedBoard(
  player: string | null,
  pinRevision: number,
  cleared: { record: TableRecord; revision: number },
  expires: number,
) {
  const key = tableKey(player);
  return readOrWrite(
    "readwrite",
    [key, archiveKey(player), playersKey, pinKey],
    ([value, archive, players, pin, ...photos], store) => {
      checkPinRevision(pin, pinRevision);
      const roster = decodePlayers(players);
      playOwner(roster, player);
      checkStoragePhotos(cleared.record, player, roster, photos);
      const record = decodeRecord(value);
      checkRevision(record, cleared.revision);
      if (
        Date.now() >= expires ||
        latestValid(record) ||
        decodeArchive(archive).some(
          ({ current }) => current.id === cleared.record.current?.id,
        )
      )
        throw new TableConflict();
      store.put({ ...cleared.record, revision: cleared.revision + 1 }, key);
    },
    ([, , roster]) =>
      storagePhotoIds(cleared.record).length
        ? photoOwners(decodePlayers(roster), player).map(photoKey)
        : [],
  );
}
