import { decodePlayers, type Players } from "./player-roster";
import { openDatabase, saveStoreName } from "./save-database";
import {
  archivePrefix,
  isTableKey,
  mergeSafetyKey,
  photoPrefix,
  playersKey,
  updateJournalKey,
} from "./save-keys";

// The journal lives beside the saves so the snapshot and its marker commit together.
const migrationVersion = 1;

type Entry = [IDBValidKey, unknown];
type Journal = {
  migration: number;
  snapshot: Entry[];
};

function journalTransaction(
  database: IDBDatabase,
  mode: "readonly" | "readwrite",
  apply: (store: IDBObjectStore, journal: Journal | undefined) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(
      saveStoreName,
      mode,
      mode === "readwrite" ? { durability: "strict" } : undefined,
    );
    const store = transaction.objectStore(saveStoreName);
    let failure: unknown;
    const read = store.get(updateJournalKey);
    read.onsuccess = () => {
      try {
        const journal = read.result as Journal | undefined;
        if (
          journal !== undefined &&
          (!Number.isInteger(journal?.migration) ||
            journal.migration < 0 ||
            journal.migration > migrationVersion ||
            !Array.isArray(journal.snapshot))
        )
          throw new Error("Unrecognized update journal");
        apply(store, journal);
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    };
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(failure ?? transaction.error);
  });
}

function checkpointEntry(key: IDBValidKey, value: unknown): Entry | undefined {
  if (typeof key !== "string") return [key, value];
  if (key === mergeSafetyKey || key.startsWith(photoPrefix)) return;
  const isPhoto = (attempt: unknown) =>
    typeof (attempt as { artwork?: unknown } | null)?.artwork === "string" &&
    (attempt as { artwork: string }).artwork.startsWith("photo-");
  if (key.startsWith(archivePrefix)) {
    const archive = value as {
      pairs?: { current?: unknown; previous?: unknown }[];
    } | null;
    if (
      Array.isArray(archive?.pairs) &&
      archive.pairs.some(
        (pair) => isPhoto(pair?.current) || isPhoto(pair?.previous),
      )
    )
      return [
        key,
        {
          ...archive,
          pairs: archive.pairs.filter(
            (pair) => !isPhoto(pair?.current) && !isPhoto(pair?.previous),
          ),
        },
      ];
  }
  if (isTableKey(key)) {
    const table = value as { current?: unknown; previous?: unknown } | null;
    if (table && (isPhoto(table.current) || isPhoto(table.previous)))
      return [
        key,
        {
          ...table,
          current: isPhoto(table.current) ? null : table.current,
          previous: isPhoto(table.previous) ? null : table.previous,
        },
      ];
  }
  return [key, value];
}

function scrubCheckpoint(snapshot: Entry[]) {
  return snapshot.flatMap(([key, value]) => {
    const entry = checkpointEntry(key, value);
    return entry ? [entry] : [];
  });
}

export function discardPhotoUndo(
  store: IDBObjectStore,
  value: unknown,
  retain?: (entry: Entry) => Entry | undefined,
) {
  store.delete(mergeSafetyKey);
  if (value === undefined) return;
  const journal = value as Journal;
  const scrubbed = scrubCheckpoint(journal.snapshot);
  const snapshot = retain
    ? scrubbed.flatMap((entry) => {
        const kept = retain(entry);
        return kept ? [kept] : [];
      })
    : scrubbed;
  if (
    snapshot.length !== journal.snapshot.length ||
    snapshot.some((entry, index) => entry[1] !== journal.snapshot[index][1])
  )
    store.put({ ...journal, snapshot }, updateJournalKey);
}

function snapshot(database: IDBDatabase, forUpdate: boolean) {
  return journalTransaction(database, "readwrite", (store, journal) => {
    if (journal && !forUpdate) return;
    const entries: Entry[] = [];
    const cursor = store.openCursor();
    cursor.onsuccess = () => {
      const row = cursor.result;
      if (!row) {
        store.put(
          { migration: journal?.migration ?? 0, snapshot: entries },
          updateJournalKey,
        );
        return;
      }
      if (row.key !== updateJournalKey) {
        const entry = checkpointEntry(row.key, row.value);
        if (entry) entries.push(entry);
      }
      row.continue();
    };
  });
}

function removeOrphanedPhotoRows(database: IDBDatabase) {
  return journalTransaction(database, "readwrite", (store) => {
    const request = store.get(playersKey);
    request.onsuccess = () => {
      let roster: Players;
      try {
        roster = decodePlayers(request.result);
      } catch {
        return;
      }
      if (roster.profiles.some((profile) => typeof profile?.id !== "string"))
        return;
      const owners = new Set([
        ...roster.profiles.map(({ id }) => id),
        ...(Array.isArray(roster.backupPhotoOwners)
          ? roster.backupPhotoOwners
          : []),
      ]);
      const cursor = store.openKeyCursor(
        IDBKeyRange.bound(
          photoPrefix,
          photoPrefix.slice(0, -1) + ";",
          true,
          true,
        ),
      );
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        const owner = String(row.key).slice(photoPrefix.length);
        if (/^[a-f0-9]{32}$/.test(owner) && !owners.has(owner))
          store.delete(row.key);
        row.continue();
      };
    };
  });
}

export class SaveUpdateError extends Error {}

let boot: Promise<void> | undefined;

export function readyForSaves() {
  return (boot ??= migrate().catch((cause) => {
    throw new SaveUpdateError("Could not prepare saved data", { cause });
  }));
}

async function migrate() {
  const database = await openDatabase();
  try {
    await snapshot(database, false);
    await journalTransaction(database, "readwrite", (store, journal) => {
      if (!journal) throw new Error("No safety copy");
      const snapshot = scrubCheckpoint(journal.snapshot);
      if (
        journal.migration === migrationVersion &&
        snapshot.length === journal.snapshot.length &&
        snapshot.every(
          (entry, index) => entry[1] === journal.snapshot[index][1],
        )
      )
        return;
      // Both released cuts and attempt archives already use this store format.
      // Keep live records byte-for-byte, including writes after the checkpoint.
      // Record readers continue to handle older and damaged individual saves.
      store.put({ snapshot, migration: migrationVersion }, updateJournalKey);
    });
    await removeOrphanedPhotoRows(database);
    await journalTransaction(database, "readonly", (_store, journal) => {
      if (journal?.migration !== migrationVersion)
        throw new Error("Uncommitted save migration");
    });
  } finally {
    database.close();
  }
}

export async function snapshotForUpdate() {
  await readyForSaves();
  const database = await openDatabase();
  try {
    await snapshot(database, true);
  } finally {
    database.close();
  }
}
