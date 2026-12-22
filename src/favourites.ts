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

export function favouriteButton(title: string, id: string, pressed: boolean) {
  return `<button type="button" class="favourite-button" data-favourite="${id}" aria-label="Favourite ${title}" aria-pressed="${pressed}">
    <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M12 20.4C7.4 17.6 3 13.9 3 9.4 3 6.5 5.2 4.3 7.9 4.3c1.7 0 3.2.9 4.1 2.3.9-1.4 2.4-2.3 4.1-2.3 2.7 0 4.9 2.2 4.9 5.1 0 4.5-4.4 8.2-9 11Z"/></svg>
  </button>`;
}
