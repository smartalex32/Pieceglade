import { readBackup, type BackupScope } from "./guest-save";
import { isPhotoId, type PhotoPuzzle } from "./photo-puzzles";
import { hashText } from "./seeded-cut";
import { lastBackupKey } from "./save-keys";
import { readOrWrite } from "./save-transaction";

export const backupChecksum = (value: unknown) =>
  hashText(JSON.stringify(value)).toString(16).padStart(8, "0");

type LastBackup = {
  scope: BackupScope;
  includePhotos: boolean;
  createdAt: string;
  contents: string;
};

function imageData(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function photoData(photo: PhotoPuzzle) {
  const { crop, source, turns, number, visibility, createdAt, grid } = photo;
  return {
    crop,
    source,
    turns,
    number,
    visibility,
    createdAt,
    grid,
    master: await imageData(photo.master),
    thumbnails: await Promise.all(photo.thumbnails.map(imageData)),
    original: photo.original && (await imageData(photo.original)),
  };
}

function sourceVersion({
  items,
  photos,
  photoRevision,
}: Awaited<ReturnType<typeof readBackup>>) {
  // Stored photo pixels are immutable per ID. Photo writes change the revision in their save transaction.
  return JSON.stringify([
    items,
    photos.length ? photoRevision : null,
    photos.map(({ master, thumbnails, original, ...metadata }) => [
      metadata,
      [master, ...thumbnails, original].map(
        (image) => image && [image.type, image.size],
      ),
    ]),
  ]);
}

export async function prepareBackup(
  scope: BackupScope,
  includePhotos: boolean,
  pinRevision: number,
) {
  const source = await readBackup(scope, includePhotos, pinRevision);
  const { items, photos } = source;
  const fileScope =
    scope.kind === "puzzle" &&
    isPhotoId(scope.artwork) &&
    !photos.some(({ id }) => id === scope.artwork)
      ? { ...scope, artwork: null }
      : scope;
  const createdAt = new Date().toISOString();
  const manifest = {
    format: "pieceglade-backup",
    version: 1,
    createdAt,
    scope: fileScope,
  };
  const parts: BlobPart[] = [
    JSON.stringify(manifest).slice(0, -1),
    ',"entries":[',
  ];
  const checksums: string[] = [];
  function append({ kind, owner, id, data }: (typeof items)[number]) {
    const digest = backupChecksum([kind, owner, id, data]);
    if (checksums.length) parts.push(",");
    parts.push(
      new Blob([JSON.stringify({ kind, owner, id, data, checksum: digest })]),
    );
    checksums.push(digest);
  }
  for (const item of items) append(item);
  for (const photo of photos)
    append({
      kind: "photo",
      owner: photo.owner,
      id: photo.id,
      data: await photoData(photo),
    });
  parts.push(`],"checksum":"${backupChecksum([manifest, checksums])}"}`);
  const file = new Blob(parts, { type: "application/json" });
  return {
    file,
    filename: `pieceglade-${scope.kind}-${createdAt.slice(0, 10)}.pgbackup`,
    photos: photos.map(({ id, owner, number, original }) => ({
      id,
      owner,
      number,
      original: Boolean(original),
    })),
    marker: {
      scope,
      includePhotos,
      createdAt,
      contents: backupChecksum([fileScope, checksums]),
    },
    deliver: async (download: () => void) => {
      const expected = sourceVersion(source);
      let authorized = false;
      await readBackup(scope, includePhotos, pinRevision, (latest) => {
        if (sourceVersion(latest) !== expected) return;
        authorized = true;
        download();
      });
      return authorized;
    },
  };
}

export function recordBackup(marker: LastBackup) {
  return readOrWrite("readwrite", [lastBackupKey], ([previous], store) => {
    if (!previous || (previous as LastBackup).createdAt <= marker.createdAt)
      store.put(marker, lastBackupKey);
  });
}

export async function backupStatus(pinRevision: number) {
  const last = await readOrWrite(
    "readonly",
    [lastBackupKey],
    ([value]) => value as LastBackup | undefined,
  );
  if (!last) return "No backup download requested yet.";
  const label = backupStatusLabel(last);
  try {
    const current = await prepareBackup(
      last.scope,
      last.includePhotos,
      pinRevision,
    );
    return `${label} ${
      current.marker.contents === last.contents
        ? "No changes in the backed-up data."
        : "Data in that backup scope has changed."
    }`;
  } catch {
    return `${label} The backed-up scope could not be checked.`;
  }
}

export function backupStatusLabel(last: LastBackup) {
  const scope = {
    everything: "Everything",
    player: "One player",
    puzzle: "One puzzle",
  }[last.scope.kind];
  const date = new Date(last.createdAt).toLocaleString();
  return `Last backup download requested ${date} · ${scope}.`;
}
