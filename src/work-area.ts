import { areaBands, overlap } from "./sorting-areas";
import { groupPaths, paintPieceAt, pieceOutline } from "./cut-canvas";
import type { BoardRect } from "./navigator-state";
import type { GroupPoint, PieceGroup } from "./piece-groups";
import { boardHeight, boardWidth, units, type SeededCut } from "./seeded-cut";
import { hitPadding, type TablePoint } from "./table-gesture";
import type { createTableGroups } from "./table-groups";

export function workArea(
  button: HTMLButtonElement,
  feedback: Element,
  cut: SeededCut,
  image: HTMLImageElement,
  groups: ReturnType<typeof createTableGroups>,
  camera?: () => BoardRect | undefined,
  selection?: ReadonlySet<number>,
  visiblePiece?: (piece: number) => boolean,
) {
  const canvas = button.querySelector("canvas")!;
  const marker = button.querySelector<HTMLElement>(".spatial-cursor")!;
  const ctx = canvas.getContext("2d")!;
  const paths = new Map<number, Path2D>();
  const outlines = new WeakMap<PieceGroup, ReturnType<typeof groupPaths>>();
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
  let carried: PieceGroup | undefined;
  let gathered: BoardRect | undefined;
  let visible: {
    group: PieceGroup;
    piece: number;
    x: number;
    y: number;
    path: Path2D;
  }[] = [];

  function showCursor() {
    const [col, row] = cursor.map((value) => Math.round(value / units));
    marker.style.left = `${(100 * (col - view.x) * view.scale) / canvas.width}%`;
    marker.style.top = `${(100 * (row - view.y) * view.scale) / canvas.height}%`;
  }

  function paint(selected: number | undefined) {
    if (!image.complete || !image.naturalWidth) return;
    const tall = getComputedStyle(canvas).getPropertyValue(
      "--tall-work-surface",
    );
    const box = canvas.getBoundingClientRect();
    // The tall surface has two-thirds of the former width. Keep the same
    // piece scale until staged groups need more room.
    const viewportWidth = tall ? (boardWidth * 2) / 3 : boardWidth;
    const viewportHeight =
      tall && box.width
        ? Math.round((viewportWidth * box.height) / box.width)
        : boardHeight;
    if (canvas.width !== viewportWidth) canvas.width = viewportWidth;
    if (canvas.height !== viewportHeight) canvas.height = viewportHeight;
    let left = (boardWidth - viewportWidth) / 2,
      top = 0,
      right = left + viewportWidth,
      bottom = boardHeight;
    const width = boardWidth / cut.grid.columns;
    const height = boardHeight / cut.grid.rows;
    const padding = Math.ceil(Math.min(width, height) * 0.24) + 3;
    const active = selected === undefined ? undefined : groups.group(selected);
    for (const { bounds } of groups.areas()) {
      left = Math.min(left, bounds.x);
      top = Math.min(top, bounds.y);
      right = Math.max(right, bounds.x + bounds.width);
      bottom = Math.max(bottom, bounds.y + bounds.height);
    }
    visible = groups
      .staged()
      .filter((group) => {
        const first = group.members[0];
        return (
          !groups.areaOf(first)?.collapsed && (visiblePiece?.(first) ?? true)
        );
      })
      .flatMap((group) =>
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
    const fit = Math.min(
      viewportWidth / (right - left),
      viewportHeight / (bottom - top),
    );
    const shared = camera?.();
    if (shared) {
      view = { x: shared.x, y: shared.y, scale: viewportWidth / shared.width };
      const [x, y] = cursor;
      if (
        x < shared.x * units ||
        x > (shared.x + shared.width) * units ||
        y < shared.y * units ||
        y > (shared.y + shared.height) * units
      ) {
        cursor = [
          Math.round((shared.x + shared.width / 2) * units),
          Math.round((shared.y + shared.height / 2) * units),
        ];
      }
    } else if (!carried)
      view = {
        x: (left + right - viewportWidth / fit) / 2,
        y: (top + bottom - viewportHeight / fit) / 2,
        scale: fit,
      };
    const { scale } = view;
    ctx.clearRect(0, 0, viewportWidth, viewportHeight);
    ctx.save();
    ctx.scale(scale, scale);
    ctx.translate(-view.x, -view.y);
    if (gathered) {
      ctx.save();
      ctx.lineWidth = 2 / scale;
      ctx.setLineDash([6 / scale, 4 / scale]);
      ctx.strokeStyle = "#394263";
      ctx.strokeRect(gathered.x, gathered.y, gathered.width, gathered.height);
      ctx.restore();
    }
    for (const area of groups.areas()) {
      const { x, y, width, height } = area.bounds;
      const band = areaBands[area.band];
      ctx.fillStyle = band;
      ctx.globalAlpha = 0.23;
      ctx.fillRect(x, y, width, height);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = band;
      ctx.lineWidth = 3 / scale;
      ctx.setLineDash([6 / scale, 4 / scale]);
      ctx.strokeRect(x, y, width, height);
      ctx.setLineDash([]);
      if (area.collapsed) {
        const group = groups.group(area.anchors[0]);
        if (group) {
          const piece = group.members[0];
          const path = paths.get(piece) ?? pieceOutline(cut, piece);
          for (const offset of [6, 3, 0])
            paintPieceAt(
              ctx,
              cut,
              image,
              piece,
              x + width / 2 + offset,
              y + height / 2 - offset,
              group.rotation,
              false,
              path,
            );
        }
      }
    }
    for (const { group, piece, x, y, path } of visible) {
      if (group === carried || piece !== group.members[0]) continue;
      paintGroup(ctx, group, x, y, group === active, path);
    }
    const labelScale =
      (scale * Math.max(1, canvas.clientWidth)) / viewportWidth;
    for (const area of groups.areas()) {
      const { x, y, height } = area.bounds;
      const labelHeight = 18 / labelScale;
      const right = view.x + viewportWidth / scale;
      const bottom = view.y + viewportHeight / scale;
      const left = Math.max(x, view.x);
      ctx.font = `bold ${12 / labelScale}px system-ui`;
      const width = Math.min(
        ctx.measureText(area.name).width + 12 / labelScale,
        right - left,
      );
      const top = y - labelHeight >= view.y ? y - labelHeight : y + height;
      const labelBounds = { x: left, y: top, width, height: labelHeight };
      if (
        width <= 18 / labelScale ||
        top + labelHeight > bottom ||
        groups.areas().some((other) => overlap(labelBounds, other.bounds))
      )
        continue;
      ctx.fillStyle = "#232a45";
      ctx.fillRect(left, top, width, labelHeight);
      ctx.fillStyle = areaBands[area.band];
      ctx.fillText(
        area.name,
        left + 6 / labelScale,
        top + 13 / labelScale,
        width - 12 / labelScale,
      );
    }
    ctx.restore();
    showCursor();
  }

  function paintGroup(
    context: CanvasRenderingContext2D,
    group: PieceGroup,
    x: number,
    y: number,
    selected: boolean,
    path?: Path2D,
  ) {
    let shapes = outlines.get(group);
    if (!shapes && group.members.length > 1) {
      shapes = groupPaths(cut, group.members);
      outlines.set(group, shapes);
    }
    paintPieceAt(
      context,
      cut,
      image,
      group.members[0],
      x,
      y,
      group.rotation,
      selected,
      shapes?.fill ?? path,
      shapes?.outline,
      selection?.has(group.members[0]),
    );
  }

  function point(at: TablePoint): GroupPoint {
    const box = canvas.getBoundingClientRect();
    return [
      Math.round(
        (view.x + ((at.x - box.left) * canvas.width) / box.width / view.scale) *
          units,
      ),
      Math.round(
        (view.y +
          ((at.y - box.top) * canvas.height) / box.height / view.scale) *
          units,
      ),
    ];
  }

  function hit([x, y]: GroupPoint) {
    let padded: number | undefined;
    ctx.save();
    ctx.lineWidth =
      (2 * hitPadding * canvas.width) /
      (canvas.getBoundingClientRect().width * view.scale);
    for (let index = visible.length - 1; index >= 0; index--) {
      const { group, piece, x: px, y: py, path } = visible[index];
      const dx = x / units - px;
      const dy = y / units - py;
      const [cx, cy] = groups.center(piece).map((value) => value / units);
      const angle = (-group.rotation * Math.PI) / 2;
      const localX = cx + Math.cos(angle) * dx - Math.sin(angle) * dy;
      const localY = cy + Math.sin(angle) * dx + Math.cos(angle) * dy;
      if (ctx.isPointInPath(path, localX, localY)) {
        ctx.restore();
        return piece;
      }
      if (padded === undefined && ctx.isPointInStroke(path, localX, localY))
        padded = piece;
    }
    ctx.restore();
    return padded;
  }

  function screenScale() {
    return (canvas.getBoundingClientRect().width / canvas.width) * view.scale;
  }

  function lift(
    piece: number,
    selected: number | undefined,
    boardScale?: number,
    extract = false,
  ) {
    const original =
      boardScale === undefined
        ? groups.group(piece)!
        : groups.placedGroup(piece);
    const group = extract
      ? {
          ...original,
          members: [piece],
          position: groups.position(original, piece),
        }
      : original;
    const [cx, cy] = groups
      .position(group, piece)
      .map((value) => value / units);
    const pieces = Array.from(
      groups.positions(group),
      ([, position]) => position,
    );
    const margin = Math.max(
      boardWidth / cut.grid.columns,
      boardHeight / cut.grid.rows,
    );
    const left = Math.floor(
      Math.min(...pieces.map((item) => item[0] / units)) - margin,
    );
    const top = Math.floor(
      Math.min(...pieces.map((item) => item[1] / units)) - margin,
    );
    const proxy = document.createElement("canvas");
    proxy.width =
      Math.ceil(Math.max(...pieces.map((item) => item[0] / units)) + margin) -
      left;
    proxy.height =
      Math.ceil(Math.max(...pieces.map((item) => item[1] / units)) + margin) -
      top;
    proxy.style.width = `${proxy.width * (boardScale ?? screenScale())}px`;
    proxy.style.transform = `translate(${(-100 * (cx - left)) / proxy.width}%, ${(-100 * (cy - top)) / proxy.height}%)`;
    const context = proxy.getContext("2d")!;
    const [x, y] = groups.position(group, group.members[0]);
    paintGroup(context, group, x / units - left, y / units - top, true);
    if (boardScale === undefined) {
      carried = group;
      paint(selected);
    }
    return {
      canvas: proxy,
      restore() {
        if (boardScale !== undefined) return;
        carried = undefined;
        paint(selected);
      },
    };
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
            (view.x + canvas.width / view.scale) * units,
            cursor[0] + dx * distance,
          ),
        ),
      ),
      Math.round(
        Math.max(
          view.y * units,
          Math.min(
            (view.y + canvas.height / view.scale) * units,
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

  return {
    aim,
    paint,
    hit,
    point,
    lift,
    screenScale,
    cursor: () => cursor,
    piecePoints() {
      const box = canvas.getBoundingClientRect();
      const scale = (box.width / canvas.width) * view.scale;
      return visible.map(({ piece, x, y }) => ({
        piece,
        x: box.left + (x - view.x) * scale,
        y: box.top + (y - view.y) * scale,
      }));
    },
    markGathered: (area?: BoardRect) => {
      gathered = area;
    },
  };
}
