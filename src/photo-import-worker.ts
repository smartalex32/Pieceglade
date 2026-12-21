import { pieceColours } from "./piece-colours";
import { idealPhotoWidth } from "./photo-puzzles";
import type { GridPreset } from "./puzzle-grids";
import {
  cropFrame,
  drawTurned,
  turnedSize,
  type Crop,
  type Point,
} from "./photo-crop";

const worker = self as unknown as {
  onmessage: (event: MessageEvent<PhotoRequest>) => void;
  postMessage: (response: PhotoResponse, transfer?: Transferable[]) => void;
};
const unsupported = "Choose a still JPEG, PNG or WebP file.";
const damaged = "This photo could not be read. Retry or choose another copy.";
const animated =
  "Animated images are unsupported. Export one frame as a still JPEG, PNG or WebP.";
const tooLarge =
  "This photo is too large to open here. Resize a copy and try again.";
const standardPixelLimit = 24_000_000;
const jpegPixelLimit = 50_000_000;
const largeJpegWorkingEdge = 4608;

export type PhotoRequest =
  | { file: File }
  | { crop: Crop; turns: number; keepOriginal: boolean }
  | { master: Blob; grid: GridPreset; thumbnails: boolean };
export type PhotoOutput = {
  board: Blob;
  colours: number[];
  thumbnails?: [Blob, Blob];
};
export type PhotoResponse =
  | { width: number; height: number; preview: ImageBitmap; suggestion: Point }
  | { jpeg: Blob; uncropped?: Blob }
  | { progress: number; stage: string }
  | { output: PhotoOutput }
  | { error: string };

function checkDimensions(
  width: number,
  height: number,
  pixelLimit = standardPixelLimit,
) {
  if (!width || !height) throw new Error(damaged);
  if (width * height > pixelLimit || Math.max(width, height) > 16_384)
    throw new Error(
      `This photo is too large to open here (${width} × ${height} pixels). Try a copy under ${pixelLimit / 1_000_000} megapixels and 16,384 pixels per side.`,
    );
  if (Math.min(width, height) < 4)
    throw new Error("Choose a photo at least four pixels wide and tall.");
}

function checkJpeg(bytes: Uint8Array, view: DataView) {
  let frame = false;
  let scan = false;
  let sawScan = false;
  let offset = 2;
  while (offset < bytes.length) {
    if (scan) offset = bytes.indexOf(255, offset);
    if (offset < 0 || bytes[offset++] !== 255) break;
    while (bytes[offset] === 255) offset++;
    const marker = bytes[offset++];
    // Entropy data can contain escaped FF bytes and standalone restart markers.
    if (scan && (marker === 0 || (marker >= 0xd0 && marker <= 0xd7))) continue;
    if (marker === 0xd9 && sawScan) return;
    if (marker < 0xc0 || marker === 0xd8 || offset + 2 > bytes.length) break;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.length) break;
    if (marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (length < 8) break;
      checkDimensions(
        view.getUint16(offset + 5),
        view.getUint16(offset + 3),
        jpegPixelLimit,
      );
      frame = true;
    }
    scan = marker === 0xda;
    if (scan && !frame) break;
    sawScan ||= scan;
    offset += length;
  }
  throw new Error(damaged);
}

