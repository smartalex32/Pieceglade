import {
  boardHeight,
  boardWidth,
  edgePoints,
  pieceBounds,
  pieceEdges,
  units,
  type Point,
  type SeededCut,
} from "./seeded-cut";

function line(path: Path2D, [x, y]: Point) {
  path.lineTo(x / units, y / units);
}

function traceEdge(
  path: Path2D,
  start: Point,
  end: Point,
  depth: number,
  reverse = false,
) {
  if (depth === 0) {
    line(path, reverse ? start : end);
    return;
  }
  const points = edgePoints(start, end, depth);
  if (reverse) points.reverse();
  line(path, points[1]);
  const [a, b, c] = points.slice(2);
  path.bezierCurveTo(
    a[0] / units,
    a[1] / units,
    b[0] / units,
    b[1] / units,
    c[0] / units,
    c[1] / units,
  );
  line(path, points[5]);
}

export function pieceOutline(cut: SeededCut, piece: number) {
  const { left, top, right, bottom } = pieceBounds(cut, piece);
  const a: Point = [left, top];
  const b: Point = [right, top];
  const c: Point = [right, bottom];
  const d: Point = [left, bottom];
  const [north, east, south, west] = pieceEdges(cut, piece);
  const path = new Path2D();
  path.moveTo(left / units, top / units);
  traceEdge(path, a, b, north);
  traceEdge(path, b, c, east);
  traceEdge(path, d, c, -south, true);
  traceEdge(path, a, d, -west, true);
  path.closePath();
  return path;
}

function guides(cut: SeededCut) {
  const path = new Path2D();
  const { columns, rows } = cut.grid;
  for (let row = 1; row < rows; row++) {
    path.moveTo(0, cut.y[row] / units);
    for (let column = 0; column < columns; column++) {
      traceEdge(
        path,
        [cut.x[column], cut.y[row]],
        [cut.x[column + 1], cut.y[row]],
        cut.horizontal[(row - 1) * columns + column],
      );
    }
  }
  for (let column = 1; column < columns; column++) {
    path.moveTo(cut.x[column] / units, 0);
    for (let row = 0; row < rows; row++) {
      traceEdge(
        path,
        [cut.x[column], cut.y[row]],
        [cut.x[column], cut.y[row + 1]],
        cut.vertical[row * (columns - 1) + column - 1],
      );
    }
  }
  return path;
}

function drawArt(ctx: CanvasRenderingContext2D, image: HTMLImageElement) {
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

function paintingAccess(canvas: HTMLCanvasElement) {
  const table = canvas.closest(".table");
  return {
    highContrast: table?.hasAttribute("data-table-contrast") ?? false,
    thickOutlines: table?.hasAttribute("data-table-thick-outlines") ?? false,
  };
}

function strokePieceOutline(ctx: CanvasRenderingContext2D, path: Path2D) {
  const access = paintingAccess(ctx.canvas);
  ctx.lineWidth = access.thickOutlines ? 7 : 3;
  ctx.strokeStyle = access.highContrast ? "#141414" : "#283048";
  ctx.stroke(path);
  if (access.highContrast) {
    ctx.lineWidth = access.thickOutlines ? 3 : 1;
    ctx.strokeStyle = "#fff";
    ctx.stroke(path);
  }
}

export function paintBoard(
  canvas: HTMLCanvasElement,
  cut: SeededCut,
  image: HTMLImageElement,
  placed?: ReadonlySet<number>,
  lineWidth = 1.8,
) {
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, boardWidth, boardHeight);
  ctx.globalAlpha = placed ? 0.23 : 1;
  drawArt(ctx, image);
  ctx.globalAlpha = 1;
  placed?.forEach((piece) => fillPiece(ctx, image, pieceOutline(cut, piece)));
  const lines = guides(cut);
  const access = paintingAccess(canvas);
  const width = access.thickOutlines
    ? Math.max(7, lineWidth)
    : access.highContrast
      ? Math.max(4, lineWidth)
      : lineWidth;
  ctx.lineWidth = width;
  ctx.strokeStyle = access.highContrast
    ? "#141414"
    : placed
      ? "#405460"
      : "#232a42b0";
  ctx.stroke(lines);
  if (!placed || access.highContrast) {
    ctx.lineWidth = width * (access.highContrast ? 0.4 : 0.45);
    ctx.strokeStyle = "#fff";
    ctx.stroke(lines);
  }
}

export function paintPiece(
  canvas: HTMLCanvasElement,
  cut: SeededCut,
  image: HTMLImageElement,
  piece: number,
) {
  const ctx = canvas.getContext("2d")!;
  const { left, top, right, bottom } = pieceBounds(cut, piece);
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.translate(-(left + right) / (2 * units), -(top + bottom) / (2 * units));
  const path = pieceOutline(cut, piece);
  fillPiece(ctx, image, path);
  strokePieceOutline(ctx, path);
  ctx.restore();
}
