// The journal lives beside the saves so the snapshot and its marker commit together.
export const saveSchemaVersion = 1;
export const updateJournalKey = "pieceglade:update-journal";
const migrationVersion = 1;

type Entry = [IDBValidKey, unknown];
type Journal = {
  migration: number;
  snapshot: Entry[];
};

export function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("pieceglade", saveSchemaVersion);
    request.onupgradeneeded = () => request.result.createObjectStore("guest");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function journalTransaction(
  database: IDBDatabase,
  mode: "readonly" | "readwrite",
  apply: (store: IDBObjectStore, journal: Journal | undefined) => void,
) {
  return new Promise<void>((resolve, reject) => {
    const transaction = database.transaction(
      "guest",
      mode,
      mode === "readwrite" ? { durability: "strict" } : undefined,
    );
    const store = transaction.objectStore("guest");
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
      if (row.key !== updateJournalKey) entries.push([row.key, row.value]);
      row.continue();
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
      if (journal.migration === migrationVersion) return;
      // Both released cuts and attempt archives already use this store format.
      // Keep live records byte-for-byte, including writes after the checkpoint.
      // Record readers continue to handle older and damaged individual saves.
      store.put({ ...journal, migration: migrationVersion }, updateJournalKey);
    });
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
