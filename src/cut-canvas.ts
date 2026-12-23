import {
  boardHeight,
  boardWidth,
  gridEdge,
  pieceBounds,
  pieceSides,
  units,
  type Segment,
  type SeededCut,
} from "./seeded-cut";

type CutPath = Pick<Path2D, "moveTo" | "lineTo" | "bezierCurveTo">;

function trace(path: CutPath, segments: Segment[]) {
  for (const segment of segments) {
    const values = segment.slice(1).flatMap(([x, y]) => [x / units, y / units]);
    if (segment.length === 2) path.lineTo(values[0], values[1]);
    else
      path.bezierCurveTo(
        ...(values as [number, number, number, number, number, number]),
      );
  }
}

function moveTo(path: CutPath, [[[x, y]]]: Segment[]) {
  path.moveTo(x / units, y / units);
}

export function pieceOutline(cut: SeededCut, piece: number) {
  const sides = pieceSides(cut, piece);
  const path = new Path2D();
  moveTo(path, sides[0]);
  for (const side of sides) trace(path, side);
  path.closePath();
  return path;
}

export function groupPaths(cut: SeededCut, pieces: readonly number[]) {
  const fill = new Path2D();
  const outline = new Path2D();
  const members = new Set(pieces);
  const columns = cut.grid.columns;
  for (const piece of pieces) {
    fill.addPath(pieceOutline(cut, piece));
    const column = piece % columns;
    const neighbours = [
      piece - columns,
      column === columns - 1 ? -1 : piece + 1,
      piece + columns,
      column === 0 ? -1 : piece - 1,
    ];
    pieceSides(cut, piece).forEach((side, index) => {
      if (members.has(neighbours[index])) return;
      moveTo(outline, side);
      trace(outline, side);
    });
  }
  return { fill, outline };
}

function traceGuides(cut: SeededCut, path: CutPath) {
  const { columns, rows } = cut.grid;
  for (let row = 1; row < rows; row++) {
    path.moveTo(0, cut.y[row] / units);
    for (let column = 0; column < columns; column++)
      trace(path, gridEdge(cut, true, row, column));
  }
  for (let column = 1; column < columns; column++) {
    path.moveTo(cut.x[column] / units, 0);
    for (let row = 0; row < rows; row++)
      trace(path, gridEdge(cut, false, column, row));
  }
}

function guidePathData(cut: SeededCut) {
  const commands: string[] = [];
  traceGuides(cut, {
    moveTo: (x, y) => commands.push(`M${x} ${y}`),
    lineTo: (x, y) => commands.push(`L${x} ${y}`),
    bezierCurveTo: (...points) => commands.push(`C${points.join(" ")}`),
  });
  return commands.join("");
}

export function drawArt(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
) {
  const scale = Math.min(
    boardWidth / image.naturalWidth,
    boardHeight / image.naturalHeight,
  );
  const width = image.naturalWidth * scale;
  const height = image.naturalHeight * scale;
  ctx.drawImage(
    image,
    (boardWidth - width) / 2,
    (boardHeight - height) / 2,
    width,
    height,
  );
}

function fillPiece(
  ctx: CanvasRenderingContext2D,
  image: HTMLImageElement,
  path: Path2D,
) {
  ctx.save();
  ctx.clip(path);
  ctx.fillStyle = "#fbf5e8";
  ctx.fillRect(0, 0, boardWidth, boardHeight);
  drawArt(ctx, image);
  ctx.restore();
}

export function paintingAccess(canvas: HTMLCanvasElement) {
  const table = canvas.closest(".table");
  return {
    highContrast: table?.hasAttribute("data-table-contrast") ?? false,
    thickOutlines: table?.hasAttribute("data-table-thick-outlines") ?? false,
  };
}

function strokePieceOutline(
  ctx: CanvasRenderingContext2D,
  path: Path2D,
  selected: boolean,
  lineScale: number,
  access = paintingAccess(ctx.canvas),
) {
  const weight = access.thickOutlines ? 7 : selected ? 5 : 3;
  ctx.lineWidth = accessibleStrokeWidth(weight * lineScale, access);
  ctx.strokeStyle = access.highContrast
    ? "#141414"
    : selected
      ? "#0c6056"
      : "#283048";
  ctx.stroke(path);
  if (access.highContrast) {
    ctx.lineWidth *= (access.thickOutlines ? 3 : 1) / weight;
    ctx.strokeStyle = "#fff";
    ctx.stroke(path);
  }
}

export function strokeWorkshopSelection(
  ctx: CanvasRenderingContext2D,
  outline: Path2D,
) {
  ctx.save();
  ctx.lineWidth = 7;
  ctx.strokeStyle = "#232a45";
  ctx.stroke(outline);
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#ffc93c";
  ctx.setLineDash([8, 5]);
  ctx.stroke(outline);
  ctx.restore();
}

// A stroke must shrink with the edge so it doesn’t fill the socket on small pieces.
export function pieceStrokeScale({ grid }: SeededCut) {
  if (grid.mode !== "Workshop") return 1;
  return Math.min(
    1,
    boardWidth / grid.columns / 120,
    boardHeight / grid.rows / 120,
  );
}

