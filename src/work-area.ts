import { paintPieceAt, pieceOutline } from "./cut-canvas";
import type { GroupPoint, PieceGroup } from "./piece-groups";
import { boardHeight, boardWidth, units, type SeededCut } from "./seeded-cut";
import type { createTableGroups } from "./table-groups";

export function workArea(
  button: HTMLButtonElement,
  feedback: Element,
  cut: SeededCut,
  image: HTMLImageElement,
  groups: ReturnType<typeof createTableGroups>,
) {
  const canvas = button.querySelector("canvas")!;
  const marker = button.querySelector<HTMLElement>(".spatial-cursor")!;
  const ctx = canvas.getContext("2d")!;
  const paths = new Map<number, Path2D>();
  const step = Math.max(
    1,
    Math.floor(
      (Math.min(boardWidth / cut.grid.columns, boardHeight / cut.grid.rows) *
        units) /
        8,
    ),
  );
  let view = { x: 0, y: 0, scale: 1 };
  let cursor: GroupPoint = [
    (boardWidth * units) / 2,
    (boardHeight * units) / 2,
  ];
  let visible: {
    group: PieceGroup;
    piece: number;
    x: number;
    y: number;
    path: Path2D;
  }[] = [];

  function showCursor() {
    const [col, row] = cursor.map((value) => Math.round(value / units));
    marker.style.left = `${(100 * (col - view.x) * view.scale) / boardWidth}%`;
    marker.style.top = `${(100 * (row - view.y) * view.scale) / boardHeight}%`;
  }

  function paint(selected: number | undefined) {
    if (!image.complete || !image.naturalWidth) return;
    let left = 0,
      top = 0,
      right = boardWidth,
      bottom = boardHeight;
    const width = boardWidth / cut.grid.columns;
    const height = boardHeight / cut.grid.rows;
    const padding = Math.ceil(Math.min(width, height) * 0.24) + 3;
    const active = selected === undefined ? undefined : groups.group(selected);
    visible = groups.staged().flatMap((group) =>
      Array.from(groups.positions(group), ([piece, [gx, gy]]) => {
        const x = gx / units;
        const y = gy / units;
        const sideways = group.rotation % 2;
        const halfWidth = (sideways ? height : width) / 2 + padding;
        const halfHeight = (sideways ? width : height) / 2 + padding;
        left = Math.min(left, x - halfWidth);
        top = Math.min(top, y - halfHeight);
        right = Math.max(right, x + halfWidth);
        bottom = Math.max(bottom, y + halfHeight);
        let path = paths.get(piece);
        if (!path) {
          path = pieceOutline(cut, piece);
          paths.set(piece, path);
        }
        return { group, piece, x, y, path };
      }),
    );
    const scale = Math.min(
      boardWidth / (right - left),
      boardHeight / (bottom - top),
    );
    view = {
      x: (left + right - boardWidth / scale) / 2,
      y: (top + bottom - boardHeight / scale) / 2,
      scale,
    };
    ctx.clearRect(0, 0, boardWidth, boardHeight);
    ctx.save();
    ctx.scale(scale, scale);
    ctx.translate(-view.x, -view.y);
    for (const { group, piece, x, y, path } of visible)
      paintPieceAt(
        ctx,
        cut,
        image,
        piece,
        x,
        y,
        group.rotation,
        group === active,
        path,
      );
    ctx.restore();
    showCursor();
  }

  function point(event: MouseEvent): GroupPoint {
    const box = canvas.getBoundingClientRect();
    return [
      Math.round(
        (view.x +
          ((event.clientX - box.left) * boardWidth) / box.width / view.scale) *
          units,
      ),
      Math.round(
        (view.y +
          ((event.clientY - box.top) * boardHeight) / box.height / view.scale) *
          units,
      ),
    ];
  }

  function hit([x, y]: GroupPoint) {
    for (let index = visible.length - 1; index >= 0; index--) {
      const { group, piece, x: px, y: py, path } = visible[index];
      const dx = x / units - px;
      const dy = y / units - py;
      const [cx, cy] = groups.center(piece).map((value) => value / units);
      const angle = (-group.rotation * Math.PI) / 2;
      const localX = cx + Math.cos(angle) * dx - Math.sin(angle) * dy;
      const localY = cy + Math.sin(angle) * dx + Math.cos(angle) * dy;
      if (ctx.isPointInPath(path, localX, localY)) return piece;
    }
  }

  function aim(piece: number) {
    const group = groups.group(piece);
    if (group?.status !== "unplaced") return;
    cursor = groups.position(group, piece);
    showCursor();
  }

  const directions = new Map([
    ["ArrowLeft", [-1, 0]],
    ["ArrowRight", [1, 0]],
    ["ArrowUp", [0, -1]],
    ["ArrowDown", [0, 1]],
  ]);
  button.addEventListener("keydown", (event) => {
    const direction = directions.get(event.key);
    if (!direction) return;
    event.preventDefault();
    const distance = step * (event.shiftKey ? 8 : 1);
    const [dx, dy] = direction;
    cursor = [
      Math.round(
        Math.max(
          view.x * units,
          Math.min(
            (view.x + boardWidth / view.scale) * units,
            cursor[0] + dx * distance,
          ),
        ),
      ),
      Math.round(
        Math.max(
          view.y * units,
          Math.min(
            (view.y + boardHeight / view.scale) * units,
            cursor[1] + dy * distance,
          ),
        ),
      ),
    ];
    showCursor();
    const [col, row] = cursor.map((value) => Math.round(value / units));
    const message = `Work area position ${col} across, ${row} down`;
    if (feedback.textContent !== message) feedback.textContent = message;
  });

  return { aim, paint, hit, point, cursor: () => cursor };
}
