import { areaBands, type SortingArea } from "./sorting-areas";
import { drawArt, pieceOutline } from "./cut-canvas";
import {
  navigatorModes,
  type BoardRect,
  type NavigatorState,
} from "./navigator-state";
import { boardHeight, boardWidth, type SeededCut } from "./seeded-cut";
import type { TablePoint } from "./table-gesture";
import "./table-navigator.css";

export const navigatorChip = `<button type="button" class="navigator-chip secondary" data-studio-view aria-expanded="false" aria-controls="table-navigator">Navigator</button>`;

export const navigatorPanel = `<button type="button" class="navigator-restore" data-studio-view aria-label="Restore navigator" aria-expanded="false" aria-controls="table-navigator" hidden></button>
<section class="table-navigator" id="table-navigator" aria-label="Navigator" hidden>
  <header>
    <button type="button" class="navigator-move" data-studio-view aria-label="Move navigator" title="Move navigator to the next corner or use arrow keys">✥</button>
    <strong>Navigator</strong>
    <button type="button" class="navigator-height" data-studio-view aria-label="Expand navigator drawer" aria-pressed="false">↕</button>
    <button type="button" class="navigator-close" data-studio-view aria-label="Collapse navigator">−</button>
  </header>
  <div class="navigator-modes" role="group" aria-label="Navigator view">
    ${navigatorModes.map((mode) => `<button type="button" data-studio-view data-navigator-mode="${mode}" aria-pressed="false">${mode}</button>`).join("")}
  </div>
  <button type="button" class="navigator-map" data-studio-view aria-label="Move board viewport" aria-describedby="navigator-map-help">
    <canvas width="720" height="540" aria-hidden="true"></canvas>
    <span class="navigator-viewport" aria-hidden="true"></span>
  </button>
  <p class="navigator-map-hint" aria-hidden="true">Drag the box</p>
  <span id="navigator-map-help" class="visually-hidden">Drag or tap the map, or use arrow keys to move the board viewport.</span>
  <section class="sorting-area-list navigator-areas" aria-label="Find sorting areas" hidden></section>
  <div class="navigator-strays" hidden>
    <p role="status"></p>
    <button type="button" class="navigator-find" data-studio-view>Find</button>
    <button type="button" class="navigator-gather" data-studio-view>Gather</button>
  </div>
  <label class="navigator-size">Width <input type="range" aria-label="Navigator width" min="200" max="360"></label>
</section>`;

type MapPiece = TablePoint & { outside: boolean };

