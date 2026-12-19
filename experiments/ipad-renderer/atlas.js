import {
  CanvasSource,
  Rectangle,
  RenderTexture,
  Sprite,
  Texture,
} from "pixi.js";

export const BOARD = { width: 1200, height: 900, columns: 80, rows: 50 };
export const PIECE = {
  width: BOARD.width / BOARD.columns,
  height: BOARD.height / BOARD.rows,
};
export const TILE_SIZE = 2048;
export const TILE_COUNT = 16;
export const ATLAS_BYTES = TILE_COUNT * TILE_SIZE ** 2 * 4;

const PER_TILE = 250;
const SLOT_WIDTH = 100;
const SLOT_HEIGHT = 112;
export const PIXELS_PER_UNIT = 4;
const insetX = (SLOT_WIDTH / PIXELS_PER_UNIT - PIECE.width) / 2;
const insetY = (SLOT_HEIGHT / PIXELS_PER_UNIT - PIECE.height) / 2;

function canvasContext(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext("2d");
}

function artwork() {
  const ctx = canvasContext(4800, 3600);
  ctx.scale(4, 4);
  const sky = ctx.createLinearGradient(0, 0, 0, 680);
  sky.addColorStop(0, "#16495b");
  sky.addColorStop(1, "#fbc488");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, BOARD.width, BOARD.height);
  ctx.fillStyle = "#ffe4ac";
  ctx.beginPath();
  ctx.arc(886, 237, 87, 0, Math.PI * 2);
  ctx.fill();
  const hills = [
    "#be807b",
    "#8f6574",
    "#5e5971",
    "#3a5562",
    "#294b50",
    "#173a3b",
  ];
  hills.forEach((color, layer) => {
    ctx.beginPath();
    ctx.moveTo(0, BOARD.height);
    for (let x = 0; x <= BOARD.width; x += 3) {
      const y =
        370 +
        layer * 80 +
        65 * Math.sin(x / (91 + layer * 11) + layer * 1.8) +
        39 * Math.cos(x / 67 + layer * 2);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(BOARD.width, BOARD.height);
    ctx.fillStyle = color;
    ctx.fill();
  });

  // Texture detail to sample when close to the pieces.
  let seed = 2026;
  for (let index = 0; index < 27000; index++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const x = (seed % 4800) / 4;
    const y = ((seed >>> 12) % 3600) / 4;
    ctx.fillStyle = index % 2 ? "#ffe2b523" : "#173a3b33";
    ctx.fillRect(x, y, 0.7 + (index % 6) / 3, 0.6);
  }
  return ctx.canvas;
}

function polarity(col, row) {
  const hash = Math.imul(col + 1, 73856093) ^ Math.imul(row + 1, 19349663);
  return (hash >>> 4) & 1 ? 1 : -1;
}

function edge(path, x, y, dx, dy, sign) {
  if (sign) {
    const length = Math.hypot(dx, dy);
    const depth = PIECE.width * 0.26 * sign;
    const nx = (dy / length) * depth;
    const ny = (-dx / length) * depth;
    const at = (t, d) => [x + dx * t + nx * d, y + dy * t + ny * d];
    path.lineTo(...at(0.36, 0));
    path.bezierCurveTo(...at(0.52, 0), ...at(0.28, 1), ...at(0.5, 1));
    path.bezierCurveTo(...at(0.72, 1), ...at(0.48, 0), ...at(0.64, 0));
  }
  path.lineTo(x + dx, y + dy);
}

function piecePath(col, row) {
  const { width, height } = PIECE;
  const path = new Path2D();
  path.moveTo(0, 0);
  edge(path, 0, 0, width, 0, row && -polarity(col, row - 1));
  edge(
    path,
    width,
    0,
    0,
    height,
    col < BOARD.columns - 1 && polarity(col, row),
  );
  edge(
    path,
    width,
    height,
    -width,
    0,
    row < BOARD.rows - 1 && polarity(col, row),
  );
  edge(path, 0, height, 0, -height, col && -polarity(col - 1, row));
  path.closePath();
  return path;
}

export async function makeAtlas(renderer, progress) {
  const art = artwork();
  const swatches = canvasContext(BOARD.columns, BOARD.rows);
  swatches.drawImage(art, 0, 0, BOARD.columns, BOARD.rows);
  const colors = swatches.getImageData(0, 0, BOARD.columns, BOARD.rows).data;
  const staging = canvasContext(TILE_SIZE, TILE_SIZE);
  const source = new CanvasSource({
    resource: staging.canvas,
    autoGarbageCollect: false,
  });
  const upload = new Sprite(new Texture({ source }));
  const pieces = [];

  for (let page = 0; page < TILE_COUNT; page++) {
    progress(page + 1);
    await new Promise(requestAnimationFrame);
    const tile = RenderTexture.create({ width: TILE_SIZE, height: TILE_SIZE });
    tile.source.autoGarbageCollect = false;
    staging.clearRect(0, 0, TILE_SIZE, TILE_SIZE);

    for (let slot = 0; slot < PER_TILE; slot++) {
      const id = page * PER_TILE + slot;
      const col = id % BOARD.columns;
      const row = Math.floor(id / BOARD.columns);
      const x = (slot % 20) * SLOT_WIDTH;
      const y = Math.floor(slot / 20) * SLOT_HEIGHT;
      const path = piecePath(col, row);

      staging.save();
      staging.translate(
        x + insetX * PIXELS_PER_UNIT,
        y + insetY * PIXELS_PER_UNIT,
      );
      staging.scale(PIXELS_PER_UNIT, PIXELS_PER_UNIT);
      staging.save();
      staging.clip(path);
      staging.drawImage(
        art,
        -col * PIECE.width,
        -row * PIECE.height,
        BOARD.width,
        BOARD.height,
      );
      staging.restore();
      staging.strokeStyle = "#162729cc";
      staging.lineWidth = 0.45;
      staging.stroke(path);
      staging.restore();

      const [r, g, b] = colors.subarray(id * 4, id * 4 + 3);
      pieces.push({
        texture: new Texture({
          source: tile.source,
          frame: new Rectangle(x, y, SLOT_WIDTH, SLOT_HEIGHT),
        }),
        path,
        tint: (r << 16) | (g << 8) | b,
      });
    }
    source.update();
    renderer.render({ container: upload, target: tile });
    const error = renderer.gl.getError();
    if (error !== renderer.gl.NO_ERROR)
      throw new Error(`Atlas tile ${page + 1} failed (WebGL error ${error}).`);
  }

  upload.destroy({ texture: true, textureSource: true });
  staging.canvas.width = staging.canvas.height = art.width = art.height = 1;
  return { pieces, insetX, insetY };
}
