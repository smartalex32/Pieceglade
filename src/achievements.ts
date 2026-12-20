import { completionComparison } from "./completion-comparisons";
import type { Completion } from "./completions";
import type { PhotoPuzzle } from "./photo-puzzles";
import { findGrid, tableModes } from "./puzzle-grids";

type Tier = { metric: string; target: number; requirement: string };
const number = (value: number) => value.toLocaleString();
const tiers = (
  metric: string,
  targets: number[],
  unit: string,
  singular = unit,
): Tier[] =>
  targets.map((target) => ({
    metric,
    target,
    requirement: `${number(target)} ${target === 1 ? singular : unit}`,
  }));
const every = (start: number, step: number, available: number) =>
  Array.from(
    { length: Math.max(0, Math.floor((available - start) / step) + 1) },
    (_, index) => start + index * step,
  );

type Kind = "art" | "landscape" | "architecture" | "geography";
const travelKinds = ["landscape", "architecture", "geography"] as const;
export type AchievementCatalogue = readonly {
  id: string;
  pictures: readonly { id: string }[];
  kind?: Kind;
}[];

type Evidence = { id: string; artwork: string; date: number | null };
export type AchievementEvidence = {
  removedPhotos?: number;
  excludedPhotos?: string[];
  awards: [string, Evidence][];
  collections: [string, Evidence & { kind?: Kind }][];
};
type PhotoEvidence = Pick<PhotoPuzzle, "id" | "createdAt">;

function families(
  library: AchievementCatalogue,
  credited: AchievementEvidence["collections"],
) {
  const available = new Map(library.map(({ id, kind }) => [id, kind]));
  for (const [id, { kind }] of credited) available.set(id, kind);
  const art = [...available.values()].filter((kind) => kind === "art").length;
  const travel = [...available.values()].filter(
    (kind) => kind && kind !== "art",
  ).length;
  return [
    {
      id: "mastery",
      name: "Piece Mastery",
      tiers: tiers(
        "largest",
        [24, 108, 300, 500, 1000, 2000, 4000],
        "pieces in one finish",
      ),
    },
    {
      id: "lifetime",
      name: "Lifetime Pieces",
      tiers: tiers(
        "pieces",
        [500, 5000, 25000, 100000, 250000, 1000000],
        "pieces across all finishes",
      ),
    },
    {
      id: "collector",
      name: "Puzzle Collector",
      tiers: tiers(
        "finishes",
        [1, 10, 25, 50, 100, 250, 500],
        "completed attempts",
        "completed attempt",
      ),
    },
    {
      id: "explorer",
      name: "Collection Explorer",
      tiers: tiers(
        "collections",
        [1, 3, 6, 12, ...every(18, 6, available.size)],
        "complete collections",
        "complete collection",
      ),
    },
    {
      id: "rotation",
      name: "Rotation Master",
      tiers: tiers(
        "turning",
        [48, 300, 1000, 4000],
        "pieces in one finish with turning on",
      ),
    },
    {
      id: "traditional",
      name: "Traditionalist",
      tiers: tiers(
        "unassisted",
        [108, 500, 1000, 2000, 4000],
        "pieces in one unassisted finish",
      ),
    },
    {
      id: "photo",
      name: "Photographer",
      tiers: [1, 5, 20].flatMap((target) => [
        ...tiers("made", [target], "photo puzzles made"),
        ...tiers("photos", [target], "different photo puzzles finished"),
      ]),
    },
    {
      id: "art",
      name: "Art Connoisseur",
      tiers: [
        ...tiers("artPictures", [3], "different fine art pictures finished"),
        ...tiers(
          "artCollections",
          [1, 3, ...every(6, 3, art)],
          "complete fine art collections",
          "complete fine art collection",
        ),
      ],
    },
    {
      id: "travel",
      name: "World Traveler",
      tiers: [
        ...tiers(
          "travelPictures",
          [3],
          "different landscape, architecture or geography pictures finished",
        ),
        ...tiers(
          "travelCollections",
          [1],
          "complete collection in landscape, architecture or geography",
        ),
        {
          metric: "travelKinds",
          target: 3,
          requirement:
            "One complete collection of each kind: landscape, architecture and geography",
        },
        ...tiers(
          "travelCollections",
          every(6, 3, travel),
          "complete collections in landscape, architecture or geography",
        ),
      ],
    },
    {
      id: "persistence",
      name: "Persistence",
      tiers: tiers(
        "sessions",
        [1, 5, 15],
        "finishes of 1,000+ pieces across at least three sessions each",
        "finish of 1,000+ pieces across at least three sessions",
      ),
    },
    {
      id: "versatility",
      name: "Versatility",
      tiers: tiers(
        "modes",
        [1, 5],
        "finishes in each table mode",
        "finish in each table mode",
      ),
    },
    {
      id: "best",
      name: "Personal Best",
      tiers: tiers(
        "improvements",
        [1, 3, 10],
        "fully timed attempts that improve a personal record",
      ),
    },
  ];
}

