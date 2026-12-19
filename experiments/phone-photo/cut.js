export const columns = 80;
export const rows = 50;
export const stride = 8;
export const count = columns * rows;

// Per piece: x, y, width, height, then outward signs for top, right, bottom and left.
export function cutRow(pieces, row, width, height) {
  const y = Math.round((row * height) / rows);
  const bottom = Math.round(((row + 1) * height) / rows);
  for (let column = 0; column < columns; column++) {
    const x = Math.round((column * width) / columns);
    const right = Math.round(((column + 1) * width) / columns);
    pieces.set(
      [
        x,
        y,
        right - x,
        bottom - y,
        row ? -edgeSign(row, column, 0) : 0,
        column + 1 < columns ? edgeSign(row, column + 1, 1) : 0,
        row + 1 < rows ? edgeSign(row + 1, column, 0) : 0,
        column ? -edgeSign(row, column, 1) : 0,
      ],
      (row * columns + column) * stride,
    );
  }
}

function edgeSign(row, column, axis) {
  const index = (row * columns + column) * 2 + axis;
  const hash = Math.imul(index ^ 0x6d2b79f5, 0x45d9f3b);
  return ((hash ^ (hash >>> 16)) & 1) === 0 ? -1 : 1;
}

export function traceEdge(ctx, x, y, dx, dy, sign) {
  // The same cubic read in reverse traces the neighbouring piece's edge.
  const tx = dx * 0.22;
  const ty = dy * 0.22;
  const nx = dy * 0.3 * sign;
  const ny = -dx * 0.3 * sign;
  ctx.lineTo(x + dx / 2 - tx, y + dy / 2 - ty);
  ctx.bezierCurveTo(
    x + dx / 2 - tx + nx,
    y + dy / 2 - ty + ny,
    x + dx / 2 + tx + nx,
    y + dy / 2 + ty + ny,
    x + dx / 2 + tx,
    y + dy / 2 + ty,
  );
  ctx.lineTo(x + dx, y + dy);
}
