import { readFavourites } from "./favourite-record";
import { canSeePhoto, isPhotoId } from "./photo-puzzles";
import { photoFavouriteScope } from "./player-roster";
import { favouriteKey, photoKey, playersKey } from "./save-keys";
import { readOrWrite } from "./save-transaction";

export function loadFavourites(player: string | null) {
  return readOrWrite("readonly", [favouriteKey(player)], ([value]) =>
    readFavourites(value),
  );
}

export function saveFavourite(
  player: string | null,
  artwork: string,
  favourite: boolean,
) {
  const key = favouriteKey(player);
  const photo = isPhotoId(artwork) && favourite;
  return readOrWrite(
    "readwrite",
    [key, playersKey],
    ([value, roster, ...records], store) => {
      const owners = photoFavouriteScope(roster, player);
      if (photo && !canSeePhoto(artwork, player, owners, records))
        throw new Error("This photo puzzle is no longer available.");
      const updated = readFavourites(value);
      if (favourite) updated.add(artwork);
      else updated.delete(artwork);
      store.put([...updated], key);
    },
    ([, roster]) =>
      photo ? photoFavouriteScope(roster, player).map(photoKey) : [],
  );
}

export function favouriteButton(
  title: string,
  id: string,
  pressed: boolean,
  label = false,
) {
  return `<button type="button" class="favourite-button" data-favourite="${id}" aria-label="Favourite ${title}" aria-pressed="${pressed}">
    <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 21S3 15 3 8.5a4.5 4.5 0 0 1 9-1 4.5 4.5 0 0 1 9 1C21 15 12 21 12 21Z"/></svg>
    ${label ? "Favourite" : ""}
  </button>`;
}
