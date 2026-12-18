import { defaultLook, type Look } from "./appearance";
import { findArtwork } from "./catalogue";
import { checkPinRevision, pinKey } from "./household-pin";
import { engineVersion } from "./puzzle";
import { findGrid } from "./puzzle-grids";
import {
  hashText,
  seededEngineVersion,
  type SeededCutInputs,
} from "./seeded-cut";

const schemaVersion = 1;
const guestKey = "table";
const playersKey = "players";

export type TableCut =
  { engineVersion: typeof engineVersion; grid: "2x2" } | SeededCutInputs;

export type TableAttempt = TableCut & {
  id: string;
  artwork: string;
  placed: number[];
  order: number[];
};

type Snapshot = TableAttempt & { checksum: string };

export function pieceCount(attempt: TableAttempt) {
  return findGrid(attempt.grid)!.count;
}

type TableRecord = {
  schema: number;
  revision: number;
  current: Snapshot | null;
  previous: Snapshot | null;
};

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
};

export type Profile = {
  id: string;
  name: string;
  avatar: (typeof avatars)[number];
  age?: (typeof ageBands)[number];
  look?: Look;
  help?: HelpDefaults;
};

type Players = {
  profiles: Profile[];
  active: string | null;
  guestLook?: Look;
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
  const payload: (string | number | number[])[] = [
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
    snapshot.checksum === checksum(snapshot)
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

function latestValid(record: TableRecord | undefined) {
  if (!record) return null;
  if (validSnapshot(record.current)) return record.current;
  if (validSnapshot(record.previous)) return record.previous;
  return null;
}

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("pieceglade", schemaVersion);
    request.onupgradeneeded = () => request.result.createObjectStore("guest");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readOrWrite<T>(
  mode: IDBTransactionMode,
  keys: string[],
  apply: (values: unknown[], store: IDBObjectStore) => T,
  relatedKey?: (values: unknown[]) => string,
): Promise<T> {
  const database = await openDatabase();
  try {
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
        if (!relatedKey) {
          finish(values);
          return;
        }
        try {
          const related = store.get(relatedKey(values));
          related.onsuccess = () => finish([...values, related.result]);
        } catch (cause) {
          error = cause;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () => reject(error ?? transaction.error);
    });
  } finally {
    database.close();
  }
}

function tableState(value: unknown) {
  const record = decodeRecord(value);
  const attempt = latestValid(record);
  return {
    revision: record?.revision ?? 0,
    attempt,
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
    return { revision: undefined, attempt: null, earlier: null, damaged: true };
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
  const key = tableKey(player);
  const keys = pinRevision === undefined ? [key] : [key, pinKey];
  return readOrWrite("readwrite", keys, ([value, pin], store) => {
    if (pinRevision !== undefined) checkPinRevision(pin, pinRevision);
    const record = decodeRecord(value);
    checkRevision(record, expectedRevision);
    const revision = expectedRevision + 1;
    const earlier = next ? latestValid(record) : null;
    store.put(
      {
        ...emptyTable(revision),
        current: next && { ...next, checksum: checksum(next) },
        previous: earlier,
      },
      key,
    );
    return { revision, earlier };
  });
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
      const { profiles, active, guestLook } = decodePlayers(value);
      const player = profiles.find((profile) => profile.id === active) ?? null;
      return { profiles, player, guestLook };
    } catch {
      return { profiles: [], player: null, guestLook: undefined };
    }
  }
  return readOrWrite(
    "readonly",
    [playersKey],
    ([value, table]) => ({ ...roster(value), state: readTable(table) }),
    ([value]) => tableKey(roster(value).player?.id ?? null),
  );
}

export function selectPlayer(id: string | null) {
  return readOrWrite(
    "readwrite",
    [playersKey, tableKey(id)],
    ([value, table], store) => {
      const roster = decodePlayers(value);
      const { profiles } = roster;
      if (id !== null && !profiles.some((profile) => profile.id === id)) {
        throw new ProfileError("This player is unavailable.");
      }
      const state = readTable(table);
      store.put({ ...roster, schema: schemaVersion, active: id }, playersKey);
      return { profiles, state, guestLook: roster.guestLook };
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
      : [playersKey, pinKey, guestKey];
  return readOrWrite("readwrite", keys, ([value, pin, guestTable], store) => {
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

    let state = tableState(undefined);
    if (guestRevision !== undefined) {
      const record = decodeRecord(guestTable);
      checkRevision(record, guestRevision);
      state = tableState(record);
      if (!record || !state.attempt) {
        throw new ProfileError("There is no saved Guest table to keep.");
      }
      store.put(record, tableKey(profile.id));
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
    const help =
      profile?.help && initial.help && preferences.help
        ? mergePreferenceEdits(profile.help, initial.help, preferences.help)
        : initial.help === preferences.help
          ? profile?.help
          : preferences.help;
    const age =
      initial.age === preferences.age ? profile?.age : preferences.age;
    const player = profile ? { ...profile, age, look, help } : null;
    const profiles = player
      ? roster.profiles.map((entry) => (entry.id === id ? player : entry))
      : roster.profiles;
    const guestLook = player ? roster.guestLook : look;
    store.put(
      { ...roster, schema: schemaVersion, profiles, guestLook },
      playersKey,
    );
    return { player, profiles, guestLook };
  });
}
