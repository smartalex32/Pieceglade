import { readPlayActivity } from "./active-play";
import {
  readAchievementEvidence,
  type AchievementEvidence,
} from "./achievements";
import { appearances, type Look } from "./appearance";
import { readAttemptHistory } from "./attempt-history";
import { snapStrengths } from "./attempt-layout";
import { backupChecksum } from "./backup";
import { findArtwork } from "./catalogue";
import { validCompletion, type Completion } from "./completions";
import {
  ageBands,
  avatars,
  mergeArtwork,
  validSnapshot,
  type ArchivedPair,
  type Profile,
  type Snapshot,
} from "./guest-save";
import {
  isOmittedPhotoId,
  isPhotoId,
  readPhotoPuzzles,
  type StoredPhoto,
} from "./photo-puzzles";
import { savedGhostLevels, type PlayPreferences } from "./play-rules";
import { navigatorModes } from "./navigator-state";
import { findGrid, tableModes } from "./puzzle-grids";
import { seededEngineVersion } from "./seeded-cut";
import {
  defaultTableAccessibility,
  type TableAccessibility,
} from "./table-accessibility";

type Owner = string | null;
type Scope =
  | { kind: "everything" }
  | { kind: "player"; player: Owner }
  | { kind: "puzzle"; player: Owner; artwork: string | null };

type PlayerData = {
  profile?: Profile;
  look?: Look;
  play?: PlayPreferences;
  recentGrids?: string[];
  accessibility?: TableAccessibility;
  favourites: string[];
};

export type ImportEntry =
  | { kind: "device"; owner: null; id: null; data: { active: Owner } }
  | { kind: "player"; owner: Owner; id: null; data: PlayerData }
  | {
      kind: "attempt";
      owner: Owner;
      id: string;
      data: ArchivedPair & { onTable: boolean };
    }
  | { kind: "completion"; owner: Owner; id: string; data: Completion }
  | { kind: "achievements"; owner: Owner; id: null; data: AchievementEvidence }
  | { kind: "photo"; owner: Owner; id: string; data: StoredPhoto };

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null &&
  typeof value === "object" &&
  Object.getPrototypeOf(value) === Object.prototype;
const id = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[a-zA-Z0-9_-]{1,128}$/.test(value) &&
  value !== "__proto__";
const owner = (value: unknown): value is Owner =>
  value === null || (id(value) && value !== "guest");
const integer = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
const boolean = (value: unknown) => typeof value === "boolean";
const inList = (list: readonly string[]) => (value: unknown) =>
  typeof value === "string" && list.includes(value);
const grid = (value: unknown) =>
  typeof value === "string" && Boolean(findGrid(value));
const artwork = (value: unknown): value is string =>
  typeof value === "string" &&
  (isPhotoId(value) || isOmittedPhotoId(value) || Boolean(findArtwork(value)));

type Validator = (value: unknown) => unknown;
function fields(value: unknown, rules: Record<string, Validator>) {
  return (
    record(value) &&
    Object.entries(value).every(
      ([key, item]) => Object.hasOwn(rules, key) && rules[key](item),
    )
  );
}

const access = (value: unknown) =>
  fields(value, {
    ...Object.fromEntries(
      Object.keys(defaultTableAccessibility).map((key) => [key, boolean]),
    ),
    // Older backups may contain these retired settings.
    mirrored: boolean,
    reduceMotion: boolean,
    textScale: (n) => integer(n) && Number(n) >= 100 && Number(n) <= 200,
  });
const look = (value: unknown) =>
  record(value) &&
  Object.hasOwn(appearances, String(value.appearance)) &&
  fields(value, {
    appearance: inList(Object.keys(appearances)),
    nubbin: boolean,
    rewards: boolean,
    celebrations: boolean,
  });
const recentGrids = (value: unknown) =>
  Array.isArray(value) && value.every(grid);
const playFields = {
  pinnedMode: inList(tableModes),
  help: (value: unknown) =>
    fields(value, {
      snap: inList(snapStrengths),
      ghost: inList(savedGhostLevels),
      outlines: boolean,
      hints: boolean,
      peek: boolean,
      turning: boolean,
      pieces: integer,
    }),
  showTimer: boolean,
  trackTime: boolean,
  performanceAnalytics: boolean,
  timeTrackingRevision: integer,
};
const permissions = (value: unknown) =>
  fields(value, {
    maxPieces: integer,
    allowTurning: boolean,
    allowTimer: boolean,
    breakAfterMinutes: integer,
    minimumSnap: inList(snapStrengths),
    requireGhost: boolean,
    hints: inList(["required", "off"]),
    photos: inList(["allow", "ask", "off"]),
    photoSharing: inList(["grown-ups", "anyone", "off"]),
    keepPhotoOriginals: boolean,
    photoBackups: inList(["grown-ups", "anyone", "never"]),
  });

