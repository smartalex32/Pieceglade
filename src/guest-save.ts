import {
  readTableAccessibility,
  type TableAccessibility,
} from "./table-accessibility";
import {
  layoutPayload,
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
import { findArtwork } from "./catalogue";
import { checkPinRevision, pinKey } from "./household-pin";
import { engineVersion } from "./puzzle";
import { findGrid } from "./puzzle-grids";
import {
  hashText,
  seededEngineVersion,
  type SeededCutInputs,
} from "./seeded-cut";

const guestKey = "table";
const playersKey = "players";

export type TableCut =
  { engineVersion: typeof engineVersion; grid: "2x2" } | SeededCutInputs;

export type TableAttempt = TableCut & {
  id: string;
  artwork: string;
  placed: number[];
  order: number[];
  layout?: AttemptLayout;
  sound?: boolean;
};

type Snapshot = TableAttempt & { checksum: string };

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

export type HelpDefaults = {
  snap: "Gentle" | "Normal" | "Precise";
  ghost: "Off" | "Faint" | "Clear";
  turning: boolean;
  pieces: number;
};

export type PlayerPreferences = {
  age?: (typeof ageBands)[number];
  look: Look;
  help?: HelpDefaults;
  accessibility?: TableAccessibility;
};

export type Profile = {
  id: string;
  name: string;
  avatar: (typeof avatars)[number];
  age?: (typeof ageBands)[number];
  look?: Look;
  help?: HelpDefaults;
  accessibility?: TableAccessibility;
};

type Players = {
  profiles: Profile[];
  active: string | null;
  guestLook?: Look;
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
  if (snapshot.layout !== undefined)
    payload.push(layoutPayload(snapshot.layout));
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
    typeof snapshot.artwork === "string" && findArtwork(snapshot.artwork);
  const grid = typeof snapshot.grid === "string" && findGrid(snapshot.grid);
  if (!art || !grid || typeof snapshot.id !== "string" || !snapshot.id)
    return false;
  const validCut =
    snapshot.engineVersion === engineVersion
      ? snapshot.grid === "2x2"
      : snapshot.engineVersion === seededEngineVersion &&
        snapshot.artworkVersion === art.id &&
        Number.isInteger(snapshot.seed) &&
        snapshot.seed >= 0 &&
        snapshot.seed <= 0xffffffff;
  return (
    validCut &&
    validPieces(snapshot.placed, grid.count) &&
    validPieces(snapshot.order, grid.count) &&
    snapshot.order.length === grid.count &&
    validLayout(snapshot) &&
    snapshot.checksum === checksum(snapshot)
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
    attempt: current,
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
    pairs.push({ current: previous, previous: null });
  pairs.push({
    current,
    previous: previous?.id === current.id ? previous : null,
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

function tableState(value: unknown) {
  const record = decodeRecord(value);
  const attempt = latestValid(record);
  return {
    revision: record?.revision ?? 0,
    attempt,
    touched: epoch(record?.touched),
    created: epoch(record?.created),
    earlier:
      record?.current === attempt && validSnapshot(record?.previous)
        ? record.previous
        : null,
    damaged: Boolean(record && record.current !== attempt),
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
) {
  return updateTable(player, expectedRevision, next, undefined, pinRevision);
}

export function resumeTable(
  player: string | null,
  revision: number,
  id: string,
) {
  return updateTable(player, revision, null, id);
}

function updateTable(
  player: string | null,
  expectedRevision: number,
  next: TableAttempt | null,
  resumeId?: string,
  pinRevision?: number,
) {
  if (next && !validLayout(next)) throw new Error("Invalid puzzle layout.");
  const key = tableKey(player);
  const archive = archiveKey(player);
  const historyKey = completionKey(player);
  const keys = pinRevision === undefined ? [key] : [key, pinKey];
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
    (!resumeId && Boolean(legacyRecovery(record, active)));
  return readOrWrite(
    "readwrite",
    keys,
    (values, store) => {
      const record = decodeRecord(values[0]);
      checkRevision(record, expectedRevision);
      if (pinRevision !== undefined) checkPinRevision(values[1], pinRevision);
      const revision = expectedRevision + 1;
      const touched = Date.now();
      const active = latestValid(record);
      if (
        next &&
        active?.id === next.id &&
        (active.layout?.turning ?? false) !== (next.layout?.turning ?? false)
      )
        throw new Error("Turning is fixed for this attempt.");
      const candidate =
        next && !resumeId ? { ...next, checksum: checksum(next) } : null;
      if (candidate && !validSnapshot(candidate))
        throw new Error("Invalid puzzle snapshot.");
      const finish = completionToWrite(active, candidate, resumeId, touched);
      if (finish && candidate && active?.id === candidate.id) {
        if (!completionFor(candidate, null))
          throw new Error("This puzzle is already finished.");
        if (
          !matchesCompletion(finish, active) ||
          !matchesCompletion(finish, candidate)
        )
          throw new Error(
            "The finish does not match this puzzle’s fixed rules.",
          );
      }
      let completions: Map<string, Completion> | undefined;
      let newFinish: Completion | undefined;
      if (finish) {
        completions = decodeCompletions(
          values[keys.length + Number(readsArchive(record, active))],
        );
        const existing = completions.get(finish.attemptId);
        if (existing && !samePuzzle(existing, finish))
          throw new CompletionError();
        if (!existing) {
          completions.set(finish.attemptId, finish);
          if (finish.finishedAt !== null) newFinish = finish;
          store.put(
            { schema: schemaVersion, records: Object.fromEntries(completions) },
            historyKey,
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
        else if (legacy) pairs.push({ current: legacy, previous: null });
        const index = pairs.findIndex(
          ({ current }) => current.id === incomingId,
        );
        if (resumeId) {
          if (index < 0) throw new TableConflict();
          const [pair] = pairs.splice(index, 1);
          updated = { ...updated, ...pair, touched };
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
        updated = { ...record!, touched };
      } else if (next) {
        let previous = active;
        if (legacy) {
          try {
            const pairs = decodeArchive(values[keys.length]);
            if (pairs.some(({ current }) => current.id === active?.id))
              throw new ArchiveError();
            if (!pairs.some(({ current }) => current.id === legacy.id)) {
              pairs.push({ current: legacy, previous: null });
              store.put({ schema: schemaVersion, pairs }, archive);
            }
            archived = savedAttempts(pairs);
          } catch (error) {
            if (!(error instanceof ArchiveError)) throw error;
            // Keep the older board recoverable while the archive is unreadable.
            previous = legacy;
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
        ...tableState(updated),
        archived,
        completions,
        newFinish,
      };
    },
    ([value]) => {
      const record = decodeRecord(value);
      checkRevision(record, expectedRevision);
      const active = latestValid(record);
      const related = readsArchive(record, active) ? [archive] : [];
      if (completionToWrite(active, next, resumeId, null))
        related.push(historyKey);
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

function playerTable(table: unknown, archive: unknown, history: unknown) {
  const state = { ...readTable(table), ...readArchive(archive) };
  const attempts = state.archived.map(({ attempt }) => attempt);
  if (state.attempt) attempts.push(state.attempt);
  if (state.earlier) attempts.push(state.earlier);
  let records: Map<string, Completion>;
  try {
    records = decodeCompletions(history);
  } catch (error) {
    if (!(error instanceof CompletionError)) throw error;
    return {
      ...state,
      completions: completionHistory(new Map(), attempts),
      completionDamaged: true,
    };
  }
  return {
    ...state,
    completions: completionHistory(records, attempts),
    completionDamaged: false,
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

export function loadPlayers() {
  return readOrWrite("readonly", [playersKey], ([value]) =>
    decodePlayers(value),
  );
}

export function loadActiveTable() {
  function roster(value: unknown) {
    try {
      const { profiles, active, guestLook, guestAccessibility } =
        decodePlayers(value);
      const player = profiles.find((profile) => profile.id === active) ?? null;
      return { profiles, player, guestLook, guestAccessibility };
    } catch {
      return {
        profiles: [],
        player: null,
        guestLook: undefined,
        guestAccessibility: undefined,
      };
    }
  }
  return readOrWrite(
    "readonly",
    [playersKey],
    ([value, table, archive, history]) => ({
      ...roster(value),
      state: playerTable(table, archive, history),
    }),
    ([value]) => {
      const id = roster(value).player?.id ?? null;
      return [tableKey(id), archiveKey(id), completionKey(id)];
    },
  );
}

export function selectPlayer(id: string | null) {
  return readOrWrite(
    "readwrite",
    [playersKey, tableKey(id), archiveKey(id), completionKey(id)],
    ([value, table, archive, history], store) => {
      const roster = decodePlayers(value);
      const { profiles } = roster;
      if (id !== null && !profiles.some((profile) => profile.id === id)) {
        throw new ProfileError("This player is unavailable.");
      }
      const state = playerTable(table, archive, history);
      store.put({ ...roster, schema: schemaVersion, active: id }, playersKey);
      return {
        profiles,
        state,
        guestLook: roster.guestLook,
        guestAccessibility: roster.guestAccessibility,
      };
    },
  );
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
  const profile = { ...details, name: details.name.trim(), id: newId() };
  const keys =
    guestRevision === undefined
      ? [playersKey, pinKey]
      : [playersKey, pinKey, guestKey, archiveKey(null), completionKey(null)];
  return readOrWrite(
    "readwrite",
    keys,
    ([value, pin, guestTable, guestArchive, history], store) => {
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
        const record = decodeRecord(guestTable);
        checkRevision(record, guestRevision);
        state = playerTable(record, guestArchive, history);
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
        store.put(emptyTable(record.revision + 1), guestKey);
      }
      const updated = [...profiles, profile];
      store.put(
        {
          ...roster,
          schema: schemaVersion,
          profiles: updated,
          active: profile.id,
        },
        playersKey,
      );
      return { profile, profiles: updated, state };
    },
  );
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
    const help =
      profile?.help && initial.help && preferences.help
        ? mergePreferenceEdits(profile.help, initial.help, preferences.help)
        : initial.help === preferences.help
          ? profile?.help
          : preferences.help;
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
      ? { ...profile, age, look, help, accessibility }
      : null;
    const profiles = player
      ? roster.profiles.map((entry) => (entry.id === id ? player : entry))
      : roster.profiles;
    const guestLook = player ? roster.guestLook : look;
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
      },
      playersKey,
    );
    return { player, profiles, guestLook, guestAccessibility };
  });
}