async function checkFile(file: File) {
  if (
    /\.(heic|heif|hif)$/i.test(file.name) ||
    /^image\/hei[cf]/i.test(file.type)
  )
    throw new Error(
      "HEIC and HEIF are unsupported. Export the photo as JPEG and try again.",
    );
  if (/\.(raw|dng|cr[23w]|nef|nrw|arw|raf|orf|rw2|pef|srw)$/i.test(file.name))
    throw new Error(
      "RAW files are unsupported. Export the photo as JPEG and try again.",
    );
  if (file.size > 64 * 1024 * 1024)
    throw new Error(
      "This photo file is too large to open here. Choose a copy under 64 MB.",
    );
  const bytes = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(bytes.buffer);
  const tag = (at: number, value: string) =>
    [...value].every(
      (character, index) => bytes[at + index] === character.charCodeAt(0),
    );
  if (tag(0, "GIF8")) throw new Error("GIFs are unsupported. " + unsupported);
  if (
    tag(4, "ftyp") &&
    /hei[cfxm]|mif1|msf1/.test(String.fromCharCode(...bytes.slice(8, 32)))
  )
    throw new Error(
      "HEIC and HEIF are unsupported. Export the photo as JPEG and try again.",
    );
  if (bytes[0] === 255 && bytes[1] === 216) {
    checkJpeg(bytes, view);
    return "image/jpeg";
  }
  const png = tag(0, "\x89PNG\r\n\x1a\n");
  const webp = tag(0, "RIFF") && tag(8, "WEBP");
  if (!png && !webp) throw new Error(unsupported);
  if (png) {
    if (bytes.length < 33 || !tag(12, "IHDR") || view.getUint32(8) !== 13)
      throw new Error(damaged);
    checkDimensions(view.getUint32(16), view.getUint32(20));
  } else if (view.getUint32(4, true) + 8 !== bytes.length) {
    throw new Error(damaged);
  }
  const uint24 = (at: number) =>
    bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);
  let webpFrame = false;
  let chunk = png ? 8 : 12;
  while (chunk + (png ? 12 : 8) <= bytes.length) {
    const length = view.getUint32(chunk + (png ? 0 : 4), webp);
    const kind = chunk + (png ? 4 : 0);
    const next = chunk + (png ? 12 : 8) + length + (webp ? length % 2 : 0);
    if (next > bytes.length) throw new Error(damaged);
    if (
      tag(kind, "acTL") ||
      tag(kind, "ANIM") ||
      tag(kind, "ANMF") ||
      (tag(kind, "VP8X") && bytes[chunk + 8] & 2)
    )
      throw new Error(animated);
    if (webp) {
      const body = chunk + 8;
      if (tag(kind, "VP8X")) {
        if (length !== 10) throw new Error(damaged);
        checkDimensions(uint24(body + 4) + 1, uint24(body + 7) + 1);
      } else if (tag(kind, "VP8 ")) {
        if (length < 10 || bytes[body] & 1 || !tag(body + 3, "\x9d\x01\x2a"))
          throw new Error(damaged);
        checkDimensions(
          view.getUint16(body + 6, true) & 0x3fff,
          view.getUint16(body + 8, true) & 0x3fff,
        );
        webpFrame = true;
      } else if (tag(kind, "VP8L")) {
        if (length < 5 || bytes[body] !== 0x2f) throw new Error(damaged);
        const packed = view.getUint32(body + 1, true);
        if (packed >>> 29) throw new Error(damaged);
        checkDimensions((packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1);
        webpFrame = true;
      }
    }
    if (png && tag(kind, "IEND") && length === 0 && next === bytes.length)
      return "image/png";
    chunk = next;
  }
  if (webpFrame && chunk === bytes.length) return "image/webp";
  throw new Error(damaged);
}

function artwork(width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error(tooLarge);
  return { canvas, context };
}

async function strippedJpeg(canvas: OffscreenCanvas) {
  const jpeg = await canvas.convertToBlob({
    type: "image/jpeg",
    quality: 0.92,
  });
  if (jpeg.type !== "image/jpeg")
    throw new Error(
      "This browser could not encode the photo. Try a current browser.",
    );
  // Some encoders add EXIF even when the source was only canvas pixels.
  const bytes = new Uint8Array(await jpeg.arrayBuffer());
  const parts: BlobPart[] = [];
  let start = 0;
  for (let offset = 2; offset + 4 <= bytes.length && bytes[offset] === 0xff;) {
    const marker = bytes[offset + 1];
    if (marker === 0xda || marker === 0xd9) break;
    const next = offset + 2 + ((bytes[offset + 2] << 8) | bytes[offset + 3]);
    if (next < offset + 4 || next > bytes.length) throw new Error(damaged);
    if (marker === 0xe1 || marker === 0xed || marker === 0xfe) {
      parts.push(jpeg.slice(start, offset));
      start = next;
    }
    offset = next;
  }
  return parts.length
    ? new Blob([...parts, jpeg.slice(start)], { type: jpeg.type })
    : jpeg;
}

function suggest(image: ImageBitmap) {
  const size = image;
  const scale = 96 / Math.max(size.width, size.height);
  const width = Math.max(1, Math.round(size.width * scale));
  const height = Math.max(1, Math.round(size.height * scale));
  const { context } = artwork(width, height);
  drawTurned(context, image, { width, height }, 0);
  const pixels = context.getImageData(0, 0, width, height).data;
  const frame = cropFrame({ width, height }, { x: 0, y: 0 }, 1);
  const vertical = height > frame.height;
  const scores = new Float64Array(vertical ? height : width);
  const luminance = (pixel: number) =>
    pixels[pixel] * 0.299 +
    pixels[pixel + 1] * 0.587 +
    pixels[pixel + 2] * 0.114;
  for (let y = 1; y < height; y++) {
    for (let x = 1; x < width; x++) {
      const pixel = 4 * (y * width + x);
      const current = luminance(pixel);
      scores[vertical ? y : x] +=
        Math.abs(current - luminance(pixel - 4)) +
        Math.abs(current - luminance(pixel - width * 4));
    }
  }
  const span = Math.max(1, Math.round(vertical ? frame.height : frame.width));
  const middle = (scores.length - span) / 2;
  let total = scores.slice(0, span).reduce((sum, value) => sum + value, 0);
  let best = total;
  let start = 0;
  for (let offset = 1; offset + span <= scores.length; offset++) {
    total += scores[offset + span - 1] - scores[offset - 1];
    if (
      total > best + 0.01 ||
      (Math.abs(total - best) <= 0.01 &&
        Math.abs(offset - middle) < Math.abs(start - middle))
    ) {
      best = total;
      start = offset;
    }
  }
  const fraction = (start + span / 2) / scores.length;
  return {
    x: size.width * (vertical ? 0.5 : fraction),
    y: size.height * (vertical ? fraction : 0.5),
  };
}

