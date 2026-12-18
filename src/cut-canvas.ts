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
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = placed ? "#405460" : "#232a42b0";
  ctx.stroke(lines);
  if (!placed) {
    ctx.lineWidth = lineWidth * 0.45;
    ctx.strokeStyle = "#fff";
    ctx.stroke(lines);
  }
}

export function paintPiece(
  canvas: HTMLCanvasElement,
  cut: SeededCut,
  image: HTMLImageElement,
  piece: number,
  rotation = 0,
) {
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  paintPieceAt(
    ctx,
    cut,
    image,
    piece,
    canvas.width / 2,
    canvas.height / 2,
    rotation,
  );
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
  ctx.lineWidth = selected ? 5 : 3;
  ctx.strokeStyle = selected ? "#0c6056" : "#283048";
  ctx.stroke(path);
  ctx.restore();
}