function accessibleStrokeWidth(
  width: number,
  { highContrast, thickOutlines }: ReturnType<typeof paintingAccess>,
) {
  // Keep a visible stroke while leaving the narrowest Workshop sockets open.
  if (thickOutlines) return Math.max(width, 2);
  if (highContrast) return Math.max(width, 1.5);
  return width;
}

export function paintBoard(
  canvas: HTMLCanvasElement,
  cut: SeededCut,
  image: HTMLImageElement,
  placed?: ReadonlySet<number>,
  lineWidth = 1.8,
  help?: {
    ghost: "Off" | "Faint" | "Clear";
    outlines: boolean;
    hint?: number;
    fillHint?: boolean;
    locked?: readonly (readonly number[])[];
    vectorGuides?: SVGSVGElement;
  },
) {
  const ctx = canvas.getContext("2d")!;
  ctx.save();
  ctx.scale(canvas.width / boardWidth, canvas.height / boardHeight);
  ctx.clearRect(0, 0, boardWidth, boardHeight);
  if (help?.ghost !== "Off") {
    ctx.globalAlpha = placed ? 0.23 : 1;
    drawArt(ctx, image);
  }
  ctx.globalAlpha = 1;
  const access = paintingAccess(canvas);
  const lineScale = pieceStrokeScale(cut);
  placed?.forEach((piece) => {
    const path = pieceOutline(cut, piece);
    fillPiece(ctx, image, path);
    if (access.thickOutlines)
      strokePieceOutline(ctx, path, false, lineScale, access);
  });
  for (const members of help?.locked ?? []) {
    ctx.save();
    const { outline } = groupPaths(cut, members);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 7;
    ctx.stroke(outline);
    ctx.strokeStyle = "#272d48";
    ctx.lineWidth = 4;
    ctx.setLineDash([10, 6]);
    ctx.stroke(outline);
    ctx.restore();
  }
  const vector = help?.vectorGuides;
  vector?.toggleAttribute("hidden", help?.outlines === false);
  if (help?.outlines !== false) {
    const width = accessibleStrokeWidth(
      lineScale *
        (access.thickOutlines
          ? Math.max(7, lineWidth)
          : access.highContrast
            ? Math.max(4, lineWidth)
            : lineWidth),
      access,
    );
    const color = access.highContrast
      ? "#141414"
      : placed
        ? "#405460"
        : "#232a42b0";
    const highlight = !placed || access.highContrast;
    const highlightWidth = width * (access.highContrast ? 0.4 : 0.45);
    if (vector) {
      const path = vector.querySelector("defs path")!;
      if (!path.hasAttribute("d")) path.setAttribute("d", guidePathData(cut));
      const [outer, inner] = vector.querySelectorAll("use");
      outer.setAttribute("stroke", color);
      outer.setAttribute("stroke-width", String(width));
      inner.setAttribute(
        "stroke-width",
        String(highlight ? highlightWidth : 0),
      );
    } else {
      const lines = new Path2D();
      traceGuides(cut, lines);
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke(lines);
      if (highlight) {
        ctx.lineWidth = highlightWidth;
        ctx.strokeStyle = "#fff";
        ctx.stroke(lines);
      }
    }
  }

  if (help?.hint !== undefined) {
    const outline = pieceOutline(cut, help.hint);
    ctx.save();
    if (help.fillHint) {
      ctx.fillStyle = "#ffdc7699";
      ctx.fill(outline);
    }
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = help.fillHint ? 13 : 9;
    ctx.stroke(outline);
    ctx.strokeStyle = "#143e33";
    ctx.lineWidth = help.fillHint ? 7 : 5;
    ctx.stroke(outline);
    ctx.restore();
  }
  ctx.restore();
}

export function paintPiece(
  canvas: HTMLCanvasElement,
  cut: SeededCut,
  image: HTMLImageElement,
  piece: number,
  rotation = 0,
  scale = 1,
  lineScale = 1,
) {
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.scale(scale, scale);
  paintPieceAt(
    ctx,
    cut,
    image,
    piece,
    canvas.width / (2 * scale),
    canvas.height / (2 * scale),
    rotation,
    false,
    undefined,
    undefined,
    false,
    lineScale,
  );
  ctx.restore();
}

export function paintPieceAt(
  ctx: CanvasRenderingContext2D,
  cut: SeededCut,
  image: HTMLImageElement,
  piece: number,
  x: number,
  y: number,
  rotation: number,
  selected = false,
  path = pieceOutline(cut, piece),
  outline = path,
  workshopSelected = false,
  lineScale = 1,
  access?: ReturnType<typeof paintingAccess>,
) {
  const { left, top, right, bottom } = pieceBounds(cut, piece);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((rotation * Math.PI) / 2);
  ctx.translate(
    -Math.floor((left + right) / 2) / units,
    -Math.floor((top + bottom) / 2) / units,
  );
  fillPiece(ctx, image, path);
  strokePieceOutline(ctx, outline, selected, lineScale, access);
  if (workshopSelected) strokeWorkshopSelection(ctx, outline);
  ctx.restore();
}
