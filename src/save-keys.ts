export const guestKey = "table";
export const playersKey = "players";
export const pinKey = "household-pin";
export const lastBackupKey = "last-backup";
export const mergeSafetyKey = "backup-merge-safety";
export const updateJournalKey = "pieceglade:update-journal";
export const backupPhotoRevisionKey = "photo-backup-revision";

const tablePrefix = `${guestKey}:`;
export const archivePrefix = "attempts:";
export const completionPrefix = "completions:";
export const photoPrefix = "photo-puzzles:";

export function tableKey(player: string | null) {
  return player === null ? guestKey : tablePrefix + player;
}

export function isTableKey(key: string) {
  return key === guestKey || key.startsWith(tablePrefix);
}

export function archiveKey(player: string | null) {
  return archivePrefix + tableKey(player);
}

export function completionKey(player: string | null) {
  return completionPrefix + tableKey(player);
}

export function journalErasureKey(player: string | null) {
  return `journal-erasure:${tableKey(player)}`;
}

export function photoKey(owner: string | null) {
  return photoPrefix + (owner ?? "guest");
}

export function favouriteKey(player: string | null) {
  return player === null ? "favourites:guest" : `favourites:player:${player}`;
}
