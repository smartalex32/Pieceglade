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
  discardPhotoUndo,
  lastBackupKey,
  mergeSafetyKey,
  openDatabase,
  updateJournalKey,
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
  journalCompletionFor,
  matchesCompletion,
  samePuzzle,
  type Completion,
} from "./completions";
import {
  encodePhoto,
  isOmittedPhotoId,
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
  journalErased?: true;
  timingErased?: true;
  photoColours?: number[];
  studio?: import("./studio-tools").StudioView;
};

export type Snapshot = TableAttempt & {
  checksum: string;
  history?: AttemptHistory;
};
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
export type ArchivedPair = SnapshotPair & { current: Snapshot };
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
  backupPhotoOwners?: string[];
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

export function validSnapshot(value: unknown): value is Snapshot {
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
    (snapshot.journalErased === undefined || snapshot.journalErased === true) &&
    (snapshot.timingErased === undefined || snapshot.timingErased === true) &&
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
  options?: IDBTransactionOptions,
): Promise<T> {
  const release = mode === "readwrite" ? await acquireSaveLock() : undefined;
  let close: (() => void) | undefined;
  try {
    await readyForSaves();
    const database = await openDatabase();
    close = () => database.close();
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction("guest", mode, options);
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
      if (player !== null) playOwner(decodePlayers(values[1]), player);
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
        next = {
          ...next,
          activity,
          journalErased: active.journalErased,
          timingErased: active.timingErased,
        };
      }
      if (next && recover && record?.previous?.id === next.id)
        next = {
          ...next,
          activity:
            (active?.id === next.id ? active.activity : undefined) ??
            record.previous.activity,
          journalErased: record.previous.journalErased,
          timingErased:
            (active?.id === next.id ? active.timingErased : undefined) ??
            record.previous.timingErased,
        };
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
  if (!next || (active?.id === next.id && completionFor(active, null)))
    return active ? journalCompletionFor(active, null) : undefined;
  return findGrid(next.grid) && journalCompletionFor(next, now);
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

function photoOwners(
  roster: Pick<Players, "profiles" | "backupPhotoOwners">,
  viewer: string | null,
) {
  return viewer === null
    ? [null]
    : [
        viewer,
        ...roster.profiles.map(({ id }) => id).filter((id) => id !== viewer),
        ...(roster.backupPhotoOwners ?? []),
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
  if (player === null) return [null];
  const players = decodePlayers(roster);
  playOwner(players, player);
  return photoOwners(players, player);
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
    [playersKey, pinKey, photoKey(owner), updateJournalKey],
    ([value, pin, stored, journal, ...saves], store) => {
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
        discardPhotoUndo(store, journal);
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
    const finish = journalCompletionFor(snapshot, null);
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
    if (achievements.excludedPhotos?.includes(photo))
      achievements.excludedPhotos = achievements.excludedPhotos.filter(
        (id) => id !== photo,
      );
    else achievements.removedPhotos = (achievements.removedPhotos ?? 0) + 1;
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
        backupPhotoOwners,
      } = decodePlayers(value);
      const player = profiles.find((profile) => profile.id === active) ?? null;
      return {
        profiles,
        player,
        backupPhotoOwners,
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
      const roster = decodePlayers(value);
      const playerExists =
        id === null || roster.profiles.some((row) => row.id === id);
      const photos = visiblePhotos(id, photoOwners(roster, id), records);
      return {
        playerExists,
        photos,
        state: playerTable(table, archive, history, photos),
      };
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

export function nameKey(name: string) {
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
    [playersKey, pinKey, photoKey(id), updateJournalKey],
    ([value, pin, photos, journal], store) => {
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
        discardPhotoUndo(store, journal);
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
  const photoOwnerIds = (roster: Players) => [
    ...ownerIds(roster),
    ...(roster.backupPhotoOwners ?? []),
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
      const owners = photoOwnerIds(roster);
      const players = ownerIds(roster).filter(selected);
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
            !photo.backupExcluded &&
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
          const excludedPhotos = evidence.excludedPhotos?.filter(usable);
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
              ...(excludedPhotos?.length && { excludedPhotos }),
            },
          });
        }
        for (const photo of photos.values())
          if (photo.owner === player) usable(photo.id);
      }
      if (scope.kind === "everything") {
        if (includePhotos)
          for (const photo of photos.values())
            if (
              photo.owner !== null &&
              roster.backupPhotoOwners?.includes(photo.owner) &&
              photo.visibility === "family" &&
              !photo.backupExcluded
            )
              usedPhotos.add(photo.id);
        items.push({
          kind: "device",
          owner: null,
          id: null,
          data: { active: roster.active },
        });
      }
      const source = {
        items,
        photoRevision,
        photos: [...usedPhotos].map((id) => {
          const { original, ...photo } = photos.get(id)!;
          return {
            ...photo,
            original:
              players.includes(photo.owner) &&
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
      const roster = decodePlayers(raw);
      return [
        ...photoOwnerIds(roster).map(photoKey),
        ...ownerIds(roster).filter(selected).flatMap(progressKeys),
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

export const journalChangeKey = "pieceglade:journal-change";

export function journalErasureKey(player: string | null) {
  return `journal-erasure:${tableKey(player)}`;
}

function eraseActivity<T extends { activity?: PlayActivity }>(value: T): T {
  const { activity: _, ...kept } = value;
  return kept as T;
}

function journalBoards(table: TableRecord | undefined, pairs: ArchivedPair[]) {
  return [table, ...pairs].flatMap((pair) =>
    [pair?.current, pair?.previous].filter(validSnapshot),
  );
}

export async function erasePlayerJournal(
  player: string | null,
  name: string,
  scope: "timing" | "journal",
  pinRevision: number,
) {
  const tableId = tableKey(player);
  const archiveId = archiveKey(player);
  const historyId = completionKey(player);
  const targets = [tableId, archiveId, historyId];
  const erased = newId();
  await readOrWrite(
    "readwrite",
    [
      playersKey,
      pinKey,
      ...targets,
      photoKey(player),
      updateJournalKey,
      mergeSafetyKey,
    ],
    (
      [players, pin, table, archive, history, photos, checkpoint, undo],
      store,
    ) => {
      checkPinRevision(pin, pinRevision);
      const roster = decodePlayers(players);
      const currentName =
        player === null
          ? "Guest"
          : roster.profiles.find(({ id }) => id === player)?.name;
      if (name !== currentName) throw new TableConflict();
      const record = decodeRecord(table);
      const pairs = decodeArchive(archive);
      const finishes = decodeCompletions(history);
      const boards = journalBoards(record, pairs);
      const ownedPhotos = readPhotoPuzzles(photos);
      const whole = scope === "journal";

      function scrubBoards(
        table: TableRecord | undefined,
        pairs: ArchivedPair[],
        removed: ReadonlyMap<string, Completion>,
      ) {
        const ids = new Set(removed.keys());
        const timed = new Set<string>();
        for (const board of [...boards, ...journalBoards(table, pairs)]) {
          if (whole && completionFor(board, null)) ids.add(board.id);
          if (board.activity || board.timingErased) timed.add(board.id);
        }
        function scrub(snapshot: Snapshot | null) {
          if (!snapshot || typeof snapshot !== "object") return snapshot;
          return {
            ...eraseActivity(snapshot),
            ...(timed.has(snapshot.id) && { timingErased: true as const }),
            ...(whole &&
              ids.has(snapshot.id) && { journalErased: true as const }),
          };
        }
        function scrubPair<T extends SnapshotPair>(pair: T): T {
          return {
            ...pair,
            current: scrub(pair.current),
            previous: scrub(pair.previous),
          };
        }
        return {
          table: table && scrubPair(table),
          pairs: pairs.map(scrubPair),
        };
      }

      function scrubHistory(
        source: unknown,
        finishes: Map<string, Completion>,
        boards: Snapshot[],
      ) {
        const achievements = whole
          ? {
              awards: [],
              collections: [],
              excludedPhotos: ownedPhotos.map(({ id }) => id),
            }
          : achievementProgress(
              completionHistory(finishes, boards),
              ownedPhotos,
              readAchievementEvidence(source),
              achievementCatalogue,
              playOwner(roster, player).preferences?.performanceAnalytics !==
                false,
            ).evidence;
        return {
          schema: schemaVersion,
          achievements,
          records: whole
            ? {}
            : Object.fromEntries(
                [...finishes].map(([id, finish]) => [
                  id,
                  eraseActivity(finish),
                ]),
              ),
        };
      }

      const cleaned = scrubBoards(record, pairs, finishes);
      // Even an empty table can have an outstanding clear-board undo or stale tab.
      const revision = (record?.revision ?? 0) + 1;
      store.put(
        cleaned.table ? { ...cleaned.table, revision } : emptyTable(revision),
        tableId,
      );
      if (archive !== undefined)
        store.put({ ...(archive as Archive), pairs: cleaned.pairs }, archiveId);
      store.put(scrubHistory(history, finishes, boards), historyId);
      store.put(erased, journalErasureKey(player));

      if (checkpoint !== undefined) {
        const copy = checkpoint as { snapshot: [IDBValidKey, unknown][] };
        const saved = new Map(copy.snapshot);
        const oldTable = decodeRecord(saved.get(tableId));
        const oldArchive = decodeArchive(saved.get(archiveId));
        const oldHistory = saved.get(historyId);
        const oldFinishes = decodeCompletions(oldHistory);
        const old = scrubBoards(
          oldTable,
          oldArchive,
          new Map([...finishes, ...oldFinishes]),
        );
        if (old.table) saved.set(tableId, { ...old.table, revision });
        if (saved.has(archiveId))
          saved.set(archiveId, {
            ...(saved.get(archiveId) as Archive),
            pairs: old.pairs,
          });
        if (saved.has(historyId) || whole)
          saved.set(
            historyId,
            scrubHistory(
              oldHistory,
              oldFinishes,
              journalBoards(oldTable, oldArchive),
            ),
          );
        saved.set(journalErasureKey(player), erased);
        store.put({ ...copy, snapshot: [...saved] }, updateJournalKey);
      }
      const safety = undo as MergeSafety | undefined;
      if (safety?.keys.some((key) => targets.includes(key))) {
        if (
          safety.before.some(([key]) => targets.includes(key)) ||
          (safety.addedPlayer && safety.scope?.player === player)
        ) {
          store.delete(mergeSafetyKey);
        } else {
          // The undo may record a device-wide comparison even when it only wrote another player's data.
          const baseline = JSON.parse(safety.after) as unknown[];
          const keep = (key: string) => !targets.includes(key);
          store.put(
            {
              ...safety,
              keys: safety.keys.filter(keep),
              after: JSON.stringify(
                baseline.filter((_, index) => keep(safety.keys[index])),
              ),
            },
            mergeSafetyKey,
          );
        }
      }
    },
    undefined,
    { durability: "strict" },
  );
  try {
    localStorage.setItem(journalChangeKey, JSON.stringify({ player, erased }));
  } catch {
    // IndexedDB still rejects any write using the earlier table revision.
  }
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
        ({ id, name, ...preferences }, index) => {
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
          const finishTiming = [...finishes.values()].reduce(
            (sum, row) =>
              sum + recordBytes(row) - recordBytes(eraseActivity(row)),
            0,
          );
          const boardTiming = journalBoards(record, rawPairs).reduce(
            (sum, row) =>
              sum + recordBytes(row) - recordBytes(eraseActivity(row)),
            0,
          );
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
            boardBytes: recordBytes(table) + recordBytes(archive) - boardTiming,
            journalBytes: recordBytes(history) - finishTiming,
            timingBytes: boardTiming + finishTiming,
            preferenceBytes:
              recordBytes(id === null ? guestSettings(roster) : preferences) +
              recordBytes(favourites),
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
                        (board?.current &&
                          journalCompletionFor(board.current, null)),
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
  const keys = [
    key,
    archive,
    finishKey,
    playersKey,
    pinKey,
    journalErasureKey(player),
  ];
  const change = <T>(
    apply: (
      record: TableRecord | undefined,
      pairs: ArchivedPair[],
      finishes: Map<string, Completion>,
      store: IDBObjectStore,
      history: unknown,
      analytics: boolean,
      erasure: unknown,
    ) => T,
    restoring?: SnapshotPair,
  ) =>
    readOrWrite(
      "readwrite",
      keys,
      (
        [table, savedArchive, history, players, pin, erasure, ...photos],
        store,
      ) => {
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
          erasure,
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
    (record, pairs, finishes, store, history, analytics, erasure) => {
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
        (board?.current && journalCompletionFor(board.current, null)) ??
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
      return {
        record,
        tableRevision,
        index,
        board,
        priorFinish,
        written,
        erasure,
      };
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
        (record, pairs, finishes, store, history, _analytics, erasure) => {
          if (
            erasure !== removed.erasure ||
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

const mergeSafetyDays = 7 * 24 * 60 * 60 * 1000;
type MergeSafety = {
  id?: string;
  expires: number;
  before: [string, unknown][];
  after: string;
  keys: string[];
  scope?: Exclude<BackupScope, { kind: "everything" }>;
  addedPlayer?: true;
  addedPhotos?: string[];
};
type MergeEntry = import("./backup-import").ImportEntry;

const mergeStamp = (value: unknown) =>
  JSON.stringify(value, (_, item) =>
    item instanceof ArrayBuffer
      ? { bytes: item.byteLength }
      : item instanceof Blob
        ? { bytes: item.size, type: item.type }
        : item,
  );
const sameSaved = (a: unknown, b: unknown) => mergeStamp(a) === mergeStamp(b);

function unionEvidence<T extends AchievementEvidence["awards"][number][1]>(
  local: [string, T][],
  incoming: [string, T][],
  original: (artwork: string) => string,
) {
  const union = new Map<string, T>(local);
  for (const item of incoming) {
    const [key, value] = item;
    const before = union.get(key);
    if (
      !before ||
      (value.date !== null &&
        (before.date === null || value.date < before.date))
    )
      union.set(...item);
  }
  return [...union].map(([key, value]): [string, T] => {
    const artwork = original(value.artwork);
    return artwork === value.artwork
      ? [key, value]
      : [
          key,
          {
            ...value,
            artwork,
            id: value.id === value.artwork ? artwork : value.id,
          },
        ];
  });
}

function mergeBytes(value: unknown) {
  let bytes = 0;
  const text = JSON.stringify(value, (_, item) => {
    if (item instanceof ArrayBuffer || item instanceof Blob) {
      bytes += item instanceof Blob ? item.size : item.byteLength;
      return null;
    }
    return item;
  });
  return bytes + new TextEncoder().encode(text ?? "").length;
}

type MergeCounts = {
  players: number;
  added: number;
  updated: number;
  finishes: number;
  photos: number;
  other: number;
  skipped: number;
};

const mergeKeys = (id: string | null) => [
  tableKey(id),
  archiveKey(id),
  completionKey(id),
  favouriteKey(id),
  photoKey(id),
];

export function profileDeletion(
  id: string,
  pinRevision: number,
  confirmation?: { name: string; stamp: string },
) {
  const keys = [...mergeKeys(id), journalErasureKey(id)];
  const withoutProfile = (value: unknown) => {
    const roster = decodePlayers(value);
    return {
      ...roster,
      schema: schemaVersion,
      profiles: roster.profiles.filter((profile) => profile.id !== id),
      active: roster.active === id ? null : roster.active,
      backupPhotoOwners: roster.backupPhotoOwners?.filter(
        (owner) => owner !== id,
      ),
    };
  };
  const scopedBackup = (value: unknown) => {
    const scope = (value as { scope?: BackupScope } | undefined)?.scope;
    return scope && scope.kind !== "everything" && scope.player === id;
  };
  return readOrWrite(
    confirmation ? "readwrite" : "readonly",
    [
      playersKey,
      pinKey,
      backupPhotoRevisionKey,
      updateJournalKey,
      lastBackupKey,
      ...keys,
    ],
    ([raw, pin, photoRevision, journal, lastBackup, ...data], store) => {
      checkPinRevision(pin, pinRevision);
      const profile = decodePlayers(raw).profiles.find((row) => row.id === id);
      if (!profile) throw new TableConflict();
      const [table, archive, history, favourites, stored] = data;
      const stamp = mergeStamp([
        profile,
        data,
        stored === undefined ? null : photoRevision,
      ]);
      const photos = photoRecords(stored);
      const shared = photos.filter((row) => row?.visibility === "family");
      const personal = readPhotoPuzzles(
        photos.filter((row) => row?.visibility !== "family"),
      );
      const state = playerTable(table, archive, history);
      const boards = readTable(table);
      const archived = readArchive(archive).archived;
      if (confirmation) {
        if (confirmation.stamp !== stamp) throw new TableConflict();
        if (nameKey(confirmation.name) !== nameKey(profile.name))
          throw new ProfileError("Type the player’s name to confirm.");
        const roster = withoutProfile(raw);
        if (shared.length)
          roster.backupPhotoOwners = [...(roster.backupPhotoOwners ?? []), id];
        discardPhotoUndo(store, journal, ([key, value]) => {
          if (
            keys.some((owned) => owned === key) ||
            (key === lastBackupKey && scopedBackup(value))
          )
            return;
          if (key === playersKey) return [key, withoutProfile(value)];
          return [key, value];
        });
        if (scopedBackup(lastBackup)) store.delete(lastBackupKey);
        for (const key of keys) store.delete(key);
        if (shared.length)
          store.put(
            shared.map(({ original: _, ...row }) => ({
              ...row,
              ...(profile.permissions?.photoBackups === "never" && {
                backupExcluded: true as const,
              }),
            })),
            photoKey(id),
          );
        store.put(roster, playersKey);
        store.put(newId(), backupPhotoRevisionKey);
        invalidatePhotoPermission();
      }
      return {
        stamp,
        name: profile.name,
        boards: new Set(
          [
            boards.attempt?.id,
            boards.earlier?.id,
            ...archived.map(({ attempt }) => attempt.id),
          ].filter(Boolean),
        ).size,
        finishes: state.completions.length,
        awards: state.achievements?.awards.length ?? 0,
        hasFavourites: Array.isArray(favourites) && favourites.length > 0,
        personal: personal.map(({ number }) =>
          number === 1 ? "Photo puzzle" : `Photo puzzle ${number}`,
        ),
        originals: shared.filter((row) => row.original).length,
        damaged:
          state.damaged ||
          state.archiveDamaged ||
          state.completionDamaged ||
          photos.length !== personal.length + readPhotoPuzzles(shared).length,
      };
    },
    undefined,
    confirmation ? { durability: "strict" } : undefined,
  ).then((result) => {
    if (confirmation) announcePhotoChange();
    return result;
  });
}

type Replacement = {
  scope: BackupScope;
  recovery?: MergeEntry[];
};

const guestSettings = (roster: Players) => ({
  guestLook: roster.guestLook,
  guestPlay: roster.guestPlay,
  guestRecentGrids: roster.guestRecentGrids,
  guestAccessibility: roster.guestAccessibility,
});

function undoValue(
  scope: MergeSafety["scope"],
  keys: string[],
  key: string,
  value: unknown,
  current?: { value: unknown },
) {
  if (!scope) return value;
  if (key === playersKey) {
    const roster = decodePlayers(value);
    const profile = roster.profiles.find(({ id }) => id === scope.player);
    const guest = scope.player === null ? guestSettings(roster) : undefined;
    const orphanOwners = (roster.backupPhotoOwners ?? []).filter((id) =>
      keys.includes(photoKey(id)),
    );
    if (!current) return { profile, guest, orphanOwners };
    const live = decodePlayers(current.value);
    const profiles = live.profiles.flatMap((row) =>
      row.id !== scope.player ? [row] : profile ? [profile] : [],
    );
    if (profile) {
      if (
        profiles.some(
          ({ id, name }) =>
            id !== profile.id && nameKey(name) === nameKey(profile.name),
        )
      )
        throw new TableConflict();
      if (!profiles.some(({ id }) => id === profile.id)) {
        if (profiles.length >= profileLimit) throw new TableConflict();
        profiles.push(profile);
      }
    }
    const backupPhotoOwners = [
      ...(live.backupPhotoOwners ?? []).filter(
        (id) => !keys.includes(photoKey(id)),
      ),
      ...orphanOwners,
    ];
    return {
      ...live,
      ...guest,
      schema: schemaVersion,
      profiles,
      backupPhotoOwners,
      active: profiles.some(({ id }) => id === live.active)
        ? live.active
        : null,
    };
  }
  if (scope.kind === "puzzle" && key === favouriteKey(scope.player)) {
    const included = readFavourites(value).has(scope.artwork);
    if (!current) return included;
    const live = readFavourites(current.value);
    if (included) live.add(scope.artwork);
    else live.delete(scope.artwork);
    return [...live];
  }
  return value;
}

function undoStamp(
  safety: Pick<MergeSafety, "scope" | "keys" | "addedPlayer">,
  values: unknown[],
) {
  return mergeStamp(
    values.map((value, index) => {
      const key = safety.keys[index];
      if (
        safety.addedPlayer &&
        safety.scope &&
        key === favouriteKey(safety.scope.player)
      )
        return value;
      return undoValue(safety.scope, safety.keys, key, value);
    }),
  );
}

const safetyId = (safety: MergeSafety) =>
  safety.id ?? `legacy:${safety.expires}:${safety.after}`;

function undoDependencyKeys(safety: MergeSafety, roster: unknown) {
  if (!safety.addedPhotos?.length) return [];
  const replaced = new Set(safety.before.map(([key]) => key));
  return [null, ...decodePlayers(roster).profiles.map(({ id }) => id)].flatMap(
    (id) =>
      [
        tableKey(id),
        archiveKey(id),
        completionKey(id),
        favouriteKey(id),
      ].filter((key) => !replaced.has(key)),
  );
}

function undoReadKeys(safety: MergeSafety | undefined, roster: unknown) {
  return safety ? [...safety.keys, ...undoDependencyKeys(safety, roster)] : [];
}

function undoStillSafe(
  safety: MergeSafety,
  roster: unknown,
  values: unknown[],
) {
  if (
    safety.expires <= Date.now() ||
    undoStamp(safety, values.slice(0, safety.keys.length)) !== safety.after
  )
    return false;
  const photos = new Set(safety.addedPhotos);
  return !undoDependencyKeys(safety, roster).some((key, index) => {
    const value = values[safety.keys.length + index];
    if (key === guestKey || key.startsWith("table:"))
      return storagePhotoIds(decodeRecord(value)).some((id) => photos.has(id));
    if (key.startsWith("attempts:"))
      return decodeArchive(value).some((pair) =>
        storagePhotoIds(pair).some((id) => photos.has(id)),
      );
    if (key.startsWith("completions:")) {
      const evidence = readAchievementEvidence(value);
      return (
        [...decodeCompletions(value).values()].some(({ artwork }) =>
          photos.has(artwork),
        ) ||
        [...(evidence?.awards ?? []), ...(evidence?.collections ?? [])].some(
          ([, { artwork }]) => photos.has(artwork),
        )
      );
    }
    return [...readFavourites(value)].some((id) => photos.has(id));
  });
}

function replacementBaseline(
  scope: BackupScope,
  ids: (string | null)[],
  before: Map<string, unknown>,
  entries: MergeEntry[],
  recovery?: MergeEntry[],
) {
  const baseline = new Map(before);
  const all = scope.kind === "everything";
  const art = scope.kind === "puzzle" ? scope.artwork : undefined;
  const inScope = (artwork: string) => art === undefined || artwork === art;
  const current = decodePlayers(before.get(playersKey));
  const selected = new Set(all ? ids : [scope.player]);
  const rows = all
    ? []
    : current.profiles.filter(
        ({ id }) => art !== undefined || !selected.has(id),
      );
  const guest = selected.has(null) && art === undefined;
  const device = entries.find((item) => item.kind === "device");
  const roster = {
    ...current,
    schema: schemaVersion,
    profiles: rows,
    active: all ? (device?.data.active ?? null) : current.active,
    ...(guest && {
      guestLook: undefined,
      guestPlay: undefined,
      guestRecentGrids: undefined,
      guestAccessibility: undefined,
    }),
  };
  baseline.set(playersKey, roster);
  const playerName = (id: string | null) =>
    id === null
      ? "Guest"
      : (current.profiles.find((profile) => profile.id === id)?.name ??
        entries
          .filter((entry) => entry.kind === "player")
          .find((entry) => entry.owner === id)?.data.profile?.name ??
        "Saved player");
  const localPhotos = new Map(
    ids.flatMap((id) =>
      photoRecords(before.get(photoKey(id))).map(
        (photo) => [photo.id, photo] as const,
      ),
    ),
  );
  const artworkName = (artwork: string) => {
    const photo = localPhotos.get(artwork);
    const number = photo?.number;
    return (
      findArtwork(artwork)?.title ??
      (number ? `Photo puzzle ${number}` : "Photo puzzle")
    );
  };
  const loss = {
    player: all ? undefined : playerName(scope.player),
    puzzle: art === undefined ? undefined : artworkName(art),
    settings:
      art === undefined &&
      (current.profiles.some(({ id }) => selected.has(id)) ||
        (guest &&
          Object.values(guestSettings(current)).some(
            (value) => value !== undefined,
          ))),
    boardsShown: [] as string[],
    photosShown: [] as string[],
    profiles: current.profiles.filter(
      ({ id }) => selected.has(id) && art === undefined,
    ).length,
    boards: 0,
    finishes: 0,
    photos: 0,
    originals: 0,
    awards: 0,
    favourites: 0,
  };
  let covered = true;
  const has = (
    owner: string | null,
    kind: MergeEntry["kind"],
    id: string | null,
    matches: (entry: MergeEntry) => boolean = () => true,
  ) => {
    if (
      recovery &&
      !recovery.some(
        (entry) =>
          entry.owner === owner &&
          entry.kind === kind &&
          entry.id === id &&
          matches(entry),
      )
    )
      covered = false;
  };
  for (const id of selected) {
    const [tableKey_, archiveKey_, historyKey, favKey, photoKey_] =
      mergeKeys(id);
    const table = decodeRecord(before.get(tableKey_));
    const archive = decodeArchive(before.get(archiveKey_));
    const history = before.get(historyKey);
    const completions = decodeCompletions(history);
    const evidence = readAchievementEvidence(history);
    const favourites = [...readFavourites(before.get(favKey))];
    const photos = photoRecords(before.get(photoKey_));
    const pairs: ArchivedPair[] = [];
    archiveTable(pairs, table);
    const removed = [...archive, ...pairs].filter(({ current }) =>
      inScope(current.artwork),
    );
    loss.boards += new Set(removed.map(({ current }) => current.id)).size;
    for (const pair of removed) {
      if (loss.boardsShown.length < 2)
        loss.boardsShown.push(
          `${playerName(id)} · ${artworkName(pair.current.artwork)} · ${pair.current.grid} board`,
        );
      has(
        id,
        "attempt",
        pair.current.id,
        (entry) =>
          entry.kind === "attempt" &&
          sameSaved(entry.data.current, pair.current) &&
          sameSaved(entry.data.previous, pair.previous),
      );
    }
    if (
      table &&
      [table.current, table.previous].some((row) => row && inScope(row.artwork))
    ) {
      if (recovery && !latestValid(table)) covered = false;
      const keep = pairs.filter(({ current }) => !inScope(current.artwork));
      baseline.set(
        tableKey_,
        keep.length
          ? {
              ...emptyTable(table.revision + 1),
              ...keep.pop(),
            }
          : emptyTable(table.revision + 1),
      );
      baseline.set(archiveKey_, {
        schema: schemaVersion,
        pairs: [
          ...archive.filter(({ current }) => !inScope(current.artwork)),
          ...keep,
        ],
      });
    } else if (removed.length) {
      baseline.set(archiveKey_, {
        schema: schemaVersion,
        pairs: archive.filter(({ current }) => !inScope(current.artwork)),
      });
    }

    for (const [key, finish] of completions) {
      if (!inScope(finish.artwork)) continue;
      loss.finishes += Number(!finish.awardOnly);
      has(
        id,
        "completion",
        key,
        (entry) => entry.kind === "completion" && sameSaved(entry.data, finish),
      );
      completions.delete(key);
    }
    const nextEvidence = evidence && {
      awards: evidence.awards.filter(([, item]) => !inScope(item.artwork)),
      collections: evidence.collections.filter(
        ([, item]) => !inScope(item.artwork),
      ),
      removedPhotos: art === undefined ? undefined : evidence.removedPhotos,
      excludedPhotos: evidence.excludedPhotos?.filter((id) => !inScope(id)),
    };
    if (evidence && nextEvidence) {
      loss.awards += evidence.awards.length - nextEvidence.awards.length;
      has(
        id,
        "achievements",
        null,
        (entry) =>
          entry.kind === "achievements" &&
          sameSaved(entry.data, {
            awards: evidence.awards.filter(([, item]) => inScope(item.artwork)),
            collections: evidence.collections.filter(([, item]) =>
              inScope(item.artwork),
            ),
            removedPhotos:
              art === undefined ? evidence.removedPhotos : undefined,
            excludedPhotos: evidence.excludedPhotos?.filter(inScope),
          }),
      );
    }
    if (history !== undefined)
      baseline.set(historyKey, {
        schema: schemaVersion,
        records: Object.fromEntries(completions),
        achievements: nextEvidence,
      });
    const discardedFavourites = favourites.filter(inScope);
    loss.favourites += discardedFavourites.length;
    if (
      discardedFavourites.length ||
      (art === undefined &&
        (id === null || current.profiles.some((row) => row.id === id)))
    )
      has(
        id,
        "player",
        null,
        (entry) =>
          entry.kind === "player" &&
          discardedFavourites.every((key) =>
            entry.data.favourites.includes(key),
          ),
      );
    if (discardedFavourites.length)
      baseline.set(
        favKey,
        favourites.filter((key) => !inScope(key)),
      );

    // A scoped restore must keep photo definitions used by other players.
    const retained = photos.filter(
      (photo) =>
        art !== undefined ||
        (!all && photo.visibility === "family") ||
        entries.some(
          (entry) =>
            entry.kind === "photo" &&
            entry.owner === id &&
            entry.id === photo.id,
        ),
    );
    const retainsOwner =
      !all ||
      entries.some((entry) => entry.kind === "player" && entry.owner === id);
    for (const photo of photos) {
      const removed = !retained.includes(photo);
      const originalRemoved = !retainsOwner && Boolean(photo.original);
      if (!removed && !originalRemoved) continue;
      if (removed) loss.photos++;
      else loss.originals++;
      if (loss.photosShown.length < 2)
        loss.photosShown.push(
          `${playerName(id)} · ${artworkName(photo.id)}${removed ? "" : " uncropped original"}`,
        );
      has(
        id,
        "photo",
        photo.id,
        (entry) =>
          entry.kind === "photo" &&
          (!photo.original || Boolean(entry.data.original)),
      );
    }
    const kept = retainsOwner
      ? retained
      : retained.map((photo) =>
          photo.original ? { ...photo, original: undefined } : photo,
        );
    if (!sameSaved(photos, kept)) baseline.set(photoKey_, kept);
  }
  return { baseline, loss, covered };
}

export function planBackupMerge(
  entries: MergeEntry[],
  pinRevision: number,
  sourceScope: BackupScope["kind"],
  expected?: string,
  safetyCopy = true,
  replace?: Replacement,
) {
  if (replace) {
    const scope = replace.scope;
    const owner = scope.kind === "everything" ? null : scope.player;
    if (
      !entries.some(
        (entry) => entry.kind === "player" && entry.owner === owner,
      ) ||
      (scope.kind === "everything" &&
        !entries.some((entry) => entry.kind === "device"))
    )
      throw new Error(
        "This backup is missing the records needed for replacement.",
      );
  }
  const incomingOwners = entries.map(({ owner }) => owner);
  const owners = (raw: unknown) => {
    const roster = decodePlayers(raw);
    return [
      ...new Set([
        null,
        ...roster.profiles.map(({ id }) => id),
        ...(roster.backupPhotoOwners ?? []),
        ...incomingOwners,
      ]),
    ];
  };
  return readOrWrite(
    expected === undefined ? "readonly" : "readwrite",
    [playersKey, pinKey, backupPhotoRevisionKey, mergeSafetyKey],
    ([raw, pin, photoRevision, , ...saves], store) => {
      checkPinRevision(pin, pinRevision);
      const ids = owners(raw);
      const actual = new Map<string, unknown>([
        [playersKey, raw],
        [backupPhotoRevisionKey, photoRevision],
        ...ids
          .flatMap(mergeKeys)
          .map((key, index): [string, unknown] => [key, saves[index]]),
      ]);
      const stamp = mergeStamp([...actual]);
      if (expected !== undefined && expected !== stamp)
        throw new TableConflict();
      const replacement =
        replace &&
        replacementBaseline(
          replace.scope,
          ids,
          actual,
          entries,
          replace.recovery,
        );
      if (
        replace &&
        !safetyCopy &&
        (!replace.recovery || !replacement?.covered)
      )
        throw new Error(
          "The export does not cover all data that would be replaced.",
        );
      const before = replacement?.baseline ?? actual;
      const current = decodePlayers(before.get(playersKey));
      const roster = { ...current, profiles: [...current.profiles] };
      const counts: MergeCounts = {
        players: 0,
        added: 0,
        updated: 0,
        finishes: 0,
        photos: 0,
        other: 0,
        skipped: 0,
      };
      const writes = new Map<string, unknown>();
      const put = (key: string, value: unknown) => {
        if (!sameSaved(before.get(key), value)) writes.set(key, value);
      };
      const byOwner = new Map<string | null, MergeEntry[]>();
      for (const item of entries) {
        const list = byOwner.get(item.owner) ?? [];
        list.push(item);
        byOwner.set(item.owner, list);
      }
      for (const item of entries) {
        if (item.kind !== "player") continue;
        const { profile, look, play, recentGrids, accessibility } = item.data;
        const previousProfile =
          replace && profile
            ? decodePlayers(raw).profiles.find(({ id }) => id === profile.id)
            : undefined;
        if (!profile) {
          if (replace?.scope.kind === "puzzle") continue;
          roster.guestLook ??= look;
          roster.guestPlay ??= play;
          roster.guestRecentGrids ??= recentGrids;
          roster.guestAccessibility ??= accessibility;
          continue;
        }
        if (roster.profiles.some(({ id }) => id === profile.id)) continue;
        if (roster.profiles.length >= profileLimit) continue;
        let name = profile.name;
        for (
          let suffix = 2;
          roster.profiles.some((row) => nameKey(row.name) === nameKey(name));
          suffix++
        )
          name = `${profile.name.slice(0, 35).trimEnd()} (${suffix})`;
        roster.profiles.push({
          ...profile,
          name,
          ...(previousProfile && {
            permissions: previousProfile.permissions,
            trackTime: previousProfile.trackTime,
            performanceAnalytics: previousProfile.performanceAnalytics,
          }),
        });
        counts.players++;
      }
      const players = new Map(
        roster.profiles.map((profile) => [profile.id, profile]),
      );
      const hasPlayer = (player: string | null) =>
        player === null || players.has(player);
      const device = entries.find((item) => item.kind === "device");
      // Keep this device's player selection unless it has never had a roster.
      if (!raw && device && hasPlayer(device.data.active))
        roster.active = device.data.active;

      const records = new Map(
        ids.map((id) => [id, [...photoRecords(before.get(photoKey(id)))]]),
      );
      const photos = new Map<
        string,
        { owner: string | null; photo: StoredPhoto }
      >();
      for (const [owner, rows] of records)
        for (const photo of rows) photos.set(photo.id, { owner, photo });
      const originalPhotoOwners = new Map(
        ids.flatMap((id) =>
          photoRecords(actual.get(photoKey(id))).map(
            ({ id: photo }) => [photo, id] as const,
          ),
        ),
      );
      const changedPhotos = new Set<string | null>(
        replacement
          ? ids.filter(
              (id) => actual.get(photoKey(id)) !== before.get(photoKey(id)),
            )
          : [],
      );
      for (const item of entries) {
        if (item.kind !== "photo") continue;
        const local = photos.get(item.id);
        const dependants = entries.some(
          (row) =>
            row.kind !== "photo" &&
            row.kind !== "device" &&
            hasPlayer(row.owner) &&
            row.owner !== item.owner &&
            mergeArtwork(row).includes(item.id),
        );
        const profile =
          item.owner === null ? undefined : players.get(item.owner);
        if (
          (local && local.owner !== item.owner) ||
          (replace &&
            originalPhotoOwners.has(item.id) &&
            originalPhotoOwners.get(item.id) !== item.owner) ||
          (!hasPlayer(item.owner) &&
            (item.data.visibility !== "family" ||
              (!dependants && sourceScope !== "everything"))) ||
          profile?.permissions?.photoBackups === "never"
        ) {
          counts.skipped++;
          continue;
        }
        const original =
          !hasPlayer(item.owner) ||
          profile?.permissions?.keepPhotoOriginals === false
            ? undefined
            : item.data.original;
        if (
          local &&
          (local.photo.original ||
            !original ||
            (replace &&
              replace.scope.kind !== "everything" &&
              replace.scope.player !== item.owner))
        )
          continue;
        if (replace && local) {
          const source = new Uint8Array(item.data.master.bytes);
          const retained = new Uint8Array(local.photo.master.bytes);
          if (
            source.length !== retained.length ||
            !source.every((byte, index) => byte === retained[index]) ||
            !sameSaved(
              [item.data.crop, item.data.source, item.data.turns],
              [local.photo.crop, local.photo.source, local.photo.turns],
            )
          )
            throw new Error(
              "A recovery photo differs from the saved crop. Review the backup file.",
            );
        }
        const photo = local
          ? { ...local.photo, original }
          : { ...item.data, original };
        const rows = records.get(item.owner)!;
        if (local) rows[rows.indexOf(local.photo)] = photo;
        else rows.push(photo);
        photos.set(item.id, { owner: item.owner, photo });
        changedPhotos.add(item.owner);
        counts.photos++;
      }
      for (const owner of changedPhotos)
        writes.set(photoKey(owner), records.get(owner));
      if (changedPhotos.size)
        writes.set(
          backupPhotoRevisionKey,
          expected === undefined ? "preview" : newId(),
        );
      const orphanOwners = ids.filter(
        (id): id is string =>
          id !== null && !players.has(id) && Boolean(records.get(id)?.length),
      );
      if (orphanOwners.length || current.backupPhotoOwners)
        roster.backupPhotoOwners = orphanOwners;
      if (!sameSaved(current, roster))
        put(playersKey, { ...roster, schema: schemaVersion });

      const stored = new Map(
        ids.filter(hasPlayer).map((player) => {
          const [table, archive, history, favourites] = mergeKeys(player).map(
            (key) => before.get(key),
          );
          return [
            player,
            {
              table: decodeRecord(table),
              archive: decodeArchive(archive),
              history,
              completions: decodeCompletions(history),
              favourites,
            },
          ] as const;
        }),
      );
      const permanentOwners = new Map<string, string | null>();
      for (const [player, { table, archive, completions }] of stored)
        for (const id of [
          ...archive.map(({ current }) => current.id),
          ...[table?.current, table?.previous]
            .filter(validSnapshot)
            .map(({ id }) => id),
          ...completions.keys(),
        ])
          permanentOwners.set(id, player);

      for (const [player, items] of byOwner) {
        if (
          replace &&
          replace.scope.kind !== "everything" &&
          player !== replace.scope.player
        )
          continue;
        const local = stored.get(player);
        if (!local) {
          counts.skipped += items.filter(({ kind }) => kind !== "photo").length;
          continue;
        }
        const { table, archive, history, completions, favourites } = local;
        const usable = (artwork: string) => {
          if (!isPhotoId(artwork)) return true;
          if (
            replace &&
            players.get(player ?? "")?.permissions?.photoBackups === "never"
          )
            return false;
          const source = photos.get(artwork);
          return Boolean(
            source &&
            (source.owner === player ||
              (player !== null &&
                source.owner !== null &&
                source.photo.visibility === "family")),
          );
        };
        const variants = new Map<string, string>();
        for (const photo of photos.keys())
          if (usable(photo)) variants.set(omittedPhotoArtwork(photo), photo);
        if (replace && items.some((item) => !mergeArtwork(item).every(usable)))
          throw new Error(
            "This backup conflicts with the photo permissions on this device.",
          );
        const original = (artwork: string) =>
          replace?.scope.kind === "puzzle"
            ? artwork
            : (variants.get(artwork) ?? artwork);
        const active = latestValid(table);
        const pairs = new Map(archive.map((pair) => [pair.current.id, pair]));
        const tablePairs: ArchivedPair[] = [];
        archiveTable(tablePairs, table);
        for (const pair of tablePairs) pairs.set(pair.current.id, pair);
        let activeId = active?.id;
        let attemptsChanged = false;
        let finishesChanged = false;
        let evidence = readAchievementEvidence(history);
        const evidenceBefore = evidence;
        for (const item of items) {
          if (item.kind !== "attempt" && item.kind !== "completion") continue;
          if (
            (permanentOwners.has(item.id) &&
              permanentOwners.get(item.id) !== player) ||
            !mergeArtwork(item).every(usable)
          ) {
            counts.skipped++;
            continue;
          }
          if (item.kind === "attempt") {
            const { onTable, ...pair } = item.data;
            const old = pairs.get(item.id);
            const finish = completions.get(item.id);
            const cut = finish && {
              ...finish,
              artwork: original(finish.artwork),
              artworkVersion: original(finish.artwork),
            };
            if (
              (old &&
                (!sameAttemptRules(old.current, pair.current) ||
                  (completionFor(old.current, null) &&
                    !completionFor(pair.current, null)))) ||
              (cut &&
                (!matchesCompletion(cut, pair.current) ||
                  !completionFor(pair.current, null)))
            ) {
              counts.skipped++;
              continue;
            }
            if (
              old &&
              (pair.touched ?? pair.created ?? -1) <=
                (old.touched ?? old.created ?? -1)
            )
              continue;
            pairs.set(item.id, pair);
            if (!activeId && onTable) activeId = item.id;
            attemptsChanged = true;
            counts[old ? "updated" : "added"]++;
          } else {
            const incoming = item.data;
            const old = completions.get(item.id);
            const finishedBoard = pairs.get(item.id)?.current;
            const normal = (finish: Completion) => {
              const other = finish === incoming ? old : incoming;
              const art =
                other &&
                isPhotoId(other.artwork) &&
                finish.artwork === omittedPhotoArtwork(other.artwork)
                  ? other.artwork
                  : original(finish.artwork);
              return art === finish.artwork
                ? finish
                : {
                    ...finish,
                    artwork: art,
                    ...(finish.engineVersion === seededEngineVersion && {
                      artworkVersion: art,
                    }),
                  };
            };
            if (
              (old && !samePuzzle(normal(old), normal(incoming))) ||
              (finishedBoard &&
                !matchesCompletion(normal(incoming), finishedBoard))
            ) {
              counts.skipped++;
              continue;
            }
            if (finishedBoard && !completionFor(finishedBoard, null)) {
              if (incoming.awardOnly) {
                counts.skipped++;
                continue;
              }
              pairs.delete(item.id);
              if (activeId === item.id) activeId = undefined;
              attemptsChanged = true;
            }
            const definition =
              !old ||
              (isOmittedPhotoId(old.artwork) &&
                !isOmittedPhotoId(incoming.artwork))
                ? incoming
                : old;
            const dated = old?.finishedAt != null ? old : incoming;
            const next = old
              ? {
                  ...definition,
                  finishedAt: dated.finishedAt,
                  activity:
                    definition.activity ??
                    (definition === old ? incoming.activity : old.activity),
                  awardOnly: old.awardOnly,
                }
              : normal(incoming);
            if (!sameSaved(old, next)) {
              completions.set(item.id, next);
              finishesChanged = true;
              counts.finishes++;
            }
          }
          permanentOwners.set(item.id, player);
        }
        if (attemptsChanged) {
          const onTable = activeId ? pairs.get(activeId) : undefined;
          const oldTable = tablePairs.find(
            ({ current }) => current.id === activeId,
          );
          if (!onTable && active) {
            writes.set(tableKey(player), emptyTable(table!.revision + 1));
          } else if (onTable && !sameSaved(onTable, oldTable)) {
            if (table && !active && (table.current || table.previous))
              throw new ArchiveError();
            writes.set(tableKey(player), {
              schema: schemaVersion,
              revision: (table?.revision ?? 0) + 1,
              ...onTable,
            });
          }
          const remaining = [...pairs.values()].filter(
            ({ current }) => current.id !== activeId,
          );
          if (!sameSaved(archive, remaining))
            writes.set(archiveKey(player), {
              schema: schemaVersion,
              pairs: remaining,
            });
        }
        for (const [id, finish] of completions) {
          const artwork = original(finish.artwork);
          if (artwork === finish.artwork) continue;
          completions.set(id, {
            ...finish,
            artwork,
            ...(finish.engineVersion === seededEngineVersion && {
              artworkVersion: artwork,
            }),
          });
          finishesChanged = true;
          counts.finishes++;
        }
        const awards = items.find((item) => item.kind === "achievements");
        if (awards) {
          const filtered = <T extends AchievementEvidence["awards"][number]>(
            rows: T[],
          ) => rows.filter(([, item]) => usable(item.artwork));
          const removedPhotos = Math.max(
            evidence?.removedPhotos ?? 0,
            awards.data.removedPhotos ?? 0,
          );
          const excludedPhotos = [
            ...new Set([
              ...(evidence?.excludedPhotos ?? []),
              ...(awards.data.excludedPhotos ?? []).filter(usable),
            ]),
          ];
          evidence = {
            awards: unionEvidence(
              evidence?.awards ?? [],
              filtered(awards.data.awards),
              original,
            ),
            collections: unionEvidence(
              evidence?.collections ?? [],
              filtered(awards.data.collections),
              original,
            ),
            ...(removedPhotos > 0 && { removedPhotos }),
            ...(excludedPhotos.length && { excludedPhotos }),
          };
        }
        if (finishesChanged || !sameSaved(evidence, evidenceBefore)) {
          if (!finishesChanged) counts.other++;
          put(completionKey(player), {
            schema: schemaVersion,
            records: Object.fromEntries(completions),
            achievements: evidence,
          });
        }
        const incomingPlayer = items.find((item) => item.kind === "player");
        if (incomingPlayer) {
          const set = readFavourites(favourites);
          const size = set.size;
          for (const id of incomingPlayer.data.favourites)
            if (usable(id)) set.add(id);
          if (set.size !== size) {
            counts.other++;
            put(favouriteKey(player), [...set]);
          }
        }
      }
      if (replacement) {
        for (const [key, value] of before)
          if (!writes.has(key) && !sameSaved(actual.get(key), value))
            writes.set(key, value);
        // Refuse replacement if any incoming item conflicts with retained data or permissions.
        if (
          counts.skipped ||
          roster.profiles.length > profileLimit ||
          entries.some(
            (entry) => entry.kind === "player" && !hasPlayer(entry.owner),
          )
        )
          throw new Error(
            "This backup conflicts with retained saves or photo permissions. Try merging it.",
          );
      }
      if (writes.has(playersKey) && !counts.players) counts.other++;
      const changed = writes.size > 0;
      const scope =
        replace?.scope.kind === "everything" ? undefined : replace?.scope;
      const addedPlayer =
        scope?.player != null &&
        players.has(scope.player) &&
        !decodePlayers(raw).profiles.some(({ id }) => id === scope.player);
      const addedPhotos = scope
        ? [...changedPhotos].flatMap((owner) =>
            (records.get(owner) ?? [])
              .filter(({ id }) => !originalPhotoOwners.has(id))
              .map(({ id }) => id),
          )
        : [];
      const keys = scope
        ? [
            ...new Set([
              playersKey,
              ...writes.keys(),
              ...(addedPlayer ? mergeKeys(scope.player) : []),
            ]),
          ].filter((key) => key !== backupPhotoRevisionKey)
        : [...actual.keys()];
      const record: MergeSafety = {
        id:
          expected !== undefined && changed && safetyCopy ? newId() : undefined,
        expires: Date.now() + mergeSafetyDays,
        before: [...writes.keys()].map((key) => [key, actual.get(key)]),
        keys,
        scope,
        ...(addedPlayer && { addedPlayer: true }),
        ...(addedPhotos.length > 0 && { addedPhotos }),
        after: undoStamp(
          { scope, keys, ...(addedPlayer && { addedPlayer: true }) },
          keys.map((key) => writes.get(key) ?? actual.get(key)),
        ),
      };
      const writeBytes = [...writes].reduce(
        (sum, [, value]) => sum + mergeBytes(value),
        0,
      );
      const copyBytes = changed ? mergeBytes(record) : 0;
      const bytes = writeBytes + copyBytes;
      if (expected !== undefined && changed) {
        for (const [key, value] of writes) store.put(value, key);
        if (safetyCopy) store.put(record, mergeSafetyKey);
        else store.delete(mergeSafetyKey);
      }
      return {
        stamp,
        counts,
        changed,
        bytes,
        writeBytes,
        copyBytes,
        loss: replacement?.loss,
        covered: replacement?.covered,
        restoreId: record.id,
      };
    },
    ([raw]) => owners(raw).flatMap(mergeKeys),
    replace && expected !== undefined ? { durability: "strict" } : undefined,
  ).then((result) => {
    if (expected !== undefined && result.changed) announcePhotoChange();
    return result;
  });
}

export function mergeArtwork(item: MergeEntry) {
  switch (item.kind) {
    case "attempt":
      return [item.data.current.artwork];
    case "completion":
      return [item.data.artwork];
    case "achievements":
      return [
        ...[...item.data.awards, ...item.data.collections].map(
          ([, { artwork }]) => artwork,
        ),
        ...(item.data.excludedPhotos ?? []),
      ];
    case "player":
      return item.data.favourites;
    default:
      return [];
  }
}

export function backupUndoAvailable() {
  return readOrWrite(
    "readwrite",
    [mergeSafetyKey, playersKey],
    ([value, roster, ...current], store) => {
      const safety = value as MergeSafety | undefined;
      if (!safety) return;
      if (undoStillSafe(safety, roster, current)) return safetyId(safety);
      store.delete(mergeSafetyKey);
    },
    ([value, roster]) => undoReadKeys(value as MergeSafety | undefined, roster),
  );
}

export function undoBackupMerge(pinRevision: number, restoreId: string) {
  return readOrWrite(
    "readwrite",
    [pinKey, mergeSafetyKey, playersKey],
    ([pin, value, roster, ...current], store) => {
      checkPinRevision(pin, pinRevision);
      const safety = value as MergeSafety | undefined;
      if (
        !safety ||
        safetyId(safety) !== restoreId ||
        !undoStillSafe(safety, roster, current)
      )
        throw new TableConflict();
      for (const [key, saved] of safety.before) {
        const live = current[safety.keys.indexOf(key)];
        const previous = undoValue(safety.scope, safety.keys, key, saved, {
          value: live,
        });
        if (key === guestKey || key.startsWith("table:")) {
          const revision =
            decodeRecord(current[safety.keys.indexOf(key)])!.revision + 1;
          const table = decodeRecord(previous);
          store.put(table ? { ...table, revision } : emptyTable(revision), key);
        } else if (key === backupPhotoRevisionKey) store.put(newId(), key);
        else if (previous === undefined) store.delete(key);
        else store.put(previous, key);
      }
      store.delete(mergeSafetyKey);
    },
    ([, value, roster]) =>
      undoReadKeys(value as MergeSafety | undefined, roster),
  ).then(announcePhotoChange);
}
