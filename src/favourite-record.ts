export function readFavourites(value: unknown): Set<string> {
  if (value === undefined) return new Set();
  if (!Array.isArray(value) || value.some((id) => typeof id !== "string")) {
    throw new Error("Favourites could not be read.");
  }
  return new Set(value);
}
