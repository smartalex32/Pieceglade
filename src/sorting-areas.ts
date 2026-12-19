import type { BoardRect } from "./navigator-state";
import type { GroupPoint } from "./piece-groups";
import { boardHeight, boardWidth, units } from "./seeded-cut";

export const areaBands = {
  Sand: "#d8af65",
  Coral: "#ef947e",
  Blue: "#83bedc",
  Green: "#a0bf7e",
  Lavender: "#bfa6df",
} as const;

export type SortingArea = Readonly<{
  name: string;
  band: keyof typeof areaBands;
  bounds: BoardRect;
  collapsed: boolean;
  anchors: readonly number[];
}>;

export function validSortingAreas(
  value: unknown,
  count: number,
): value is readonly SortingArea[] {
  if (!Array.isArray(value) || value.length > count) return false;
  const assigned = new Set<number>();
  for (const area of value) {
    if (
      !area ||
      typeof area !== "object" ||
      Object.keys(area).length !== 5 ||
      typeof area.name !== "string" ||
      !area.name.trim() ||
      area.name !== area.name.trim() ||
      area.name.length > 48 ||
      typeof area.band !== "string" ||
      !Object.hasOwn(areaBands, area.band) ||
      typeof area.collapsed !== "boolean" ||
      !Array.isArray(area.anchors) ||
      area.anchors.length > count
    )
      return false;
    if (
      !area.bounds ||
      typeof area.bounds !== "object" ||
      Object.keys(area.bounds).length !== 4
    )
      return false;
    const { x, y, width, height } = area.bounds;
    if (
      ![x, y, width, height].every(Number.isFinite) ||
      x < -boardWidth ||
      y < -boardHeight ||
      width <= 0 ||
      height <= 0 ||
      x + width > 2 * boardWidth ||
      y + height > 2 * boardHeight
    )
      return false;
    for (const anchor of area.anchors) {
      if (
        !Number.isInteger(anchor) ||
        anchor < 0 ||
        anchor >= count ||
        assigned.has(anchor)
      )
        return false;
      assigned.add(anchor);
    }
  }
  return true;
}

export function areaContains(area: SortingArea, [gx, gy]: GroupPoint) {
  const { x, y, width, height } = area.bounds;
  return (
    gx / units >= x &&
    gx / units <= x + width &&
    gy / units >= y &&
    gy / units <= y + height
  );
}
