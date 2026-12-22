import type { Artwork } from "./catalogue";
import { turnedSize, type Crop, type Size } from "./photo-crop";
import { findGrid, type GridPreset } from "./puzzle-grids";

export type PhotoPuzzle = {
  number?: number;
  createdAt?: number;
  owner?: string | null;
  visibility?: "personal" | "family";
  backupExcluded?: true;
  original?: Blob;
  id: string;
  crop: Crop;
  source: Size;
  turns: number;
  master: Blob;
  thumbnails: [Blob, Blob];
  // Only records saved before the size choice moved to play time have this.
  grid?: string;
};

type EncodedImage = { bytes: ArrayBuffer; type: string };

export type StoredPhoto = Omit<
  PhotoPuzzle,
  "master" | "thumbnails" | "original"
> & {
  original?: EncodedImage;
  master: EncodedImage;
  thumbnails: [EncodedImage, EncodedImage];
};

export async function encodePhoto(photo: PhotoPuzzle): Promise<StoredPhoto> {
  // Ephemeral WebKit sessions reject Blob values in IndexedDB.
  const encode = async (blob: Blob) => ({
    bytes: await blob.arrayBuffer(),
    type: blob.type,
  });
  const [master, large, small, original] = await Promise.all([
    encode(photo.master),
    encode(photo.thumbnails[0]),
    encode(photo.thumbnails[1]),
    photo.original && encode(photo.original),
  ]);
  return { ...photo, master, original, thumbnails: [large, small] };
}

function readImage(value: unknown, types: string[]) {
  if (value instanceof Blob)
    return value.size && types.includes(value.type) ? value : undefined;
  const image = value as Partial<EncodedImage> | undefined;
  if (
    image?.bytes instanceof ArrayBuffer &&
    image.bytes.byteLength &&
    typeof image.type === "string" &&
    types.includes(image.type)
  )
    return new Blob([image.bytes], { type: image.type });
}

function validSize(size: Size | undefined) {
  return (
    size &&
    Number.isFinite(size.width) &&
    size.width > 0 &&
    Number.isFinite(size.height) &&
    size.height > 0
  );
}

export const isPhotoId = (id: string) => /^photo-[a-f0-9]{32}$/.test(id);
export const isOmittedPhotoId = (id: string) =>
  /^omitted-photo:[a-f0-9]{32}$/.test(id);

export function readPhotoPuzzles(value: unknown): PhotoPuzzle[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry: StoredPhoto | undefined, index) => {
    if (
      !entry ||
      typeof entry.id !== "string" ||
      !isPhotoId(entry.id) ||
      (entry.grid !== undefined &&
        (typeof entry.grid !== "string" || !findGrid(entry.grid))) ||
      !validSize(entry.source) ||
      !validSize(entry.crop) ||
      !Number.isFinite(entry.crop.x) ||
      entry.crop.x < 0 ||
      !Number.isFinite(entry.crop.y) ||
      entry.crop.y < 0 ||
      ![0, 1, 2, 3].includes(entry.turns) ||
      !Array.isArray(entry.thumbnails)
    )
      return [];
    const { width, height } = turnedSize(entry.source, entry.turns);
    if (
      entry.crop.x + entry.crop.width > width + 0.000001 ||
      entry.crop.y + entry.crop.height > height + 0.000001
    )
      return [];
    const master = readImage(entry.master, ["image/jpeg"]);
    const large = readImage(entry.thumbnails[0], ["image/webp", "image/jpeg"]);
    const small = readImage(entry.thumbnails[1], ["image/webp", "image/jpeg"]);
    if (!master || !large || !small) return [];
    return [
      {
        ...entry,
        number:
          Number.isSafeInteger(entry.number) && entry.number! > 0
            ? entry.number
            : index + 1,
        createdAt:
          Number.isSafeInteger(entry.createdAt) && entry.createdAt! >= 0
            ? entry.createdAt
            : undefined,
        master,
        visibility: entry.visibility === "family" ? "family" : "personal",
        original: readImage(entry.original, ["image/jpeg"]),
        thumbnails: [large, small] as [Blob, Blob],
      },
    ];
  });
}

export function canSeePhoto(
  id: string,
  player: string | null,
  owners: (string | null)[],
  records: unknown[],
) {
  return owners.some(
    (owner, index) =>
      Array.isArray(records[index]) &&
      (records[index] as StoredPhoto[]).some(
        (row) =>
          row?.id === id && (owner === player || row.visibility === "family"),
      ),
  );
}

export type ListedPhoto = Omit<PhotoPuzzle, "original"> & {
  hasOriginal: boolean;
};

const photos = new Map<string, { photo: ListedPhoto; artwork: Artwork }>();

export function setPhotoPuzzles(records: PhotoPuzzle[]) {
  for (const [id, { artwork }] of photos) {
    if (records.some((record) => record.id === id)) continue;
    URL.revokeObjectURL(artwork.src);
    URL.revokeObjectURL(artwork.thumb);
    photos.delete(id);
  }
  for (const { original, ...record } of records) {
    const photo = { ...record, hasOriginal: Boolean(original) };
    const existing = photos.get(photo.id);
    if (existing) {
      existing.photo = photo;
      continue;
    }
    photos.set(photo.id, {
      photo,
      artwork: {
        id: photo.id,
        title:
          photo.number === 1 ? "Photo puzzle" : `Photo puzzle ${photo.number}`,
        filename: "photo-puzzle.jpg",
        src: URL.createObjectURL(photo.master),
        thumb: URL.createObjectURL(photo.thumbnails[1]),
      },
    });
  }
}

export const photoPuzzle = (id: string) => photos.get(id);
export const photoPuzzles = () => [...photos.values()].reverse();

export function sharpAt(crop: Size, { columns, rows }: GridPreset) {
  return crop.width >= 48 * columns && crop.height >= 48 * rows;
}

export function idealPhotoWidth({ count }: GridPreset) {
  if (count <= 300) return 1024;
  if (count === 500) return 1280;
  if (count <= 750) return 1600;
  if (count <= 1200) return 1920;
  if (count <= 1530) return 2400;
  if (count <= 2000) return 2560;
  if (count <= 3024) return 3200;
  return 3840;
}
