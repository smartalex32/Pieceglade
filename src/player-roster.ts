import type { Look } from "./appearance";
import type { PlayOwner, PlayPermissions, PlayPreferences } from "./play-rules";
import { saveSchemaVersion } from "./save-database";
import type { TableAccessibility } from "./table-accessibility";

export const avatars = [
  "Dinosaur",
  "Rocket",
  "Rabbit",
  "Fox",
  "Turtle",
  "Butterfly",
] as const;
export const ageBands = [
  "2–3",
  "4",
  "5",
  "6–7",
  "8–12",
  "Teen",
  "Grown-up",
] as const;
/** These players open Journal privacy without a grown-up check. */
export const isGrownUpAge = (age: string | undefined) =>
  age === "Teen" || age === "Grown-up";
export const profileLimit = 8;

export type HelpDefaults = NonNullable<PlayPreferences["help"]>;

export type PlayerPreferences = PlayPreferences & {
  age?: (typeof ageBands)[number];
  look: Look;
  accessibility?: TableAccessibility;
};

export type Profile = PlayPreferences & {
  id: string;
  name: string;
  avatar: (typeof avatars)[number];
  age?: (typeof ageBands)[number];
  look?: Look;
  permissions?: PlayPermissions;
  recentGrids?: string[];
  accessibility?: TableAccessibility;
};

export type Players = {
  profiles: Profile[];
  active: string | null;
  guestLook?: Look;
  backupPhotoOwners?: string[];
  guestPlay?: PlayPreferences;
  guestRecentGrids?: string[];
  guestAccessibility?: TableAccessibility;
};

export class ProfileError extends Error {}

export function decodePlayers(value: unknown): Players {
  if (value === undefined) return { profiles: [], active: null };
  const saved = value as { schema: number } & Players;
  if (saved?.schema !== saveSchemaVersion || !Array.isArray(saved.profiles)) {
    throw new Error("Player profiles use an unreadable save version.");
  }
  return saved;
}

export function playOwner(roster: Players, id: string | null): PlayOwner {
  if (id === null) return { kind: "guest", preferences: roster.guestPlay };
  const profile = roster.profiles.find((entry) => entry.id === id);
  if (!profile) throw new ProfileError("This player is unavailable.");
  return {
    kind: "named",
    preferences: profile,
    permissions: profile.permissions,
  };
}

export function photoOwners(
  roster: Pick<Players, "profiles" | "backupPhotoOwners">,
  viewer: string | null,
) {
  return viewer === null
    ? [null]
    : [
        viewer,
        ...roster.profiles.map(({ id }) => id).filter((id) => id !== viewer),
        ...(roster.backupPhotoOwners ?? []),
      ];
}

export function photoFavouriteScope(roster: unknown, player: string | null) {
  if (player === null) return [null];
  const players = decodePlayers(roster);
  playOwner(players, player);
  return photoOwners(players, player);
}
