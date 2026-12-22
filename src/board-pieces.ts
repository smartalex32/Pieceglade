import {
  groupPaths,
  paintPieceAt,
  paintingAccess,
  pieceOutline,
  pieceStrokeScale,
} from "./cut-canvas";
import type { GroupPoint, PieceGroup } from "./piece-groups";
import { boardHeight, boardWidth, units, type SeededCut } from "./seeded-cut";
import { hitPadding, type TablePoint } from "./table-gesture";
import type { createTableGroups } from "./table-groups";

export function boardPieces(
  canvas: HTMLCanvasElement,
  cut: SeededCut,
  image: HTMLImageElement,
  groups: ReturnType<typeof createTableGroups>,
  visiblePiece?: (piece: number) => boolean,
) {
  const ctx = canvas.getContext("2d")!;
  const lineScale = pieceStrokeScale(cut);
  const paths = new Map<number, Path2D>();
  const outlines = new WeakMap<PieceGroup, ReturnType<typeof groupPaths>>();
  let carried: PieceGroup | undefined;
  let extracted: number | undefined;
  let visible: {
    group: PieceGroup;
    piece: number;
    x: number;
    y: number;
    path: Path2D;
  }[] = [];

  function paint(selected: number | undefined) {
    if (!image.complete || !image.naturalWidth) return;
    const active = selected === undefined ? undefined : groups.group(selected);
    visible = groups
      .staged()
      .filter((group) => visiblePiece?.(group.members[0]) ?? true)
      .flatMap((group) =>
        Array.from(groups.positions(group), ([piece, [x, y]]) => {
          let path = paths.get(piece);
          if (!path) {
            path = pieceOutline(cut, piece);
            paths.set(piece, path);
          }
          return { group, piece, x: x / units, y: y / units, path };
        }),
      );
    ctx.save();
    ctx.scale(canvas.width / boardWidth, canvas.height / boardHeight);
    ctx.clearRect(0, 0, boardWidth, boardHeight);
    for (const { group, piece, x, y, path } of visible) {
      if (group === carried && extracted !== undefined) {
        if (piece !== extracted)
          paintGroup(ctx, { ...group, members: [piece] }, x, y, false, path);
        continue;
      }
      if (group === carried || piece !== group.members[0]) continue;
      paintGroup(ctx, group, x, y, group === active, path);
    }
    ctx.restore();
  }

  function paintGroup(
    context: CanvasRenderingContext2D,
    group: PieceGroup,
    x: number,
    y: number,
    selected: boolean,
    path?: Path2D,
  ) {
    let shapes = outlines.get(group);
    if (!shapes && group.members.length > 1) {
      shapes = groupPaths(cut, group.members);
      outlines.set(group, shapes);
    }
    paintPieceAt(
      context,
      cut,
      image,
      group.members[0],
      x,
      y,
      group.rotation,
      selected,
      shapes?.fill ?? path,
      shapes?.outline,
      false,
      lineScale,
      paintingAccess(canvas),
    );
  }

  function hit([x, y]: GroupPoint) {
    let padded: number | undefined;
    ctx.save();
    ctx.lineWidth =
      (2 * hitPadding * boardWidth) / canvas.getBoundingClientRect().width;
    for (let index = visible.length - 1; index >= 0; index--) {
      const { group, piece, x: px, y: py, path } = visible[index];
      const dx = x / units - px;
      const dy = y / units - py;
      const [cx, cy] = groups.center(piece).map((value) => value / units);
      const angle = (-group.rotation * Math.PI) / 2;
      const localX = cx + Math.cos(angle) * dx - Math.sin(angle) * dy;
      const localY = cy + Math.sin(angle) * dx + Math.cos(angle) * dy;
      if (ctx.isPointInPath(path, localX, localY)) {
        ctx.restore();
        return piece;
      }
      if (padded === undefined && ctx.isPointInStroke(path, localX, localY))
        padded = piece;
    }
    ctx.restore();
    return padded;
  }

  function lift(
    piece: number,
    selected: number | undefined,
    boardScale?: number,
    extract = false,
  ) {
    const original =
      boardScale === undefined
        ? groups.group(piece)!
        : groups.placedGroup(piece);
    const group = extract
      ? {
          ...original,
          members: [piece],
          position: groups.position(original, piece),
        }
      : original;
    const [cx, cy] = groups
      .position(group, piece)
      .map((value) => value / units);
    const pieces = Array.from(
      groups.positions(group),
      ([, position]) => position,
    );
    const margin = Math.max(
      boardWidth / cut.grid.columns,
      boardHeight / cut.grid.rows,
    );
    const left = Math.floor(
      Math.min(...pieces.map((item) => item[0] / units)) - margin,
    );
    const top = Math.floor(
      Math.min(...pieces.map((item) => item[1] / units)) - margin,
    );
    const proxy = document.createElement("canvas");
    proxy.width =
      Math.ceil(Math.max(...pieces.map((item) => item[0] / units)) + margin) -
      left;
    proxy.height =
      Math.ceil(Math.max(...pieces.map((item) => item[1] / units)) + margin) -
      top;
    proxy.style.width = `${proxy.width * (boardScale ?? canvas.getBoundingClientRect().width / boardWidth)}px`;
    proxy.style.transform = `translate(${(-100 * (cx - left)) / proxy.width}%, ${(-100 * (cy - top)) / proxy.height}%)`;
    // The CSS dimensions and drag anchor stay in board coordinates.
    const scale = Math.min(
      canvas.width / boardWidth,
      2400 / Math.max(proxy.width, proxy.height),
    );
    proxy.width = Math.ceil(proxy.width * scale);
    proxy.height = Math.ceil(proxy.height * scale);
    const context = proxy.getContext("2d")!;
    context.scale(scale, scale);
    const [x, y] = groups.position(group, group.members[0]);
    paintGroup(context, group, x / units - left, y / units - top, true);
    if (boardScale === undefined) {
      carried = original;
      extracted = extract ? piece : undefined;
      paint(selected);
    }
    return {
      canvas: proxy,
      restore() {
        if (boardScale !== undefined) return;
        carried = undefined;
        extracted = undefined;
        paint(selected);
      },
    };
  }

  return { paint, hit, lift };
}
