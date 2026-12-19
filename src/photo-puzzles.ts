import type { Artwork } from "./catalogue";
import type { Crop, Size } from "./photo-crop";
import type { GridPreset } from "./puzzle-grids";

export type PhotoPuzzle = {
  id: string;
  crop: Crop;
  source: Size;
  turns: number;
  master: Blob;
  thumbnails: [Blob, Blob];
  grid: string;
};

export const photoKey = (owner: string | null) =>
  `photo-puzzles:${owner ?? "guest"}`;

const photos = new Map<string, { photo: PhotoPuzzle; artwork: Artwork }>();

export function setPhotoPuzzles(records: PhotoPuzzle[]) {
  for (const [id, { artwork }] of photos) {
    if (records.some((record) => record.id === id)) continue;
    URL.revokeObjectURL(artwork.src);
    URL.revokeObjectURL(artwork.thumb);
    photos.delete(id);
  }
  for (const photo of records) {
    if (photos.has(photo.id)) continue;
    photos.set(photo.id, {
      photo,
      artwork: {
        id: photo.id,
        title: "Photo puzzle",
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
  if (count === 750) return 1600;
  if (count <= 1200) return 1920;
  if (count === 1500) return 2400;
  if (count === 2000) return 2560;
  if (count === 3000) return 3200;
  return 3840;
}