export function achievementProgress(
  history: readonly Completion[],
  photos: readonly PhotoEvidence[],
  saved: AchievementEvidence | undefined,
  library: AchievementCatalogue,
  analytics = true,
) {
  const definitions = families(library, saved?.collections ?? []);
  const awards = new Map(saved?.awards);
  const credited = new Map(saved?.collections);
  const counts = new Map<string, number>();
  const pictures = new Set<string>();
  const modeSizes = new Map<string, number>();
  const completedCollections = new Set<string>();
  const completedKinds = new Set<Kind>();
  const byPicture = new Map<string, AchievementCatalogue[number][]>();
  const uniqueFinishes = [
    ...new Map(history.map((row) => [row.attemptId, row])).values(),
  ];
  const finishes = [
    ...uniqueFinishes
      .filter(({ finishedAt }) => finishedAt === null)
      .sort((a, b) => a.attemptId.localeCompare(b.attemptId)),
    ...uniqueFinishes.filter(({ finishedAt }) => finishedAt !== null),
  ];
  const finishIds = new Set(finishes.map(({ attemptId }) => attemptId));
  const creditsByFinish = new Map<
    string,
    [string, Evidence & { kind?: Kind }][]
  >();
  for (const [id, credit] of credited) {
    const credits = creditsByFinish.get(credit.id) ?? [];
    credits.push([id, credit]);
    creditsByFinish.set(credit.id, credits);
  }
  for (const collection of library) {
    for (const { id } of collection.pictures) {
      const memberships = byPicture.get(id) ?? [];
      memberships.push(collection);
      byPicture.set(id, memberships);
    }
  }
  const value = (metric: string) => counts.get(metric) ?? 0;
  const increment = (metric: string, by = 1) =>
    counts.set(metric, value(metric) + by);
  const maximum = (metric: string, pieces: number) =>
    counts.set(metric, Math.max(value(metric), pieces));
  function creditCollection(id: string, evidence: Evidence & { kind?: Kind }) {
    if (completedCollections.has(id)) return;
    completedCollections.add(id);
    credited.set(id, evidence);
    increment("collections");
    if (evidence.kind === "art") increment("artCollections");
    else if (evidence.kind) {
      increment("travelCollections");
      completedKinds.add(evidence.kind);
      counts.set("travelKinds", completedKinds.size);
    }
  }
  function recordAwards(evidence: Evidence, make: boolean) {
    for (const family of definitions) {
      for (const tier of family.tiers) {
        if ((tier.metric === "made") !== make) continue;
        const key = `${family.id}:${tier.metric}:${tier.target}`;
        if (!awards.has(key) && value(tier.metric) >= tier.target)
          awards.set(key, evidence);
      }
    }
  }

  for (const [id, credit] of credited) {
    if (!finishIds.has(credit.id)) creditCollection(id, credit);
  }
  for (const row of finishes) {
    const { attemptId, artwork, pieces, finishedAt, activity } = row;
    const evidence = {
      id: attemptId,
      artwork: row.photoDeleted ? "photo-deleted" : artwork,
      date: finishedAt,
    };
    for (const [id, credit] of creditsByFinish.get(attemptId) ?? [])
      creditCollection(id, credit);
    if (!pictures.has(artwork)) {
      pictures.add(artwork);
      if (/^photo-[a-f0-9]{32}$/.test(artwork)) increment("photos");
      const memberships = byPicture.get(artwork) ?? [];
      if (memberships.some(({ kind }) => kind === "art"))
        increment("artPictures");
      if (memberships.some(({ kind }) => kind && kind !== "art"))
        increment("travelPictures");
      for (const { id, kind, pictures: members } of memberships) {
        if (!credited.has(id) && members.every(({ id }) => pictures.has(id)))
          creditCollection(id, { ...evidence, kind });
      }
    }

    increment("finishes");
    increment("pieces", pieces);
    maximum("largest", pieces);
    if (row.rules.turning) maximum("turning", pieces);
    if (activity?.highestHelp === "Unassisted") maximum("unassisted", pieces);
    if (pieces >= 1000 && (activity?.sessions.length ?? 0) >= 3)
      increment("sessions");
    const mode = row.mode ?? findGrid(row.grid)!.mode;
    modeSizes.set(mode, (modeSizes.get(mode) ?? 0) + 1);
    counts.set(
      "modes",
      Math.min(...tableModes.map((mode) => modeSizes.get(mode) ?? 0)),
    );
    if (
      analytics &&
      row.recordsEnabled !== false &&
      value("improvements") < 10
    ) {
      const comparison = completionComparison(row, finishes, true);
      if (
        comparison?.pictureRecord?.improvementMs ||
        comparison?.comparableRecord?.improvementMs
      )
        increment("improvements");
    }
    recordAwards(evidence, false);
  }

  counts.set("made", saved?.removedPhotos ?? 0);
  const excludedPhotos = new Set(saved?.excludedPhotos);
  for (const photo of new Map(
    photos.map((photo) => [photo.id, photo]),
  ).values()) {
    if (excludedPhotos.has(photo.id)) continue;
    increment("made");
    recordAwards(
      { id: photo.id, artwork: photo.id, date: photo.createdAt ?? null },
      true,
    );
  }

  return {
    newCollectionPictures: library.reduce(
      (count, collection) =>
        count +
        (credited.has(collection.id)
          ? collection.pictures.filter(({ id }) => !pictures.has(id)).length
          : 0),
      0,
    ),
    modeFinishes: tableModes.map(
      (mode) => `${mode} ${modeSizes.get(mode) ?? 0}`,
    ),
    evidence: {
      awards: [...awards],
      collections: [...credited],
      ...(saved?.removedPhotos && { removedPhotos: saved.removedPhotos }),
      ...(excludedPhotos.size && { excludedPhotos: [...excludedPhotos] }),
    },
    families: definitions.map((family) => ({
      ...family,
      tiers: family.tiers.map((tier, index) => ({
        ...tier,
        index: index + 1,
        progress: Math.min(tier.target, value(tier.metric)),
        earned: awards.get(`${family.id}:${tier.metric}:${tier.target}`),
      })),
    })),
  };
}

