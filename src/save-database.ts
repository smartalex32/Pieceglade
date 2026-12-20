export const saveDatabaseName = "pieceglade";
export const saveStoreName = "guest";
export const saveSchemaVersion = 1;

export function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(saveDatabaseName, saveSchemaVersion);
    request.onupgradeneeded = () =>
      request.result.createObjectStore(saveStoreName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
