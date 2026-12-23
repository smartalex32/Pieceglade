export const appearances = {
  playful: {
    name: "Playful",
    destinations: ["Home", "Pictures", "Make", "Stickers", "Journal"],
    nubbin: true,
    rewards: true,
    celebrations: true,
    placed: "Nice fit!",
    saved: "Saved for later.",
    finish: "You did it!",
    reward: "sticker",
  },
  adventure: {
    name: "Adventure",
    destinations: ["Home", "Explore", "Create", "Badges", "Journal"],
    nubbin: false,
    rewards: true,
    celebrations: true,
    placed: "Piece locked in.",
    saved: "Progress saved.",
    finish: "Puzzle conquered.",
    reward: "badge",
  },
  classic: {
    name: "Classic",
    destinations: ["Home", "Library", "Create", "Profile", "Journal"],
    nubbin: false,
    rewards: false,
    celebrations: false,
    placed: "Placed.",
    saved: "Saved on this device.",
    finish: "Complete",
    reward: "picture award",
  },
} as const;

export type Appearance = keyof typeof appearances;
export type Look = {
  appearance: Appearance;
  nubbin?: boolean;
  rewards?: boolean;
  celebrations?: boolean;
};

export const defaultLook: Look = { appearance: "playful" };

export function resolveLook(look: Look) {
  const style = appearances[look.appearance];
  return {
    ...style,
    nubbin: true,
    rewards: true,
    celebrations: true,
  };
}