export function readAchievementEvidence(
  value: unknown,
): AchievementEvidence | undefined {
  const data = (value as { achievements?: AchievementEvidence } | null)
    ?.achievements;
  if (!data || !Array.isArray(data.awards) || !Array.isArray(data.collections))
    return;
  function valid(
    entry: unknown,
  ): entry is [string, Evidence & { kind?: Kind }] {
    if (
      !Array.isArray(entry) ||
      entry.length !== 2 ||
      typeof entry[0] !== "string"
    )
      return false;
    const evidence = entry[1] as (Evidence & { kind?: Kind }) | undefined;
    return Boolean(
      evidence &&
      typeof evidence.id === "string" &&
      typeof evidence.artwork === "string" &&
      (evidence.date === null || Number.isSafeInteger(evidence.date)) &&
      (evidence.kind === undefined ||
        ["art", ...travelKinds].includes(evidence.kind)),
    );
  }
  const awards = data.awards.filter(valid);
  const recordedCollections = data.collections.filter(valid);
  const excludedPhotos = Array.isArray(data.excludedPhotos)
    ? data.excludedPhotos.filter(
        (id) => typeof id === "string" && /^photo-[a-f0-9]{32}$/.test(id),
      )
    : [];
  return {
    awards,
    collections: recordedCollections,
    ...(excludedPhotos.length && { excludedPhotos }),
    ...(Number.isSafeInteger(data.removedPhotos) &&
      data.removedPhotos! > 0 && { removedPhotos: data.removedPhotos }),
  };
}
