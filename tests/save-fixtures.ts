import type { JSHandle, Page } from "@playwright/test";
import {
  saveDatabaseName,
  saveSchemaVersion,
  saveStoreName,
} from "../src/save-database";

export const resetPinRecord = { version: 1, revision: 1, hash: null };

type SaveDatabase = {
  name: string;
  storeName: string;
  version?: number;
};

type SaveWrites = Record<string, unknown> | ((store: IDBObjectStore) => void);

// Callback writes are write-only since they can queue requests after a read.
export function saveRecords(
  page: Page,
  writes: Record<string, unknown> | JSHandle<SaveWrites> = {},
  readKeys?: string[],
  database: SaveDatabase = {
    name: saveDatabaseName,
    storeName: saveStoreName,
    version: saveSchemaVersion,
  },
) {
  return page.evaluate(
    async ({ writes, readKeys, name, version, storeName }) => {
      if (typeof writes === "function" && readKeys?.length !== 0)
        throw new Error("Pass an empty read-key list for callback writes.");
      const request =
        version === undefined
          ? indexedDB.open(name)
          : indexedDB.open(name, version);
      request.onupgradeneeded = () => {
        if (version === undefined) request.transaction!.abort();
        else request.result.createObjectStore(storeName);
      };
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        const entries =
          typeof writes === "function" ? [] : Object.entries(writes);
        const transaction = database.transaction(
          storeName,
          entries.length || typeof writes === "function"
            ? "readwrite"
            : "readonly",
        );
        const store = transaction.objectStore(storeName);
        if (typeof writes === "function") writes(store);
        else for (const [key, value] of entries) store.put(value, key);
        const keys = readKeys === undefined ? store.getAllKeys() : undefined;
        const values = readKeys === undefined ? store.getAll() : undefined;
        const reads = readKeys?.map((key) => store.get(key));
        return await new Promise<Record<string, unknown>>((resolve, reject) => {
          transaction.oncomplete = () =>
            resolve(
              Object.fromEntries(
                (readKeys ?? keys!.result).map((key, index) => [
                  key,
                  reads ? reads[index].result : values!.result[index],
                ]),
              ),
            );
          transaction.onabort = () => reject(transaction.error);
        });
      } finally {
        database.close();
      }
    },
    {
      writes,
      readKeys,
      ...database,
    },
  );
}

export async function readSaveRecord<T = unknown>(page: Page, key: string) {
  return (await saveRecords(page, {}, [key]))[key] as T;
}

export async function seedSaveRecord(page: Page, key: string, value: unknown) {
  await saveRecords(page, { [key]: value }, []);
}