let image: ImageBitmap | undefined;
worker.onmessage = async ({ data }: MessageEvent<PhotoRequest>) => {
  try {
    if ("file" in data) {
      const type = await checkFile(data.file);
      try {
        image = await createImageBitmap(
          data.file.slice(0, data.file.size, type),
          { imageOrientation: "from-image" },
        );
      } catch {
        throw new Error(damaged);
      }
      checkDimensions(
        image.width,
        image.height,
        type === "image/jpeg" ? jpegPixelLimit : standardPixelLimit,
      );
      if (image.width * image.height > standardPixelLimit) {
        // Keep up to a 4,032 px crop while releasing the large decode before editing.
        const source = image;
        const ratio =
          largeJpegWorkingEdge / Math.max(source.width, source.height);
        const width = Math.max(1, Math.round(source.width * ratio));
        const height = Math.max(1, Math.round(source.height * ratio));
        const { canvas, context } = artwork(width, height);
        try {
          context.drawImage(source, 0, 0, width, height);
          image = canvas.transferToImageBitmap();
        } finally {
          source.close();
          canvas.width = canvas.height = 1;
        }
      }
      const { width, height } = image;
      const scale = Math.min(1, 900 / Math.max(width, height));
      const size = {
        width: Math.max(1, Math.round(width * scale)),
        height: Math.max(1, Math.round(height * scale)),
      };
      const { canvas, context } = artwork(size.width, size.height);
      drawTurned(context, image, size, 0);
      const preview = canvas.transferToImageBitmap();
      const suggestion = suggest(image);
      worker.postMessage(
        { width, height, suggestion, preview } satisfies PhotoResponse,
        [preview],
      );
    } else if ("master" in data) {
      const { grid, master } = data;
      worker.postMessage({ progress: 20, stage: "Opening the master crop" });
      const bitmap = await createImageBitmap(master);
      try {
        async function rendition(width: number, height: number) {
          const { canvas, context } = artwork(width, height);
          try {
            context.drawImage(bitmap, 0, 0, width, height);
            const encoded = await canvas.convertToBlob({
              type: "image/webp",
              quality: 0.85,
            });
            return encoded.type === "image/webp"
              ? encoded
              : await canvas.convertToBlob({
                  type: "image/jpeg",
                  quality: 0.85,
                });
          } finally {
            canvas.width = canvas.height = 1;
          }
        }
        worker.postMessage({
          progress: 45,
          stage: "Preparing the puzzle picture",
        });
        const width = Math.min(bitmap.width, idealPhotoWidth(grid));
        const board = await rendition(width, (width * 3) / 4);
        const sample = artwork(grid.columns * 3, grid.rows * 3);
        sample.context.drawImage(
          bitmap,
          0,
          0,
          sample.canvas.width,
          sample.canvas.height,
        );
        const pixels = sample.context.getImageData(
          0,
          0,
          sample.canvas.width,
          sample.canvas.height,
        );
        const colours = pieceColours(pixels.data, grid.columns, grid.count);
        worker.postMessage({ progress: 75, stage: "Preparing thumbnails" });
        const thumbnails: PhotoOutput["thumbnails"] = data.thumbnails
          ? [await rendition(480, 360), await rendition(160, 120)]
          : undefined;
        worker.postMessage({ output: { board, colours, thumbnails } });
      } finally {
        bitmap.close();
      }
    } else if (image) {
      const { crop, turns } = data;
      const units = Math.floor(Math.min(1008, crop.width / 4, crop.height / 3));
      const { canvas, context } = artwork(units * 4, units * 3);
      const scale = (units * 4) / crop.width;
      context.scale(scale, scale);
      context.translate(-crop.x, -crop.y);
      drawTurned(context, image, turnedSize(image, turns), turns);
      const jpeg = await strippedJpeg(canvas);
      canvas.width = canvas.height = 1;
      let uncropped: Blob | undefined;
      if (data.keepOriginal) {
        const full = artwork(image.width, image.height);
        try {
          drawTurned(full.context, image, image, 0);
          uncropped = await strippedJpeg(full.canvas);
        } finally {
          full.canvas.width = full.canvas.height = 1;
        }
      }
      worker.postMessage({ jpeg, uncropped } satisfies PhotoResponse);
    }
  } catch (error) {
    if ("file" in data) {
      image?.close();
      image = undefined;
    }
    worker.postMessage({
      error: error instanceof Error ? error.message : damaged,
    } satisfies PhotoResponse);
  }
};