function validPlayer(
  value: Record<string, unknown>,
  player: Owner,
): value is PlayerData {
  const favourites = (items: unknown) =>
    Array.isArray(items) &&
    items.every((item) => artwork(item) && !isOmittedPhotoId(item));
  if (!favourites(value.favourites)) return false;
  if (player === null)
    return fields(value, {
      look,
      play: (item) => fields(item, playFields),
      recentGrids,
      accessibility: access,
      favourites,
    });
  const profile = value.profile;
  return (
    fields(value, {
      favourites,
      profile: (item) =>
        fields(item, {
          ...playFields,
          id,
          name: (name) =>
            typeof name === "string" &&
            name.trim() === name &&
            name.length > 0 &&
            name.length <= 40 &&
            name.toLowerCase() !== "guest",
          avatar: inList(avatars),
          age: inList(ageBands),
          look,
          permissions,
          recentGrids,
          accessibility: access,
        }),
    }) &&
    record(profile) &&
    profile.id === player &&
    typeof profile.name === "string" &&
    inList(avatars)(profile.avatar)
  );
}

const finite = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value);
const studioFields = {
  filter: inList(["All", "Edges", "Middle"]),
  felt: inList(["Sand", "Sage", "Mist", "Tan", "Slate", "Night"]),
  boardZoom: finite,
  trayZoom: finite,
  trayWidth: finite,
  x: finite,
  y: finite,
  fit: boolean,
  workOpen: boolean,
  referenceOpen: boolean,
  trayPage: integer,
  trayScroll: finite,
  navigator: (value: unknown) =>
    fields(value, {
      mode: inList(navigatorModes),
      open: boolean,
      tall: boolean,
      width: finite,
      x: finite,
      y: finite,
    }),
  focus: (value: unknown) =>
    fields(value, {
      active: boolean,
      hideToolbar: boolean,
      hideTray: boolean,
      keepNavigator: boolean,
      dimFelt: boolean,
      hideProgress: boolean,
    }),
};

function board(value: unknown): value is Snapshot {
  return (
    record(value) &&
    validSnapshot(value) &&
    (value.sound === undefined || boolean(value.sound)) &&
    (value.studio === undefined || fields(value.studio, studioFields)) &&
    (value.activity === undefined ||
      Boolean(readPlayActivity(value.activity))) &&
    (value.history === undefined ||
      Boolean(readAttemptHistory(value, value.history)))
  );
}

