import { writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

const width = 4000;
const height = 3000;

function chunk(kind, data) {
  const body = Buffer.concat([Buffer.from(kind), data]);
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(data.length);
  const suffix = Buffer.alloc(4);
  suffix.writeUInt32BE(crc32(body));
  return Buffer.concat([prefix, body, suffix]);
}

export function fixture() {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2; // RGB
  const rowLength = 1 + 3 * width;
  const pixels = Buffer.alloc(height * rowLength);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pixel = y * rowLength + 1 + 3 * x;
      pixels[pixel] = (x >> 4) & 255;
      pixels[pixel + 1] = (y >> 4) & 255;
      pixels[pixel + 2] = ((x ^ y) >> 4) & 255;
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

if (import.meta.main && process.argv[2]) {
  writeFileSync(process.argv[2], fixture(), { flag: "wx" });
}
