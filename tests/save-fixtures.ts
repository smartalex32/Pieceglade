import type { Page } from "@playwright/test";
import {
  saveDatabaseName,
  saveSchemaVersion,
  saveStoreName,
} from "../src/save-database";

export const resetPinRecord = { version: 1, revision: 1, hash: null };

export function saveRecords(
  page: Page,
  writes: Record<string, unknown> = {},
  readKeys?: string[],
) {
  return page.evaluate(
    async ({ writes, readKeys, name, version, storeName }) => {
      const request = indexedDB.open(name, version);
      request.onupgradeneeded = () =>
        request.result.createObjectStore(storeName);
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        const entries = Object.entries(writes);
        const transaction = database.transaction(
          storeName,
          entries.length ? "readwrite" : "readonly",
        );
        const store = transaction.objectStore(storeName);
        for (const [key, value] of entries) store.put(value, key);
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
      name: saveDatabaseName,
      version: saveSchemaVersion,
      storeName: saveStoreName,
    },
  );
}

export async function readSaveRecord<T = unknown>(page: Page, key: string) {
  return (await saveRecords(page, {}, [key]))[key] as T;
}

export async function seedSaveRecord(page: Page, key: string, value: unknown) {
  await saveRecords(page, { [key]: value }, []);
}
