import { columns, count, cutRow, rows, stride, traceEdge } from "./cut.js";

const supportedTypes = ["image/jpeg", "image/png", "image/webp"];
const detailColumns = 5;
const detailRows = 4;

self.onmessage = async ({ data: { file, budget, lowerResolution, pause } }) => {
  const start = performance.now();
  const timings = {};
  const progress = (percent, stage) => {
    timings[stage] = Math.round(performance.now() - start);
    self.postMessage({ type: "progress", percent, stage, timings });
  };
  let photo;
  let crop;
  let preview;
  try {
    if (!supportedTypes.includes(file.type)) {
      throw new Error(
        "Choose a still JPEG, PNG or WebP file, or convert your photo first.",
      );
    }
    progress(5, "Decoding photo");
    try {
      photo = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      throw new Error(
        "The photo could not be decoded. Retry or choose a readable JPEG, PNG or WebP.",
      );
    }
    const source = { width: photo.width, height: photo.height };
    const units = Math.floor(
      Math.min(source.width / 4, source.height / 3, 1008),
    );
    const outputUnits = lowerResolution ? Math.min(units, 500) : units;
    const width = outputUnits * 4;
    const height = outputUnits * 3;
    if (width < columns || height < rows) {
      throw new Error(
        "Choose a larger photo so each cell contains at least one pixel.",
      );
    }

    let pauseStarted;
    let resume;
    if (pause) {
      pauseStarted = performance.now();
      resume = new Promise((resolve) => {
        self.onmessage = resolve;
      });
    }
    progress(
      25,
      pause
        ? "Decoded photo. Paused for the cancel drill."
        : "Planning the crop",
    );
    if (resume) {
      await resume;
      timings["Intentional pause (ms)"] = Math.round(
        performance.now() - pauseStarted,
      );
    }

    // Conservative accounting for the buffers we explicitly plan to hold.
    const estimatedBytes =
      file.size +
      source.width * source.height * 4 +
      width * height * 4 +
      count * stride * Int32Array.BYTES_PER_ELEMENT +
      320 * 240 * 4;
    if (budget && estimatedBytes > budget) {
      self.postMessage({
        type: "budget",
        timings,
        source,
        estimatedBytes,
        budget,
      });
      return;
    }

    progress(35, "Drawing the crop");
    crop = new OffscreenCanvas(width, height);
    const ctx = crop.getContext("2d", { alpha: false });
    ctx.drawImage(
      photo,
      Math.floor((source.width - units * 4) / 2),
      Math.floor((source.height - units * 3) / 2),
      units * 4,
      units * 3,
      0,
      0,
      width,
      height,
    );
    photo.close();
    photo = undefined;

    const pieces = new Int32Array(count * stride);
    for (let row = 0; row < rows; row++) {
      cutRow(pieces, row, width, height);
      if ((row + 1) % 10 === 0) {
        progress(
          45 + row + 1,
          `Cutting pieces (${(row + 1) * columns}/${count})`,
        );
      }
    }

    const detailWidth = Math.round((detailColumns * width) / columns);
    const detailHeight = Math.round((detailRows * height) / rows);
    const detail = new OffscreenCanvas(320, 240);
    const detailContext = detail.getContext("2d");
    detailContext.drawImage(
      crop,
      0,
      0,
      detailWidth,
      detailHeight,
      0,
      0,
      320,
      240,
    );
    detailContext.save();
    detailContext.scale(320 / detailWidth, 240 / detailHeight);
    detailContext.beginPath();
    for (let row = 0; row < detailRows; row++) {
      for (let column = 0; column < detailColumns; column++) {
        const offset = (row * columns + column) * stride;
        const [x, y, w, h, top, right, bottom, left] = pieces.subarray(
          offset,
          offset + stride,
        );
        detailContext.moveTo(x, y);
        traceEdge(detailContext, x, y, w, 0, top);
        traceEdge(detailContext, x + w, y, 0, h, right);
        traceEdge(detailContext, x + w, y + h, -w, 0, bottom);
        traceEdge(detailContext, x, y + h, 0, -h, left);
      }
    }
    detailContext.restore();
    detailContext.lineWidth = 3;
    detailContext.strokeStyle = "#192a24";
    detailContext.stroke();
    detailContext.lineWidth = 1;
    detailContext.strokeStyle = "#ffffff";
    detailContext.stroke();

    progress(97, "Encoding the crop");
    const jpeg = await crop.convertToBlob({
      type: "image/jpeg",
      quality: 0.92,
    });
    if (jpeg.type !== "image/jpeg") {
      throw new Error(
        "JPEG encoding is unavailable in this browser. Try a current browser.",
      );
    }
    preview = detail.transferToImageBitmap();
    timings["Worker complete"] = Math.round(performance.now() - start);
    self.postMessage(
      {
        type: "complete",
        source,
        width,
        height,
        pieces,
        jpeg,
        preview,
        estimatedBytes,
        timings,
      },
      [pieces.buffer, preview],
    );
    preview = undefined;
  } catch (error) {
    const message =
      error instanceof RangeError || error.name === "QuotaExceededError"
        ? "The worker ran out of resources. Retry at lower resolution or choose a smaller source photo."
        : error.message;
    self.postMessage({ type: "error", message, timings });
  } finally {
    photo?.close();
    preview?.close();
    if (crop) {
      crop.width = crop.height = 1;
    }
  }
};