export function bindNavigator(
  table: HTMLElement,
  cut: SeededCut,
  image: HTMLImageElement,
  actions: {
    state: () => NavigatorState;
    remembered: () => boolean;
    returnFocus?: () => HTMLElement | null | undefined;
    camera: () => BoardRect;
    update: (next: Partial<NavigatorState>) => void;
    pan: (x: number, y: number) => void;
    save: () => void;
    available: () => boolean;
    referenceActivity?: () => void;
    find: () => void;
    findArea: (area: SortingArea) => void;
    gather: () => void;
  },
) {
  const panel = table.querySelector<HTMLElement>(".table-navigator")!;
  const chip = table.querySelector<HTMLButtonElement>(".navigator-chip")!;
  const restore = table.querySelector<HTMLButtonElement>(".navigator-restore")!;
  const map = panel.querySelector<HTMLButtonElement>(".navigator-map")!;
  const close = panel.querySelector<HTMLButtonElement>(".navigator-close")!;
  const handle = panel.querySelector<HTMLButtonElement>(".navigator-move")!;
  const height = panel.querySelector<HTMLButtonElement>(".navigator-height")!;
  const size = panel.querySelector<HTMLInputElement>(".navigator-size input")!;
  const canvas = map.querySelector("canvas")!;
  const context = canvas.getContext("2d")!;
  const viewport = map.querySelector<HTMLElement>(".navigator-viewport")!;
  const modes = panel.querySelectorAll<HTMLButtonElement>(
    "[data-navigator-mode]",
  );
  const strays = panel.querySelector<HTMLElement>(".navigator-strays")!;
  const count = strays.querySelector("p")!;
  const find = panel.querySelector<HTMLButtonElement>(".navigator-find")!;
  const gather = panel.querySelector<HTMLButtonElement>(".navigator-gather")!;
  const areaList = panel.querySelector<HTMLElement>(".navigator-areas")!;
  let areas: readonly SortingArea[] = [];
  let dots: MapPiece[] = [];
  let placed: ReadonlySet<number> = new Set();
  let progress: Path2D | undefined;
  let dragging = false;
  let scale = 1;
  let left = 0;
  let top = 0;

  const timer = table.querySelector<HTMLElement>(".table-timer");

  function positionTimer() {
    if (!timer) return;
    const chip = timer.getBoundingClientRect();
    const overlay = panel.getBoundingClientRect();
    const covered =
      !panel.hidden &&
      !timer.hidden &&
      chip.top < overlay.bottom &&
      chip.bottom > overlay.top &&
      chip.left < overlay.right &&
      chip.right > overlay.left;
    timer.classList.toggle("timer-covered", covered);
    panel.classList.toggle("navigator-shows-timer", covered);
  }

  // Touch tablets in landscape keep the open card over the board's side, clear of the tray.
  const boardSide = matchMedia(
    "(pointer: coarse) and (orientation: landscape) and (min-width: 700px) and (min-height: 600px)",
  );
  function position() {
    const tray = boardSide.matches
      ? table.querySelector(".seeded-shelf")?.getBoundingClientRect()
      : undefined;
    const right =
      tray && tray.left > panel.offsetWidth + 24
        ? tray.left - 12
        : document.documentElement.clientWidth;
    const bottom = window.innerHeight - panel.offsetHeight - 12;
    const toolbar = table.classList.contains("workshop-table")
      ? table.querySelector(".table-header")?.getBoundingClientRect()
      : undefined;
    const top = Math.max(12, Math.min(bottom, (toolbar?.bottom ?? 4) + 8));
    const travel = {
      x: Math.max(1, right - panel.offsetWidth - 24),
      y: Math.max(1, bottom - top),
    };
    const { x, y } = actions.state();
    panel.style.left = `${12 + x * travel.x}px`;
    panel.style.top = `${top + y * travel.y}px`;
    positionTimer();
    return travel;
  }

  const drawer = matchMedia(
    "(max-width: 600px) and (pointer: coarse), (max-width: 480px)",
  );
  function positionRestore() {
    if (restore.hidden) return;
    const { offsetWidth: width, offsetHeight: height } = restore;
    if (table.classList.contains("studio-low-count")) {
      const board = table
        .querySelector(".board-viewport")!
        .getBoundingClientRect();
      if (board.width >= width + 24 && board.height >= height + 24) {
        const { x, y } = actions.state();
        restore.style.left = `${board.left + 12 + x * (board.width - width - 24)}px`;
        restore.style.top = `${board.top + 12 + y * (board.height - height - 24)}px`;
        return;
      }
    }
    const farX = Math.max(
      12,
      document.documentElement.clientWidth - width - 12,
    );
    const farY = Math.max(12, window.innerHeight - height - 12);
    const { x, y } = actions.state();
    const preferredX = drawer.matches ? farX : 12 + x * (farX - 12);
    const preferredY = drawer.matches ? farY : 12 + y * (farY - 12);
    const blockers = Array.from(
      table.querySelectorAll(
        "button:not(.seeded-board, .work-surface, .navigator-restore), input, select, a, .table-player p",
      ),
      (element) => element.getBoundingClientRect(),
    ).filter(
      (box) =>
        box.width &&
        box.height &&
        box.bottom > 0 &&
        box.top < window.innerHeight,
    );
    const candidates = [preferredX, 12, farX];
    let left = preferredX;
    let top = preferredY;
    for (const candidate of candidates) {
      const collisions = blockers.filter(
        (box) => candidate < box.right + 6 && candidate + width > box.left - 6,
      );
      const positions = [
        preferredY,
        ...collisions.flatMap((box) => [box.bottom + 6, box.top - height - 6]),
      ].sort((a, b) => Math.abs(a - preferredY) - Math.abs(b - preferredY));
      const clear = positions.find(
        (at) =>
          at >= 12 &&
          at <= farY &&
          collisions.every(
            (box) => at >= box.bottom + 6 || at + height <= box.top - 6,
          ),
      );
      if (clear === undefined) continue;
      left = candidate;
      top = clear;
      break;
    }
    restore.style.left = `${left}px`;
    restore.style.top = `${top}px`;
  }

  function paint() {
    const { mode, open, width, tall } = actions.state();
    panel.hidden = !open;
    restore.hidden = open || !actions.remembered();
    chip.setAttribute("aria-expanded", String(open));
    if (!open) {
      positionTimer();
      if (!restore.hidden) {
        restore.textContent = `${Math.floor((100 * placed.size) / cut.grid.count)}% · Navigator`;
        positionRestore();
        // Paint can run before the rest of the table binds; measure the settled controls too.
        requestAnimationFrame(positionRestore);
      }
      return;
    }
    panel.style.setProperty("--navigator-width", `${width}px`);
    size.value = String(width);
    panel.classList.toggle("navigator-tall", tall);
    height.setAttribute("aria-pressed", String(tall));
    height.setAttribute(
      "aria-label",
      tall ? "Shorten navigator drawer" : "Expand navigator drawer",
    );
    for (const button of modes)
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.navigatorMode === mode),
      );

    const rect = actions.camera();
    let minX = Math.min(0, rect.x);
    let minY = Math.min(0, rect.y);
    let maxX = Math.max(boardWidth, rect.x + rect.width);
    let maxY = Math.max(boardHeight, rect.y + rect.height);
    if (mode === "Workspace") {
      for (const { bounds } of areas) {
        minX = Math.min(minX, bounds.x);
        minY = Math.min(minY, bounds.y);
        maxX = Math.max(maxX, bounds.x + bounds.width);
        maxY = Math.max(maxY, bounds.y + bounds.height);
      }
      for (const dot of dots) {
        minX = Math.min(minX, dot.x - 20);
        minY = Math.min(minY, dot.y - 20);
        maxX = Math.max(maxX, dot.x + 20);
        maxY = Math.max(maxY, dot.y + 20);
      }
    }
    const margin = 22;
    if (!dragging) {
      scale = Math.min(
        (canvas.width - 2 * margin) / (maxX - minX),
        (canvas.height - 2 * margin) / (maxY - minY),
      );
      left = (canvas.width - (maxX - minX) * scale) / 2 - minX * scale;
      top = (canvas.height - (maxY - minY) * scale) / 2 - minY * scale;
    }
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.save();
    context.translate(left, top);
    context.scale(scale, scale);
    if (mode === "Workspace") {
      context.strokeStyle = "#a6abc1";
      context.lineWidth = 3 / scale;
      context.strokeRect(0, 0, boardWidth, boardHeight);
      for (const {
        bounds: { x, y, width, height },
        band,
        collapsed,
      } of areas) {
        context.fillStyle = areaBands[band];
        context.globalAlpha = collapsed ? 0.9 : 0.35;
        context.fillRect(x, y, width, height);
        context.globalAlpha = 1;
        context.strokeStyle = areaBands[band];
        context.strokeRect(x, y, width, height);
      }
      for (const { x, y, outside } of dots) {
        context.beginPath();
        context.arc(x, y, (outside ? 6 : 4) / scale, 0, 2 * Math.PI);
        context.fillStyle = outside ? "#ffce57" : "#fffaf1";
        context.fill();
      }
    } else if (image.complete && image.naturalWidth) {
      if (mode === "Picture") drawArt(context, image);
      else {
        context.fillStyle = "#363e5e";
        context.fillRect(0, 0, boardWidth, boardHeight);
        context.save();
        context.beginPath();
        context.rect(0, 0, boardWidth, boardHeight);
        context.clip();
        context.strokeStyle = "#66708f";
        context.lineWidth = 3 / scale;
        context.beginPath();
        for (let x = -boardHeight; x < boardWidth; x += 22 / scale) {
          context.moveTo(x, boardHeight);
          context.lineTo(x + boardHeight, 0);
        }
        context.stroke();
        context.restore();
        if (!progress) {
          progress = new Path2D();
          for (const piece of placed)
            progress.addPath(pieceOutline(cut, piece));
        }
        context.save();
        context.clip(progress);
        drawArt(context, image);
        context.restore();
        context.strokeStyle = "#a6abc1";
        context.lineWidth = 3 / scale;
        context.strokeRect(0, 0, boardWidth, boardHeight);
      }
    }
    context.restore();
    viewport.style.left = `${(100 * (left + rect.x * scale)) / canvas.width}%`;
    viewport.style.top = `${(100 * (top + rect.y * scale)) / canvas.height}%`;
    viewport.style.width = `${(100 * rect.width * scale) / canvas.width}%`;
    viewport.style.height = `${(100 * rect.height * scale) / canvas.height}%`;
    areaList.hidden = mode !== "Workspace" || !areas.length;
    strays.hidden = mode !== "Workspace";
    const outside = dots.filter((dot) => dot.outside).length;
    const message =
      outside === 1 ? "1 off-screen piece" : `${outside} off-screen pieces`;
    if (count.textContent !== message) count.textContent = message;
    find.setAttribute("aria-disabled", String(!outside));
    gather.setAttribute("aria-disabled", String(!outside));
    position();
  }

  function update(next: Partial<NavigatorState>) {
    if (!actions.available()) return;
    actions.update(next);
    actions.referenceActivity?.();
    actions.save();
  }

  function toggle() {
    if (!actions.available()) return;
    const open = !actions.state().open;
    const opener = !open ? actions.returnFocus?.() : undefined;
    // Move focus before removing the active control from the layout.
    opener?.focus({ preventScroll: true });
    update({ open });
    if (!opener)
      (open ? close : restore.hidden ? chip : restore).focus({
        preventScroll: true,
      });
  }

  chip.addEventListener("click", toggle);
  restore.addEventListener("click", toggle);
  close.addEventListener("click", toggle);
  height.addEventListener("click", () =>
    update({ tall: !actions.state().tall }),
  );
  for (const button of modes)
    button.addEventListener("click", () =>
      update({ mode: button.dataset.navigatorMode as NavigatorState["mode"] }),
    );
  size.addEventListener("input", () => {
    if (actions.available()) actions.update({ width: size.valueAsNumber });
    else size.value = String(actions.state().width);
  });
  size.addEventListener("change", actions.save);
  find.addEventListener("click", () => {
    if (actions.available() && find.getAttribute("aria-disabled") === "false")
      actions.find();
  });
  gather.addEventListener("click", () => {
    if (actions.available() && gather.getAttribute("aria-disabled") === "false")
      actions.gather();
  });

  function mapDelta(delta: TablePoint) {
    const box = map.getBoundingClientRect();
    return {
      x: (delta.x * canvas.width) / box.width / scale,
      y: (delta.y * canvas.height) / box.height / scale,
    };
  }

  function tap(at: TablePoint) {
    const box = map.getBoundingClientRect();
    const target = mapDelta({ x: at.x - box.left, y: at.y - box.top });
    const rect = actions.camera();
    actions.pan(
      target.x - left / scale - rect.x - rect.width / 2,
      target.y - top / scale - rect.y - rect.height / 2,
    );
    actions.save();
  }

  function nextCorner() {
    const { x, y } = actions.state();
    update({ x: y < 0.5 ? 1 : 0, y: x >= 0.5 ? 1 : 0 });
  }

  function movePanel(delta: TablePoint) {
    const travel = position();
    const { x, y } = actions.state();
    actions.update({ x: x + delta.x / travel.x, y: y + delta.y / travel.y });
  }

  const arrows = new Map([
    ["ArrowLeft", [-1, 0]],
    ["ArrowRight", [1, 0]],
    ["ArrowUp", [0, -1]],
    ["ArrowDown", [0, 1]],
  ]);
  panel.addEventListener("keydown", (event) => {
    const direction = arrows.get(event.key);
    if (!direction || !actions.available()) return;
    const [x, y] = direction;
    if (event.target === map) {
      const rect = actions.camera();
      const step = event.shiftKey ? 0.5 : 0.125;
      actions.pan(x * rect.width * step, y * rect.height * step);
    } else if (event.target === handle) movePanel({ x: x * 24, y: y * 24 });
    else return;
    event.preventDefault();
    actions.save();
  });
  handle.addEventListener("click", (event) => {
    if (event.detail === 0) nextCorner();
  });
  map.addEventListener("click", (event) => {
    if (event.detail !== 0 || !actions.available()) return;
    const rect = actions.camera();
    actions.pan(
      boardWidth / 2 - rect.x - rect.width / 2,
      boardHeight / 2 - rect.y - rect.height / 2,
    );
    actions.save();
  });

  const observer = new ResizeObserver(() => {
    if (!panel.hidden) position();
    positionRestore();
  });
  observer.observe(panel);
  observer.observe(restore);
  observer.observe(document.documentElement);
  if (timer) observer.observe(timer);
  function positionOnScroll() {
    positionTimer();
    positionRestore();
  }
  observer.observe(table);
  void document.fonts.ready.then(positionRestore);
  window.addEventListener("scroll", positionOnScroll, { passive: true });
  // The table can be replaced on Home or player changes.
  const removal = new MutationObserver(() => {
    if (table.isConnected) return;
    window.removeEventListener("scroll", positionOnScroll);
    observer.disconnect();
    removal.disconnect();
  });
  removal.observe(table.parentElement!, { childList: true });

  return {
    panel,
    handle,
    map,
    paint,
    toggle,
    tap,
    nextCorner,
    movePanel,
    setAreas(nextAreas: readonly SortingArea[]) {
      if (areas === nextAreas || (!areas.length && !nextAreas.length)) return;
      areas = nextAreas;
      areaList.replaceChildren(
        ...areas.map((area) => {
          const button = document.createElement("button");
          button.type = "button";
          button.dataset.studioView = "";
          button.style.setProperty("--area-band", areaBands[area.band]);
          button.textContent = `Find ${area.name}`;
          button.addEventListener("click", () => actions.findArea(area));
          return button;
        }),
      );
    },
    setPieces(nextPlaced: ReadonlySet<number>, nextDots: MapPiece[]) {
      if (nextPlaced !== placed) progress = undefined;
      placed = nextPlaced;
      dots = nextDots;
    },
    start() {
      dragging = true;
    },
    move(delta: TablePoint) {
      const at = mapDelta(delta);
      actions.pan(at.x, at.y);
    },
    finish() {
      if (!dragging) return;
      dragging = false;
      paint();
    },
    avoid(proxy?: HTMLCanvasElement) {
      const piece = proxy?.getBoundingClientRect();
      for (const element of [panel, restore]) {
        const card = element.getBoundingClientRect();
        element.classList.toggle(
          "navigator-obscured",
          Boolean(
            piece &&
            card.left < piece.right &&
            card.right > piece.left &&
            card.top < piece.bottom &&
            card.bottom > piece.top,
          ),
        );
      }
    },
  };
}
