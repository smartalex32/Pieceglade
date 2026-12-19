export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type Crop = Point & Size;

export function turnedSize({ width, height }: Size, turns: number): Size {
  return turns % 2 ? { width: height, height: width } : { width, height };
}

export function cropFrame(size: Size, center: Point, zoom: number): Crop {
  const unit = Math.min(size.width / 4, size.height / 3) / zoom;
  const width = unit * 4;
  const height = unit * 3;
  return {
    x: Math.max(0, Math.min(size.width - width, center.x - width / 2)),
    y: Math.max(0, Math.min(size.height - height, center.y - height / 2)),
    width,
    height,
  };
}

export function drawTurned(
  context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  image: ImageBitmap,
  size: Size,
  turns: number,
) {
  context.translate(size.width / 2, size.height / 2);
  context.rotate((turns * Math.PI) / 2);
  const source = turnedSize(size, turns);
  context.drawImage(
    image,
    -source.width / 2,
    -source.height / 2,
    source.width,
    source.height,
  );
}
