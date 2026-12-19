// Audit-only data for a future Playwright fixture at the IndexedDB guest store.
import type { Profile } from "../../src/guest-save";
import { hashText } from "../../src/seeded-cut";

const profiles = [
  { name: "Aleksandra Marianna Wiśniewska-Kowalczyk", avatar: "Dinosaur" },
  { name: "Christopher Alexander Montgomery III", avatar: "Rocket" },
  { name: "Ame\u0301lie", avatar: "Rabbit" },
  { name: "👩🏽‍💻 Priya", avatar: "Fox" },
  { name: "王秀英", avatar: "Turtle" },
  { name: "نور الهدى عبد الرحمن", avatar: "Butterfly" },
  { name: "Đặng Thị Ngọc Hân", avatar: "Dinosaur" },
  { name: "J", avatar: "Rabbit" },
] satisfies Omit<Profile, "id">[];

const day = 86_400_000;
export const auditTime = Date.parse("2026-12-18T18:00:00Z");

function pair(index: number) {
  const artwork = "dino-valley-1";
  const grid = "2x2";
  const engineVersion = 1;
  const id = `break-ui-board-${index}`;
  const order = [2, 0, 3, 1];
  const placed = index % 2 ? [0] : [];
  const checksum = hashText(
    JSON.stringify([id, artwork, grid, engineVersion, placed, order]),
  ).toString(16);
  return {
    current: { id, artwork, grid, engineVersion, placed, order, checksum },
    previous: null,
    ...(index === 11
      ? {}
      : { touched: auditTime - (index < 12 ? index : 90 + index) * day }),
  };
}

export function breakUiEntries(
  kind: "demo" | "worst" | "empty" | "singleton",
): [string, unknown][] {
  const selection =
    kind === "worst"
      ? profiles
      : kind === "demo"
        ? [{ name: "Mia", avatar: "Rabbit" }]
        : kind === "singleton"
          ? profiles.slice(-1)
          : [];
  const roster = selection.map((profile, i) => ({
    ...profile,
    id: `break-ui-player-${i}`,
  }));
  const active = roster[0]?.id ?? null;
  const entries: [string, unknown][] = [
    ["players", { schema: 1, profiles: roster, active }],
  ];
  if (active !== null) {
    entries.push([`table:${active}`, { schema: 1, revision: 1, ...pair(0) }]);
    if (kind === "worst") {
      entries.push([
        `attempts:table:${active}`,
        { schema: 1, pairs: Array.from({ length: 59 }, (_, i) => pair(i + 1)) },
      ]);
    }
  }
  return entries;
}
