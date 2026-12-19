export const appearances = {
  playful: {
    name: "Playful",
    destinations: ["Home", "Pictures", "Make", "Stickers"],
    description: "Bright collection colours and friendly words.",
    nubbin: true,
    rewards: true,
    celebrations: true,
    placed: "Nice fit!",
    saved: "Saved for later.",
    finish: "You did it!",
    replay: "Again",
    reward: "sticker",
  },
  adventure: {
    name: "Adventure",
    destinations: ["Home", "Explore", "Create", "Badges"],
    description: "Forest colours and bold outlines.",
    nubbin: false,
    rewards: true,
    celebrations: true,
    placed: "Piece locked in.",
    saved: "Progress saved.",
    finish: "Puzzle conquered.",
    replay: "Play again",
    reward: "badge",
  },
  classic: {
    name: "Classic",
    destinations: ["Home", "Library", "Create", "Profile"],
    description: "Quiet type and room for the artwork.",
    nubbin: false,
    rewards: false,
    celebrations: false,
    placed: "Placed.",
    saved: "Saved on this device.",
    finish: "Complete",
    replay: "Replay",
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
    nubbin: look.nubbin ?? style.nubbin,
    rewards: look.rewards ?? style.rewards,
    celebrations: look.celebrations ?? style.celebrations,
  };
}

export const nubbin = `<svg class="nubbin" role="img" aria-label="Nubbin" viewBox="0 0 56 56">
  <path fill="#fffaf0" stroke="currentColor" stroke-width="3" stroke-linejoin="round" d="M7 51V21h13a7 7 0 1 1 10 0h12v10a7 7 0 1 1 0 10v10Z"/>
  <circle cx="17" cy="32" r="2.4" fill="currentColor"/><circle cx="33" cy="32" r="2.4" fill="currentColor"/>
  <path d="M21 39q4 5 8 0" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
</svg>`;
