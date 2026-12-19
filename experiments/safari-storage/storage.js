const databaseName = "pieceglade-safari-storage-trial";
const storeName = "experiment";
const saveKey = "save";

export function isTrialSave(value) {
  return (
    value?.format === "pieceglade-safari-trial" &&
    value.version === 1 &&
    typeof value.id === "string" &&
    /^[a-zA-Z0-9-]{1,80}$/.test(value.id) &&
    Number.isSafeInteger(value.moves) &&
    value.moves >= 0 &&
    typeof value.updatedAt === "string" &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value.updatedAt) &&
    Number.isFinite(Date.parse(value.updatedAt)) &&
    new Date(value.updatedAt).toISOString() === value.updatedAt
  );
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    let blocked = false;
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onblocked = () => {
      blocked = true;
      reject(new Error("Close other trial windows and check storage again."));
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      if (blocked) database.close();
      else resolve(database);
    };
  });
}

// Resolve only after commit. A failed write leaves the prior save intact.
async function withSave(mode, update) {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(storeName, mode);
      const store = transaction.objectStore(storeName);
      const request = store.get(saveKey);
      let result;
      let error;
      transaction.onabort = () => reject(error ?? transaction.error);
      transaction.oncomplete = () => resolve(result);
      request.onsuccess = () => {
        try {
          const current = request.result;
          if (current !== undefined && !isTrialSave(current)) {
            throw new Error("The existing test save could not be read.");
          }
          result = update ? update(current) : current;
          if (update) store.put(result, saveKey);
        } catch (cause) {
          error = cause;
          transaction.abort();
        }
      };
    });
  } finally {
    database.close();
  }
}

export function readSave() {
  return withSave("readonly");
}

export function createSave(backup) {
  return withSave("readwrite", (current) => {
    if (current !== undefined) {
      throw new Error(
        "A test save already exists. Check the current save before continuing.",
      );
    }
    return (
      backup ?? {
        format: "pieceglade-safari-trial",
        version: 1,
        id: crypto.randomUUID(),
        moves: 0,
        updatedAt: new Date().toISOString(),
      }
    );
  });
}

export function recordMove(expectedId) {
  return withSave("readwrite", (current) => {
    if (current?.id !== expectedId) {
      throw new Error(
        "The test save changed. Check the current save before continuing.",
      );
    }
    if (current.moves === Number.MAX_SAFE_INTEGER) {
      throw new Error("The test move counter is full.");
    }
    return {
      ...current,
      moves: current.moves + 1,
      updatedAt: new Date().toISOString(),
    };
  });
}
