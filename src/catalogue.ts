import type { AchievementCatalogue } from "./achievements";
import dinoValley from "./dino-valley.svg?url";
import { photoPuzzle } from "./photo-puzzles";
import pictureLists from "./picture-lists";

export type Artwork = {
  id: string;
  title: string;
  src: string;
  thumb: string;
  filename: string;
  credit?: string;
};

export const starter: Artwork = {
  id: "dino-valley-1",
  title: "Dino Valley",
  src: dinoValley,
  thumb: dinoValley,
  filename: "dino-valley.svg",
};

const worlds = [
  ["dinosaurs", "Dinosaurs", "Prehistoric paths and friendly giants", "mint"],
  ["space", "Space", "Planets and faraway stars", "lilac"],
  ["water-life", "Water life", "Fish and plants beneath the surface", "sky"],
  ["birds", "Birds", "Feathers, families and nests", "peach"],
  ["garden", "Gardens", "Flowers in bloom", "mint"],
  ["storybooks", "Storybook", "Castles, cats and fairy tales", "lilac"],
  ["landscapes", "Landscapes", "Mountains, meadows and coastal paths", "peach"],
  [
    "architecture",
    "Architecture",
    "Bridges, towers and city details",
    "butter",
  ],
  ["fine-art", "Fine art", "Brushstrokes, prints and bold colours", "lilac"],
  ["snow", "Snowy places", "Frosty fields and winter skies", "sky"],
  [
    "on-the-water",
    "On the water",
    "Fishing boats, tall sails and harbours",
    "mint",
  ],
  ["photography", "Photography", "From the ground and from orbit", "butter"],
] as const;

const earthCredit =
  "Image courtesy of the Earth Science and Remote Sensing Unit, NASA Johnson Space Center";
const credits: Record<string, string> = {
  "cosmic-cliffs-1": "NASA, ESA, CSA, and STScI",
  "pillars-of-creation-1":
    "NASA, ESA, and the Hubble Heritage Team (STScI/AURA)",
  "saturn-rings-1": "NASA/JPL/Space Science Institute",
  "earthrise-1": "NASA/Goddard/Arizona State University",
  "jupiter-1":
    "Enhanced image by Jason Major based on images provided courtesy of NASA/JPL-Caltech/SwRI/MSSS",
  "sahara-from-orbit-1": `Jeffrey Williams. ${earthCredit}`,
  "himalayas-from-orbit-1": `Steve Swanson. ${earthCredit}`,
  "howland-island-1": `Expedition 10 crew. ${earthCredit}`,
};

// Image-specific source records are documented in docs/artwork/picture-library-credits.md.
const creditSources: Record<string, string> = {
  "cosmic-cliffs-1": "https://esawebb.org/images/weic2205a/",
  "pillars-of-creation-1":
    "https://images.nasa.gov/details/GSFC_20171208_Archive_e000842",
  "saturn-rings-1":
    "https://science.nasa.gov/photojournal/across-resplendent-rings/",
  "earthrise-1":
    "https://science.nasa.gov/resource/nasa-releases-new-high-resolution-earthrise-image/",
  "jupiter-1":
    "https://science.nasa.gov/photojournal/close-up-of-jupiters-great-red-spot/",
  "sahara-from-orbit-1":
    "https://eol.jsc.nasa.gov/SearchPhotos/photo.pl?mission=ISS022&amp;roll=E&amp;frame=5258",
  "himalayas-from-orbit-1":
    "https://eol.jsc.nasa.gov/SearchPhotos/photo.pl?mission=ISS039&amp;roll=E&amp;frame=12534",
  "howland-island-1":
    "https://eol.jsc.nasa.gov/SearchPhotos/photo.pl?mission=ISS010&amp;roll=E&amp;frame=9287",
};

export const collections = worlds.map(([id, title, description, tint]) => ({
  id,
  title,
  description,
  tint,
  pictures: pictureLists[id].map(([id, title]): Artwork => {
    if (id === starter.id) return starter;
    const filename = `${id}.webp`;
    return {
      id,
      title,
      filename,
      credit: credits[id],
      src: `/pictures/${filename}`,
      thumb: `/pictures/${id}-thumb.webp`,
    };
  }),
}));

// Photography is the launch catalogue's geography collection.
const achievementKinds = new Map<string, AchievementCatalogue[number]["kind"]>([
  ["fine-art", "art"],
  ["landscapes", "landscape"],
  ["architecture", "architecture"],
  ["photography", "geography"],
]);
export const achievementCatalogue = collections.map(({ id, pictures }) => ({
  id,
  pictures,
  kind: achievementKinds.get(id),
}));

export type Collection = (typeof collections)[number];
const pictures = new Map(
  collections.flatMap(({ pictures }) =>
    pictures.map((picture) => [picture.id, picture] as const),
  ),
);

export function findArtwork(id: string) {
  return pictures.get(id) ?? photoPuzzle(id)?.artwork;
}

export function pictureImage(
  art: Artwork,
  className: string,
  thumb = false,
  alt = art.title,
) {
  return `<img class="${className}" src="${thumb ? art.thumb : art.src}" alt="${alt}" width="1200" height="900" draggable="false" />`;
}

export function pictureCredit(art: Artwork) {
  if (!art.credit) return "";
  const source = creditSources[art.id];
  const credit = source
    ? `<a href="${source}" target="_blank" rel="noreferrer">${art.credit}</a>`
    : art.credit;
  const licence =
    art.id === "cosmic-cliffs-1"
      ? ' · Cropped · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>'
      : "";
  return `<small class="image-credit">${credit}${licence}</small>`;
}
