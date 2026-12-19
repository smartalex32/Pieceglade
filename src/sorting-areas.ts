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
  const names = new Set<string>();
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
    if (!validAreaBounds(area.bounds)) return false;
    const name = area.name.toLowerCase();
    if (names.has(name)) return false;
    names.add(name);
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

export function validAreaBounds({ x, y, width, height }: BoardRect) {
  return (
    [x, y, width, height].every(Number.isFinite) &&
    x >= -boardWidth &&
    y >= -boardHeight &&
    width > 0 &&
    height > 0 &&
    x + width <= 2 * boardWidth &&
    y + height <= 2 * boardHeight
  );
}

export function enclosingArea(a: BoardRect, b: BoardRect): BoardRect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

export function overlap(a: BoardRect, b: BoardRect) {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}
