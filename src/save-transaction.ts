import { openDatabase, saveStoreName } from "./save-database";
import { acquireSaveLock } from "./update-lock";
import { readyForSaves } from "./update-storage";

// Callbacks run synchronously inside the transaction. A throw aborts all writes.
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
      const transaction = database.transaction(saveStoreName, mode, options);
      const store = transaction.objectStore(saveStoreName);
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
