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

export type PhotoRequest = { file: File } | { crop: Crop; turns: number };
export type PhotoResponse =
  | { width: number; height: number; preview: ImageBitmap; suggestion: Point }
  | { jpeg: Blob }
  | { error: string };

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
  if (file.size > 64 * 1024 * 1024) throw new Error(tooLarge);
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
    if (bytes[bytes.length - 2] !== 255 || bytes[bytes.length - 1] !== 217)
      throw new Error(damaged);
    return "image/jpeg";
  }
  const png = tag(0, "\x89PNG\r\n\x1a\n");
  const webp = tag(0, "RIFF") && tag(8, "WEBP");
  if (!png && !webp) throw new Error(unsupported);
  if (webp && view.getUint32(4, true) + 8 !== bytes.length)
    throw new Error(damaged);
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
    if (png && tag(kind, "IEND") && length === 0 && next === bytes.length)
      return "image/png";
    chunk = next;
  }
  if (webp && chunk === bytes.length) return "image/webp";
  throw new Error(damaged);
}

function artwork(width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error(tooLarge);
  return { canvas, context };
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
      const { width, height } = image;
      if (Math.min(width, height) < 4)
        throw new Error("Choose a photo at least four pixels wide and tall.");
      if (width * height > 48_000_000) throw new Error(tooLarge);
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
    } else if (image) {
      const { crop, turns } = data;
      const units = Math.floor(Math.min(1008, crop.width / 4, crop.height / 3));
      const { canvas, context } = artwork(units * 4, units * 3);
      const scale = (units * 4) / crop.width;
      context.scale(scale, scale);
      context.translate(-crop.x, -crop.y);
      drawTurned(context, image, turnedSize(image, turns), turns);
      const jpeg = await canvas.convertToBlob({
        type: "image/jpeg",
        quality: 0.92,
      });
      if (jpeg.type !== "image/jpeg")
        throw new Error(
          "This browser could not encode the crop. Try a current browser.",
        );
      worker.postMessage({ jpeg } satisfies PhotoResponse);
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
