import { boardHeight, boardWidth } from "./seeded-cut";

export const navigatorModes = ["Picture", "Progress", "Workspace"] as const;
export type NavigatorState = {
  mode: (typeof navigatorModes)[number];
  open: boolean;
  tall: boolean;
  width: number;
  x: number;
  y: number;
};

export function navigatorState(saved?: Partial<NavigatorState>, open = false) {
  const number = (
    value: number | undefined,
    fallback: number,
    max: number,
    min = 0,
  ) =>
    typeof value === "number" && Number.isFinite(value)
      ? Math.max(min, Math.min(max, value))
      : fallback;
  return {
    mode: navigatorModes.find((mode) => mode === saved?.mode) ?? "Picture",
    open: typeof saved?.open === "boolean" ? saved.open : open,
    tall: saved?.tall === true,
    // Default to a compact card over the board's lower corner, clear of the tray.
    width: number(saved?.width, 240, 360, 200),
    x: number(saved?.x, 0, 1),
    y: number(saved?.y, 1, 1),
  } satisfies NavigatorState;
}

export type BoardRect = { x: number; y: number; width: number; height: number };

export function cameraRect(zoom: number, x: number, y: number): BoardRect {
  return {
    x: boardWidth * (0.5 - (0.5 + x) / zoom),
    y: boardHeight * (0.5 - (0.5 + y) / zoom),
    width: boardWidth / zoom,
    height: boardHeight / zoom,
  };
}