function image(value: unknown, types: string[]) {
  if (typeof value !== "string") throw new Error();
  const match =
    /^data:(image\/(?:jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match || !types.includes(match[1])) throw new Error();
  const bytes = Uint8Array.from(atob(match[2]), (char) => char.charCodeAt(0));
  const jpeg = match[1] === "image/jpeg";
  if (
    jpeg
      ? bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255
      : String.fromCharCode(...bytes.slice(0, 4)) !== "RIFF" ||
        String.fromCharCode(...bytes.slice(8, 12)) !== "WEBP"
  )
    throw new Error();
  return { type: match[1], bytes: bytes.buffer };
}

function photo(
  data: Record<string, unknown>,
  player: Owner,
  key: string,
): StoredPhoto {
  if (
    !isPhotoId(key) ||
    !Array.isArray(data.thumbnails) ||
    data.thumbnails.length !== 2 ||
    !inList(["family", "personal"])(data.visibility) ||
    !integer(data.number) ||
    data.number === 0 ||
    (data.createdAt !== undefined && !integer(data.createdAt))
  )
    throw new Error();
  const stored = {
    id: key,
    owner: player,
    crop: data.crop,
    source: data.source,
    turns: data.turns,
    grid: data.grid,
    number: data.number,
    visibility: data.visibility,
    createdAt: data.createdAt,
    master: image(data.master, ["image/jpeg"]),
    thumbnails: data.thumbnails.map((item) =>
      image(item, ["image/jpeg", "image/webp"]),
    ),
    original:
      data.original === undefined
        ? undefined
        : image(data.original, ["image/jpeg"]),
  } as StoredPhoto;
  if (!readPhotoPuzzles([stored]).length) throw new Error();
  return stored;
}

function entry(raw: unknown, scope: Scope): ImportEntry | undefined {
  if (!record(raw)) return;
  const { kind, owner: player, id: key, data, checksum } = raw;
  if (
    !owner(player) ||
    !(key === null || id(key)) ||
    !record(data) ||
    checksum !== backupChecksum([kind, player, key, data])
  )
    return;
  const selected = scope.kind === "everything" || scope.player === player;
  switch (kind) {
    case "device":
      if (
        scope.kind === "everything" &&
        player === null &&
        key === null &&
        owner(data.active)
      )
        return { kind, owner: player, id: key, data: { active: data.active } };
      break;
    case "player":
      if (selected && key === null && validPlayer(data, player))
        return { kind, owner: player, id: key, data };
      break;
    case "attempt": {
      const { current, previous, created, touched, onTable } = data;
      if (
        selected &&
        key !== null &&
        board(current) &&
        current.id === key &&
        (previous === null ||
          (board(previous) &&
            previous.id === key &&
            previous.artwork === current.artwork)) &&
        (created === undefined || integer(created)) &&
        (touched === undefined || integer(touched)) &&
        typeof onTable === "boolean"
      )
        return {
          kind,
          owner: player,
          id: key,
          data: {
            current,
            previous,
            created: typeof created === "number" ? created : undefined,
            touched: typeof touched === "number" ? touched : undefined,
            onTable,
          },
        };
      break;
    }
    case "completion":
      if (
        selected &&
        key !== null &&
        validCompletion(key, data) &&
        artwork(data.artwork) &&
        (!isOmittedPhotoId(data.artwork) || data.photoDeleted === true) &&
        (data.photoDeleted === undefined ||
          (data.photoDeleted === true &&
            (isPhotoId(data.artwork) || isOmittedPhotoId(data.artwork)))) &&
        (data.engineVersion !== seededEngineVersion ||
          data.artworkVersion === data.artwork) &&
        (data.activity === undefined || readPlayActivity(data.activity)) &&
        (data.mode === undefined || inList(tableModes)(data.mode)) &&
        (data.awardOnly === undefined || data.awardOnly === true) &&
        (data.recordsEnabled === undefined || boolean(data.recordsEnabled))
      )
        return { kind, owner: player, id: key, data };
      break;
    case "achievements": {
      const evidence = readAchievementEvidence({ achievements: data });
      if (
        selected &&
        key === null &&
        evidence &&
        evidence.awards.length === (data.awards as unknown[]).length &&
        evidence.collections.length ===
          (data.collections as unknown[]).length &&
        [...evidence.awards, ...evidence.collections].every(
          ([, item]) =>
            (artwork(item.artwork) || item.artwork === "photo-deleted") &&
            (item.date === null || integer(item.date)),
        ) &&
        (data.excludedPhotos === undefined ||
          (Array.isArray(data.excludedPhotos) &&
            evidence.excludedPhotos?.length === data.excludedPhotos.length)) &&
        (data.removedPhotos === undefined ||
          (scope.kind !== "puzzle" && integer(data.removedPhotos)))
      )
        return { kind, owner: player, id: key, data: evidence };
      break;
    }
    case "photo":
      if (
        key !== null &&
        (selected ||
          (player !== null &&
            data.visibility === "family" &&
            data.original === undefined))
      )
        return { kind, owner: player, id: key, data: photo(data, player, key) };
  }
}

function intactEntries(items: ImportEntry[], scope: Scope) {
  const players = new Map(
    items.flatMap((item) =>
      item.kind === "player" ? [[item.owner, item.data.profile] as const] : [],
    ),
  );
  const photos = new Map(
    items.flatMap((item) =>
      item.kind === "photo" &&
      (scope.kind !== "puzzle" || scope.artwork === item.id) &&
      players.get(item.owner)?.permissions?.photoBackups !== "never" &&
      (!item.data.original ||
        (players.has(item.owner) &&
          players.get(item.owner)?.permissions?.keepPhotoOriginals !== false))
        ? [[item.id, item] as const]
        : [],
    ),
  );
  const used = new Set<string>();
  let damaged = 0;
  const valid: ImportEntry[] = [];
  for (let item of items) {
    if (item.kind === "photo") continue;
    if (item.kind === "device") {
      if (item.data.active === null || players.has(item.data.active))
        valid.push(item);
      else damaged++;
      continue;
    }
    if (!players.has(item.owner)) {
      damaged++;
      continue;
    }
    const permitted = (art: string) => {
      if (
        scope.kind === "puzzle" &&
        (scope.artwork === null
          ? !(isOmittedPhotoId(art) || art === "photo-deleted")
          : scope.artwork !== art)
      )
        return false;
      if (!isPhotoId(art)) return true;
      const dependency = photos.get(art);
      return Boolean(
        dependency &&
        (dependency.owner === item.owner ||
          (item.owner !== null &&
            dependency.owner !== null &&
            dependency.data.visibility === "family")) &&
        players.get(item.owner)?.permissions?.photoBackups !== "never",
      );
    };
    const references = mergeArtwork(item);
    if (!references.every(permitted)) {
      damaged++;
      if (item.kind === "player")
        item = {
          ...item,
          data: {
            ...item.data,
            favourites: item.data.favourites.filter(permitted),
          },
        };
      else if (item.kind === "achievements")
        item = {
          ...item,
          data: {
            ...item.data,
            awards: item.data.awards.filter(([, { artwork }]) =>
              permitted(artwork),
            ),
            collections: item.data.collections.filter(([, { artwork }]) =>
              permitted(artwork),
            ),
            excludedPhotos: item.data.excludedPhotos?.filter(permitted),
          },
        };
      else continue;
    }
    mergeArtwork(item)
      .filter(isPhotoId)
      .forEach((art) => used.add(art));
    valid.push(item);
  }
  for (const item of items) {
    if (item.kind !== "photo") continue;
    if (
      photos.has(item.id) &&
      (used.has(item.id) ||
        players.has(item.owner) ||
        (scope.kind === "everything" && item.data.visibility === "family"))
    )
      valid.push(item);
    else damaged++;
  }
  return { items: valid, damaged };
}

function readScope(value: unknown): Scope | undefined {
  if (!record(value)) return;
  if (value.kind === "everything" && Object.keys(value).length === 1)
    return { kind: value.kind };
  if (!owner(value.player)) return;
  if (value.kind === "player" && Object.keys(value).length === 2)
    return { kind: value.kind, player: value.player };
  if (
    value.kind === "puzzle" &&
    Object.keys(value).length === 3 &&
    (value.artwork === null || artwork(value.artwork))
  )
    return { kind: value.kind, player: value.player, artwork: value.artwork };
}

export async function inspectBackup(file: Blob) {
  const raw: unknown = JSON.parse(await file.text());
  if (!record(raw) || raw.format !== "pieceglade-backup")
    throw new Error("Choose a Pieceglade backup file.");
  if (raw.version !== 1) throw new Error("This backup version is unsupported.");
  const scope = readScope(raw.scope);
  if (
    !scope ||
    typeof raw.createdAt !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(raw.createdAt) ||
    !Number.isFinite(Date.parse(raw.createdAt)) ||
    !Array.isArray(raw.entries)
  )
    throw new Error("This backup’s contents could not be read.");
  const { format, version, createdAt } = raw;
  const envelopeIntact =
    raw.checksum ===
    backupChecksum([
      { format, version, createdAt, scope: raw.scope },
      raw.entries.map((item) => (record(item) ? item.checksum : null)),
    ]);
  const parsed = raw.entries.flatMap((item) => {
    try {
      const checked = entry(item, scope);
      return checked ? [checked] : [];
    } catch {
      return [];
    }
  });
  const key = (item: ImportEntry) =>
    JSON.stringify([item.kind, item.id ?? item.owner]);
  const counts = new Map<string, number>();
  for (const item of parsed)
    counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  const unique = parsed.filter((item) => counts.get(key(item)) === 1);
  const { items, damaged } = intactEntries(unique, scope);
  return {
    items,
    scope,
    createdAt,
    damaged: raw.entries.length - unique.length + damaged,
    envelopeIntact,
  };
}

export function selectedBackupEntries(
  backup: Awaited<ReturnType<typeof inspectBackup>>,
  selected: ImportEntry[],
) {
  return intactEntries(selected, backup.scope).items;
}
