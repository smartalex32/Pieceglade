import { autoDetectRenderer, Container, Sprite, Texture } from "pixi.js";
import {
  ATLAS_BYTES,
  BOARD,
  makeAtlas,
  PIECE,
  PIXELS_PER_UNIT,
  TILE_COUNT,
  TILE_SIZE,
} from "./atlas.js";
import { createTrace, saveFile } from "./trace.js";

const table = document.querySelector("#table");
const status = document.querySelector("#status");
const frames = document.querySelector("#frames");
const detail = document.querySelector("#detail");
const fitButton = document.querySelector("#fit");
const traceButton = document.querySelector("#trace");
const summaryButton = document.querySelector("#summary");
const downloadButton = document.querySelector("#download");
const trace = createTrace();
const query = new URLSearchParams(location.search);
const resolution = query.get("dpr") === "1" ? 1 : Math.min(devicePixelRatio, 2);
const DISTANT_PIECE_PX = 15;
const SPACING = { x: 27, y: 31 };
const WORKSPACE = {
  width: BOARD.columns * SPACING.x,
  height: BOARD.rows * SPACING.y,
};

if (query.get("detail") === "auto") detail.value = "auto";

async function start() {
  performance.mark("pieceglade-load-start");
  const renderer = await autoDetectRenderer({
    preference: ["webgl"],
    resolution,
    autoDensity: true,
    antialias: false,
    background: "#172421",
  });
  const canvas = renderer.canvas;
  if (!renderer.gl) throw new Error("WebGL renderer unavailable.");
  const maxTextureSize = renderer.gl.getParameter(renderer.gl.MAX_TEXTURE_SIZE);
  if (maxTextureSize < TILE_SIZE)
    throw new Error(`WebGL maximum texture size is ${maxTextureSize}px.`);
  table.append(canvas);
  let failed = false;
  canvas.addEventListener("webglcontextlost", () => {
    failed = true;
    if (trace.active) stopTrace("WebGL context lost");
    status.textContent =
      "WebGL context lost. Export any recorded trace and reload.";
    detail.disabled = fitButton.disabled = traceButton.disabled = true;
  });

  const { pieces, insetX, insetY } = await makeAtlas(renderer, (page) => {
    status.textContent = `Allocating atlas tile ${page} of ${TILE_COUNT}…`;
  });

  const camera = new Container();
  const hitContext = document.createElement("canvas").getContext("2d");
  const slots = pieces.map((_, index) => index);
  let seed = 98;
  for (let i = slots.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  const bySprite = new Map();
  pieces.forEach((piece, index) => {
    const sprite = new Sprite(piece.texture);
    sprite.position.set(
      ((slots[index] % BOARD.columns) + 0.2) * SPACING.x,
      (Math.floor(slots[index] / BOARD.columns) + 0.2) * SPACING.y,
    );
    bySprite.set(sprite, piece);
    camera.addChild(sprite);
  });

  let simplified;
  let fitScale;
  let positioned = false;
  let viewWidth;
  let viewHeight;

  function updateDetail() {
    const next =
      detail.value === "auto" &&
      camera.scale.x * PIECE.width < DISTANT_PIECE_PX;
    if (simplified === next) return;
    simplified = next;
    for (const [sprite, piece] of bySprite) {
      sprite.texture = next ? Texture.WHITE : piece.texture;
      sprite.scale.set(
        next ? PIECE.width : 1 / PIXELS_PER_UNIT,
        next ? PIECE.height : 1 / PIXELS_PER_UNIT,
      );
      sprite.pivot.set(
        next ? 0 : insetX * PIXELS_PER_UNIT,
        next ? 0 : insetY * PIXELS_PER_UNIT,
      );
      sprite.tint = next ? piece.tint : 0xffffff;
    }
  }

  function fit() {
    camera.scale.set(fitScale);
    camera.position.set(
      (viewWidth - WORKSPACE.width * fitScale) / 2,
      (viewHeight - WORKSPACE.height * fitScale) / 2,
    );
    updateDetail();
  }

  function resize() {
    const width = table.clientWidth;
    const height = table.clientHeight;
    if (!width || !height || (viewWidth === width && viewHeight === height))
      return;
    if (positioned) {
      camera.x += (width - viewWidth) / 2;
      camera.y += (height - viewHeight) / 2;
    }
    viewWidth = width;
    viewHeight = height;
    renderer.resize(width, height);
    fitScale =
      Math.min(width / WORKSPACE.width, height / WORKSPACE.height) * 0.95;
    if (!positioned) fit();
    positioned = true;
    trace.mark("resize", { width, height });
  }

  function zoom(from, to, factor) {
    const scale = Math.max(
      fitScale * 0.65,
      Math.min(8, camera.scale.x * factor),
    );
    const relative = scale / camera.scale.x;
    const x = to.x - (from.x - camera.x) * relative;
    const y = to.y - (from.y - camera.y) * relative;
    if (x === camera.x && y === camera.y && scale === camera.scale.x)
      return false;
    camera.position.set(x, y);
    camera.scale.set(scale);
    updateDetail();
    return true;
  }

  function local(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  function hit(point) {
    const x = (point.x - camera.x) / camera.scale.x;
    const y = (point.y - camera.y) / camera.scale.y;
    for (let i = camera.children.length - 1; i >= 0; i--) {
      const sprite = camera.children[i];
      const dx = x - sprite.x;
      const dy = y - sprite.y;
      if (
        dx < -insetX ||
        dx > PIECE.width + insetX ||
        dy < -insetY ||
        dy > PIECE.height + insetY
      )
        continue;
      if (
        simplified
          ? dx >= 0 && dx <= PIECE.width && dy >= 0 && dy <= PIECE.height
          : hitContext.isPointInPath(bySprite.get(sprite).path, dx, dy)
      )
        return sprite;
    }
  }

  const pointers = new Map();
  let gesture;
  let frameMotion = "idle";
  const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  canvas.addEventListener("pointerdown", (event) => {
    if (
      failed ||
      event.button !== 0 ||
      pointers.size === 2 ||
      gesture?.kind === "piece"
    )
      return;
    canvas.setPointerCapture(event.pointerId);
    const point = local(event);
    pointers.set(event.pointerId, point);
    if (pointers.size === 2) {
      gesture = { kind: "pinch" };
      return;
    }
    const sprite = event.shiftKey ? undefined : hit(point);
    gesture = {
      kind: sprite ? "pending" : "pan",
      sprite,
      origin: point,
      started: performance.now(),
    };
  });

  canvas.addEventListener("pointermove", (event) => {
    const previous = pointers.get(event.pointerId);
    if (!previous || failed) return;
    const point = local(event);
    pointers.set(event.pointerId, point);
    if (point.x === previous.x && point.y === previous.y) return;
    if (gesture.kind === "pinch") {
      const other = [...pointers.entries()].find(
        ([id]) => id !== event.pointerId,
      )?.[1];
      if (
        other &&
        zoom(
          midpoint(previous, other),
          midpoint(point, other),
          Math.max(1, distance(point, other)) /
            Math.max(1, distance(previous, other)),
        )
      ) {
        frameMotion = "pinch";
      }
      return;
    }
    if (gesture.kind === "pending") {
      if (
        distance(point, gesture.origin) < 8 &&
        performance.now() - gesture.started < 120
      )
        return;
      gesture.kind = "piece";
      camera.setChildIndex(gesture.sprite, camera.children.length - 1);
      gesture.offsetX =
        (gesture.origin.x - camera.x) / camera.scale.x - gesture.sprite.x;
      gesture.offsetY =
        (gesture.origin.y - camera.y) / camera.scale.y - gesture.sprite.y;
    }
    frameMotion = gesture.kind;
    if (gesture.kind === "piece") {
      const lift = event.pointerType === "touch" ? 24 : 0;
      gesture.sprite.position.set(
        (point.x - camera.x) / camera.scale.x - gesture.offsetX,
        (point.y - lift - camera.y) / camera.scale.y - gesture.offsetY,
      );
    } else {
      camera.x += point.x - previous.x;
      camera.y += point.y - previous.y;
    }
  });

  function release(event) {
    if (!pointers.delete(event.pointerId)) return;
    if (!pointers.size) gesture = undefined;
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"])
    canvas.addEventListener(type, release);
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      if (gesture || failed) return;
      const point = local(event);
      const units =
        event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewHeight : 1;
      if (zoom(point, point, Math.exp(-event.deltaY * units * 0.0015)))
        frameMotion = "wheel";
    },
    { passive: false },
  );

  function stopTrace(reason) {
    trace.stop(reason);
    traceButton.textContent = "Start trace";
    summaryButton.disabled = downloadButton.disabled = false;
  }

  fitButton.addEventListener("click", fit);
  detail.addEventListener("change", updateDetail);
  traceButton.addEventListener("click", () => {
    if (trace.active) {
      stopTrace("operator");
      detail.disabled = false;
      return;
    }
    trace.start({
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      detail: detail.value,
      resolution,
      devicePixelRatio,
      width: viewWidth,
      height: viewHeight,
      backingWidth: canvas.width,
      backingHeight: canvas.height,
      maxTextureSize,
      webGL: renderer.gl.getParameter(renderer.gl.VERSION),
      pieces: pieces.length,
      atlasTiles: TILE_COUNT,
      atlasTileSize: TILE_SIZE,
      atlasRGBA8Bytes: ATLAS_BYTES,
      distantThresholdCssPx: DISTANT_PIECE_PX,
    });
    detail.disabled = summaryButton.disabled = downloadButton.disabled = true;
    traceButton.textContent = "Stop trace";
  });
  summaryButton.addEventListener("click", () => {
    const summary = trace.summary();
    saveFile(
      `${trace.filename}.json`,
      [JSON.stringify(summary, null, 2)],
      "application/json",
    );
  });
  downloadButton.addEventListener("click", () => {
    saveFile(`${trace.filename}.csv`, trace.csv(), "text/csv");
  });

  document.addEventListener("visibilitychange", () =>
    trace.mark("visibility", document.visibilityState),
  );
  new ResizeObserver(resize).observe(table);
  resize();
  if (failed) return;
  status.textContent =
    "4,000 pieces · 16 atlas tiles · 256 MiB RGBA8 allocation";
  traceButton.disabled = fitButton.disabled = detail.disabled = false;
  performance.mark("pieceglade-ready");

  let windowStart = performance.now();
  let windowFrames = 0;
  function draw(timestamp) {
    if (failed) return;
    const before = performance.now();
    renderer.render(camera);
    trace.frame(
      timestamp,
      performance.now() - before,
      Number(simplified),
      frameMotion,
    );
    frameMotion = "idle";
    windowFrames++;
    if (timestamp - windowStart >= 1000) {
      const fps = (windowFrames * 1000) / (timestamp - windowStart);
      frames.textContent = `${fps.toFixed(1)} FPS · ${simplified ? "Simple" : "Textured"} · ${camera.scale.x.toFixed(2)}×`;
      windowStart = timestamp;
      windowFrames = 0;
    }
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
}

start().catch((error) => {
  status.textContent = error.message;
  console.error(error);
});
