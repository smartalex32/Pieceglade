import { engineVersion, pieces } from "./puzzle";

const schemaVersion = 1;
const key = "table";
const artwork = "dino-valley-1";
const grid = "2x2";

export type GuestAttempt = {
  id: string;
  placed: number[];
  order: number[];
};

type Snapshot = GuestAttempt & {
  artwork: typeof artwork;
  grid: typeof grid;
  engineVersion: number;
  checksum: string;
};

type GuestRecord = {
  schema: number;
  revision: number;
  current: Snapshot | null;
  previous: Snapshot | null;
};

export class GuestConflict extends Error {}

function checksum(snapshot: Omit<Snapshot, "checksum">) {
  const payload = JSON.stringify([
    snapshot.id,
    snapshot.artwork,
    snapshot.grid,
    snapshot.engineVersion,
    snapshot.placed,
    snapshot.order,
  ]);
  let hash = 2166136261;
  for (let index = 0; index < payload.length; index++) {
    hash = Math.imul(hash ^ payload.charCodeAt(index), 16777619);
  }
  return (hash >>> 0).toString(16);
}

function validPieces(values: unknown): values is number[] {
  return (
    Array.isArray(values) &&
    values.every(
      (value) => Number.isInteger(value) && value >= 0 && value < pieces.length,
    ) &&
    values.length === new Set(values).size
  );
}

function validSnapshot(value: unknown): value is Snapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Partial<Snapshot>;
  return (
    typeof snapshot.id === "string" &&
    snapshot.id.length > 0 &&
    snapshot.artwork === artwork &&
    snapshot.grid === grid &&
    snapshot.engineVersion === engineVersion &&
    validPieces(snapshot.placed) &&
    validPieces(snapshot.order) &&
    snapshot.order.length === pieces.length &&
    snapshot.checksum === checksum(snapshot as Snapshot)
  );
}

function decodeRecord(value: unknown): GuestRecord | undefined {
  if (value === undefined) return undefined;
  const record = value as Partial<GuestRecord> | null;
  if (!record || record.schema !== schemaVersion) {
    throw new Error("This Guest table uses an unreadable save version.");
  }
  if (!Number.isSafeInteger(record.revision) || record.revision! < 1) {
    throw new Error("The Guest save revision could not be read.");
  }
  return record as GuestRecord;
}

function latestValid(record: GuestRecord | undefined) {
  if (!record) return null;
  if (validSnapshot(record.current)) return record.current;
  if (validSnapshot(record.previous)) return record.previous;
  return null;
}

function openGuestDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("pieceglade", schemaVersion);
    request.onupgradeneeded = () => request.result.createObjectStore("guest");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readOrWrite<T>(
  mode: IDBTransactionMode,
  apply: (result: unknown, store: IDBObjectStore) => T,
): Promise<T> {
  const database = await openGuestDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction("guest", mode);
      const store = transaction.objectStore("guest");
      const request = store.get(key);
      let result: T;
      let error: unknown;
      request.onsuccess = () => {
        try {
          result = apply(request.result, store);
        } catch (cause) {
          error = cause;
          transaction.abort();
        }
      };
      transaction.oncomplete = () => resolve(result);
      transaction.onabort = () =>
        reject(error ?? transaction.error ?? request.error);
    });
  } finally {
    database.close();
  }
}

export function loadGuest() {
  return readOrWrite("readonly", (value) => {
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
  });
}

export function writeGuest(
  expectedRevision: number,
  next: GuestAttempt | null,
) {
  return readOrWrite("readwrite", (value, store) => {
    const record = decodeRecord(value);
    if ((record?.revision ?? 0) !== expectedRevision) {
      throw new GuestConflict("The Guest table changed in another tab.");
    }
    const revision = expectedRevision + 1;
    const payload: Omit<Snapshot, "checksum"> | null = next && {
      ...next,
      artwork,
      grid,
      engineVersion,
    };
    const earlier = next ? latestValid(record) : null;
    store.put(
      {
        schema: schemaVersion,
        revision,
        current: payload && { ...payload, checksum: checksum(payload) },
        previous: earlier,
      },
      key,
    );
    return { revision, earlier };
  });
}
