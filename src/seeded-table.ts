import { homeIcon, pictureIcon } from "./appearance-shell";
import { areaBands, type SortingArea } from "./sorting-areas";
import { cameraRect, navigatorState, type BoardRect } from "./navigator-state";
import {
  bindHistoryControls,
  historyControls,
  type HistoryDirection,
} from "./history-controls";
import { pictureCredit, pictureImage, type Artwork } from "./catalogue";
import {
  groupPaths,
  paintBoard,
  paintPiece,
  pieceOutline,
  strokeWorkshopSelection,
} from "./cut-canvas";
import { shelfCapacity } from "./loose-pieces";
import { groupProgress } from "./piece-groups";
import { findGrid } from "./puzzle-grids";
import {
  boardHeight,
  boardWidth,
  createCut,
  cutDigest,
  units,
} from "./seeded-cut";
import {
  bindTableGesture,
  hitPadding,
  shelfHit,
  type TablePoint,
  type NavigationArea,
} from "./table-gesture";
import { createTableGroups, type SeededAttempt } from "./table-groups";
import { bindTurnControl } from "./turn-control";
import {
  isEdge,
  tableViewFields,
  trayHeading,
  trayZoomButton,
  studioTrayFilters,
  studioView,
  type StudioView,
} from "./studio-tools";
import { workArea } from "./work-area";
import { workshopFilters, workshopShapes } from "./workshop-selection";
import {
  bindWorkshopTools,
  workshopFilterButton,
  workshopFilterDialog,
} from "./workshop-tools";
import "./seeded-table.css";
import {
  applyTableColor,
  bindLiveHelp,
  boardChoices,
  boardHelpSnapshot,
  boardMode,
  liveHelpMarkup,
  puzzleSettingsButton,
} from "./play-controls";
import { effectiveLiveHelp, type LiveHelp, type PlayOwner } from "./play-rules";

export function addToolbarIcons(
  home: Element,
  tools: Element,
  picture?: Element,
  fitButton?: Element,
) {
  const icons = [
    [home, homeIcon],
    [
      tools.querySelector('[data-history="undo"]')!,
      '<path d="m9 6-5 5 5 5M4 11h10a5 5 0 0 1 0 10h-3"/>',
    ],
    [
      tools.querySelector('[data-history="redo"]')!,
      '<path d="m15 6 5 5-5 5m5-5H10a5 5 0 0 0 0 10h3"/>',
    ],
    [picture, pictureIcon],
    [
      tools.querySelector(".piece-hint"),
      '<path d="M9 18h6m-5 3h4m-5-5c0-2-3-2.9-3-6a6 6 0 0 1 12 0c0 3.1-3 4-3 6zM12 1v1M3 4l1 1m16 0 1-1M1 10h2m18 0h2"/>',
    ],
    [
      tools.querySelector(".ghost-toggle"),
      '<path d="M4 20v-8a8 8 0 1 1 16 0v8l-4-3-4 3-4-3z"/><path d="M9 12h.01M15 12h.01"/>',
    ],
    [
      tools.querySelector(".outlines-toggle"),
      '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 12h16m-8-8v16"/>',
    ],
    [
      tools.querySelector(".puzzle-settings-toggle"),
      '<path d="M10 2h4l1 3 2 1 3-.5 2 3.5-2 2v2l2 2-2 3.5-3-.5-2 1-1 3h-4l-1-3-2-1-3 .5L2 15l2-2v-2L2 9l2-3.5 3 .5 2-1z"/><circle cx="12" cy="12" r="3"/>',
    ],
    [
      fitButton ?? tools.querySelector(".studio-fit"),
      '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
    ],
    [
      tools.querySelector(".work-toggle"),
      '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M10 4v16m5-12v2a2 2 0 1 1 0 4v2h6"/>',
    ],
  ] as const;
  for (const [button, path] of icons) {
    if (!button) continue;
    const label = button.textContent!.trim();
    button.classList.add("studio-icon-button");
    button.setAttribute("aria-label", label);
    button.setAttribute("title", label);
    button.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg><span>${label}</span>`;
  }
}

export function seededTable(
  initial: SeededAttempt,
  art: Artwork,
  placed: ReadonlySet<number>,
  header: string,
  save: string,
  owner: () => PlayOwner,
  saveTimer: (visible: boolean) => Promise<void>,
  activity?: {
    reference: () => void;
    showAid: (help: LiveHelp) => void;
    hint: () => void;
    snap: () => void;
    board: () => void;
  },
) {
  const grid = findGrid(initial.grid)!;
  const cut = createCut(grid, initial);
  let attempt = initial;
  const mode = boardMode(initial);
  const currentHelp = () =>
    effectiveLiveHelp(owner(), mode, boardChoices(attempt));
  const playroom = mode === "Playroom";
  const studio = mode === "Studio";
  const workshop = mode === "Workshop";
  const fixedBoard = grid.count <= 48;
  const fixedCamera = fixedBoard
    ? { boardZoom: 100, x: 0, y: 0, fit: false }
    : {};
  const hasPieceTray = studio || workshop;
  const touch = matchMedia("(pointer: coarse)").matches;
  const groups = createTableGroups(
    cut,
    initial,
    () => currentHelp().snap,
    !playroom,
    playroom,
    true,
  );
  // The untransformed board already fits its responsive viewport.
  const minimumBoardZoom = playroom ? 75 : 100;
  let view = studioView(
    { ...initial.studio, ...fixedCamera },
    minimumBoardZoom,
  );
  const pagedPlayroom = playroom && grid.count >= 20;
  const scatter = playroom && !pagedPlayroom;
  const smallPlayroom = scatter && grid.count <= 12;
  const padding = Math.ceil(
    Math.min(boardWidth / grid.columns, boardHeight / grid.rows) * 0.24 + 2,
  );
  let pieceWidth = Math.ceil(boardWidth / grid.columns) + 2 * padding;
  let pieceHeight = Math.ceil(boardHeight / grid.rows) + 2 * padding;
  if (groups.turning)
    pieceWidth = pieceHeight = Math.max(pieceWidth, pieceHeight);
  const trayBitmapScale = workshop
    ? Math.max(1, Math.ceil(128 / pieceWidth))
    : 1;
  // Keep tray outlines one screen weight whatever the puzzle size (138 = the 35/48 piece width).
  const trayLineScale = hasPieceTray ? pieceWidth / 138 : 1;
  const columns = Math.max(2, Math.ceil(grid.count / 4));
  const sideColumns = Math.ceil(columns / 2);
  // Landscape Playroom splits scattered pieces either side of the board track.
  const slot = (index: number) => {
    if (!scatter) return "";
    const column = index % (smallPlayroom && grid.count === 12 ? 4 : columns);
    return ` data-scatter-column="${column < sideColumns ? column + 1 : column + 2}"`;
  };
  const position = (piece: number) =>
    `Row ${Math.floor(piece / grid.columns) + 1}, column ${(piece % grid.columns) + 1}`;
  const orientation = (piece: number) =>
    groups.turning ? ` · ${groups.rotation(piece) * 90}°` : "";

  let capacity = hasPieceTray ? 18 : pagedPlayroom ? 12 : shelfCapacity;
  const trayGroupCount = (piece: number) => {
    const count = groups.group(piece)?.members.length ?? 0;
    return count > 1 ? count : undefined;
  };
  let workshopPage = 0;
  const sorting = workshop
    ? workshopFilters(
        grid.count,
        (piece) => {
          const group = groups.group(piece);
          if (group?.status === "unplaced") {
            if (groups.areaOf(piece))
              return group.members.length > 1 ? [1, 2] : [2];
            return group.members.length > 1 ? [1] : [0];
          }
          return groups.onShelf(piece)
            ? group && group.members.length > 1
              ? [1]
              : [0]
            : [];
        },
        (piece) => workshopShapes(cut, piece),
      )
    : undefined;
  sorting?.refresh();

  // A joined group stays together when any of its members matches.
  const visibleLoose = (piece: number) =>
    !sorting ||
    (groups.group(piece)?.members ?? [piece]).some((member) =>
      sorting.matches().has(member),
    );

  const trayPieces = () =>
    groups
      .shelfOrder()
      .filter(
        (piece) =>
          visibleLoose(piece) &&
          (!studio ||
            view.filter === "All" ||
            isEdge(piece, grid.columns, grid.rows) ===
              (view.filter === "Edges")),
      );

  function shelfMarkup() {
    const loose = trayPieces();
    const pages = Math.ceil(loose.length / capacity);
    const page = Math.min(
      studio || pagedPlayroom ? view.trayPage : workshopPage,
      Math.max(0, pages - 1),
    );
    if (workshop) workshopPage = page;
    if (pagedPlayroom) view.trayPage = page;
    const shelf = loose.slice(page * capacity, (page + 1) * capacity);
    const waiting = loose.length - shelf.length;
    const shelfMembers = new Set(shelf);
    const emptyMessage = workshop
      ? Object.values(sorting!.filters).some((values) => values.size)
        ? "No tray pieces match these filters."
        : "No pieces in the tray."
      : "No pieces match this filter.";
    return `<div class="shelf-viewport">${hasPieceTray && !loose.length ? `<p class="studio-tray-empty" role="status">${emptyMessage}</p>` : ""}<div class="seeded-shelf-pieces">
      ${(scatter ? attempt.order : shelf)
        .map((piece, index) =>
          groups.onShelf(piece) &&
          (groups.group(piece)?.members[0] ?? piece) === piece
            ? `<button class="${shelfMembers.has(piece) ? "" : "scatter-only"}"${slot(index)} type="button" data-piece="${piece}" aria-label="${position(piece)} piece${orientation(piece)}${trayGroupCount(piece) ? ` · group of ${trayGroupCount(piece)}` : ""}" aria-pressed="false"><canvas width="${pieceWidth * trayBitmapScale}" height="${pieceHeight * trayBitmapScale}" aria-hidden="true"></canvas>${trayGroupCount(piece) ? `<span class="workshop-tray-group-count" aria-hidden="true">${trayGroupCount(piece)}</span>` : ""}</button>`
            : `<span class="scatter-only"${slot(index)} aria-hidden="true"></span>`,
        )
        .join("")}
      ${'<span class="shelf-empty" aria-hidden="true"></span>'.repeat(hasPieceTray || pagedPlayroom ? 0 : shelfCapacity - shelf.length)}
    </div></div>
    <div class="seeded-shelf-controls">
      ${hasPieceTray || pagedPlayroom ? "" : `<p role="status" class="shelf-count">${waiting ? `${waiting} more are waiting` : "No pieces waiting"}</p>`}
      ${
        hasPieceTray || pagedPlayroom
          ? `<div class="tray-pages" role="group" aria-label="Tray pages">
        ${hasPieceTray ? trayZoomButton(-25) : ""}
        <button type="button" class="secondary" data-studio-view data-tray-page="${page - 1}" aria-label="Previous tray page" ${page === 0 ? "disabled" : ""}>←</button>
        <span>${pages ? page + 1 : 0} of ${pages}</span>
        <button type="button" class="secondary" data-studio-view data-tray-page="${page + 1}" aria-label="Next tray page" ${page + 1 >= pages ? "disabled" : ""}>→</button>
        ${hasPieceTray ? trayZoomButton(25) + `<output class="visually-hidden" aria-label="Tray zoom" data-zoom-value="trayZoom">${Math.round(view.trayZoom)}%</output>` : ""}
      </div>`
          : ""
      }
    </div>`;
  }

  const turnButtons = groups.turning
    ? `<button type="button" class="secondary turn-left" aria-label="Turn left" aria-describedby="turn-instructions" disabled><span aria-hidden="true">↶</span></button>
        <button type="button" class="secondary turn-right" aria-label="Turn right" aria-describedby="turn-instructions" disabled><span aria-hidden="true">↷</span></button>
        <span id="turn-instructions">Tap to turn a quarter. Hold for a half turn. On a keyboard, use Q / E or Shift + Q / E.</span>`
    : "";
  const markup = `<section class="table seeded-table${studio ? " studio-table" : workshop ? " advanced-table workshop-table" : ""}${playroom ? " playroom-table" : ""}${scatter ? " seeded-playroom" : ""}${pagedPlayroom ? " playroom-paged" : ""}${hasPieceTray ? " piece-tray-table" : ""}"${studio && grid.count <= 48 ? " data-large-dock-pieces" : ""}>
    ${header}
    <div class="seeded-play-area"${smallPlayroom ? " data-small-playroom" : ""}>
      <section class="seeded-shelf" aria-label="Loose pieces">${pagedPlayroom ? '<h2 class="playroom-tray-title">Pieces</h2>' : ""}${
        hasPieceTray
          ? `<div class="studio-tray-card">
        ${trayHeading}
        ${studioTrayFilters()}
        <div class="shelf-content">${shelfMarkup()}</div>
        <span class="studio-tray-grip" role="separator" tabindex="0" aria-label="Resize tray" aria-orientation="vertical" aria-valuemin="24" aria-valuemax="48"></span>
      </div>
      <label class="studio-resize"><span>Tray width</span><input aria-label="Tray width" name="trayWidth" type="range" min="24" max="48" step="1"></label>
      <p class="visually-hidden studio-tray-page-status" role="status" aria-label="Tray page"></p>`
          : `<div class="shelf-content">${shelfMarkup()}</div>`
      }</section>
      <div class="seeded-surfaces">
      <div class="seeded-board-frame" role="region" aria-label="Board">
        <div class="board-viewport">
        <button type="button" class="seeded-board" ${playroom ? "" : "data-studio-view"} disabled aria-label="Puzzle board" aria-describedby="board-instructions board-position" data-cut="${cutDigest(cut)}">
          <span class="board-layer"><canvas width="${boardWidth}" height="${boardHeight}" aria-hidden="true"></canvas>${workshop ? `<canvas class="workshop-board-selection" width="${boardWidth}" height="${boardHeight}" aria-hidden="true"></canvas>` : ""}<span class="spatial-cursor board-cursor" aria-hidden="true"></span></span>
        </button>
        ${fixedBoard || playroom ? "" : `<figure class="board-minimap" aria-label="Zoomed board location" hidden>${pictureImage(art, "picture", false, "")}<span aria-hidden="true"></span></figure>`}
        ${workshop && !fixedBoard ? '<button type="button" class="secondary studio-fit board-fit" hidden>Fit board</button>' : ""}
        </div>
        <p id="board-position" class="visually-hidden" role="status"></p>
      </div>
      <section id="group-work-area" aria-label="Work area" hidden>
      <button type="button" class="work-surface" aria-label="Work surface" aria-describedby="work-instructions work-position">
        <canvas width="${boardWidth}" height="${boardHeight}" aria-hidden="true"></canvas><span class="spatial-cursor work-cursor" aria-hidden="true"></span>
      </button>
      ${workshop ? '<section class="sorting-area-list" aria-label="Sorting areas" hidden></section>' : ""}
      <p id="work-position" class="visually-hidden" role="status"></p>
      </section>
      </div>
    </div>
    <div class="puzzle-toolbar puzzle-actions">
      ${turnButtons}
      ${
        playroom
          ? ""
          : `<button type="button" class="secondary work-toggle" aria-expanded="false" aria-controls="group-work-area">Work area</button>
        ${fixedBoard ? "" : `${workshop ? "" : '<button type="button" class="secondary studio-fit" aria-disabled="true">Fit board</button>'}<output class="visually-hidden" aria-label="Board zoom" data-zoom-value="boardZoom"></output>`}
        ${workshop ? workshopFilterButton : ""}`
      }
      ${puzzleSettingsButton}
    </div>
    ${historyControls}
    <div class="table-status"><p class="group-feedback${playroom || workshop ? " visually-hidden" : ""}" role="status"></p>${workshop ? "" : '<p class="connected-count" role="status"></p>'}${save}</div>
    ${workshop ? workshopFilterDialog : ""}
    ${workshop ? "" : '<button type="button" class="secondary clear-group-selection" hidden>Clear selection</button>'}
    <div class="work-details" hidden>
      <div class="staged-picker" hidden><label for="staged-piece">Piece in work area</label> <select id="staged-piece" name="staged-piece"></select></div>
      <p id="work-instructions" class="visually-hidden">Choose a piece, then use the arrow keys and Enter to place it on the work surface.</p>
    </div>
    <p class="visually-hidden" id="board-instructions">Drag a piece, or select it and tap its space. Use Tab or arrows to move between pieces and Enter to pick up or place a piece. Escape returns a held piece.</p>
    ${liveHelpMarkup(art, attempt, tableViewFields(!fixedBoard && !playroom))}
    ${pictureCredit(art)}
  </section>`;

  function bind(
    root: HTMLElement,
    commit: (
      attempt: SeededAttempt,
      keyboard: boolean,
      cell?: string,
    ) => Promise<boolean>,
    history: {
      available: (direction: HistoryDirection) => boolean;
      step: (direction: HistoryDirection) => Promise<SeededAttempt | undefined>;
    },
  ) {
    const area = root.querySelector<HTMLElement>(".seeded-play-area")!;
    area.style.setProperty("--piece-width", String(pieceWidth / boardWidth));
    area.style.setProperty("--piece-height", String(pieceHeight / boardWidth));
    area.style.setProperty("--scatter-columns", String(columns));
    area.style.setProperty("--side-columns", String(sideColumns));
    if (smallPlayroom) {
      area.style.setProperty("--portrait-columns", String(grid.columns));
      area.style.setProperty("--portrait-rows", String(grid.rows));
    }
    area.style.setProperty(
      "--scatter-rows",
      String(Math.ceil(grid.count / columns)),
    );
    const table = root.querySelector<HTMLElement>(".seeded-table")!;
    const header = table.querySelector<HTMLElement>(".puzzle-header")!;
    const shelf = root.querySelector<HTMLElement>(".seeded-shelf")!;
    const shelfContent = shelf.querySelector<HTMLElement>(".shelf-content")!;
    const board = root.querySelector<HTMLButtonElement>(".seeded-board")!;
    const canvas = board.querySelector("canvas")!;
    const layer = board.querySelector<HTMLElement>(".board-layer")!;
    const fit = root.querySelector<HTMLButtonElement>(".studio-fit");
    let simpleStudio = false;
    const savedCamera = () =>
      view.boardZoom !== 100 || view.x !== 0 || view.y !== 0;
    const boardFits = () => view.fit || !savedCamera();
    const trayWidth =
      shelf.querySelector<HTMLInputElement>('[name="trayWidth"]');
    const trayGrip = shelf.querySelector<HTMLElement>(".studio-tray-grip");
    const pageStatus = shelf.querySelector<HTMLElement>(
      ".studio-tray-page-status",
    );
    const trayCount = shelf.querySelector<HTMLElement>(".studio-tray-count");
    const filterButtons =
      shelf.querySelectorAll<HTMLButtonElement>("[data-filter]");
    const boardMap = root.querySelector<HTMLElement>(".board-minimap");
    const color = root.querySelector<HTMLInputElement>('[name="tableColor"]')!;
    let carried: ReadonlySet<number> | undefined;
    const camera = () =>
      view.fit
        ? cameraRect(1, 0, 0)
        : cameraRect(view.boardZoom / 100, view.x, view.y);
    const sharedWorkspace = () => view.navigator?.mode === "Workspace";
    const cameraOffset = (x: number, y: number, zoom: number) => {
      const limit = sharedWorkspace()
        ? (2.5 * zoom) / 100
        : Math.max(1, Math.abs(view.x), Math.abs(view.y));
      return {
        x: Math.min(limit, Math.max(-limit, x)),
        y: Math.min(limit, Math.max(-limit, y)),
      };
    };
    function paintZoomPreview() {
      if (!boardMap) return;
      boardMap.hidden = view.fit || view.boardZoom <= 100;
      boardMap.dataset.corner = view.previewCorner;
      if (workshop && fit) {
        fit.hidden = boardFits();
        fit.dataset.corner = view.previewCorner;
        if (fit.hidden && document.activeElement === fit)
          board.focus({ preventScroll: true });
      }
      if (boardMap.hidden) return;
      const rect = camera();
      const marker = boardMap.querySelector("span")!;
      marker.style.left = `${(100 * rect.x) / boardWidth}%`;
      marker.style.top = `${(100 * rect.y) / boardHeight}%`;
      marker.style.width = `${(100 * rect.width) / boardWidth}%`;
      marker.style.height = `${(100 * rect.height) / boardHeight}%`;
    }
    let lastTap: { at: TablePoint; time: number } | undefined;
    const boardPoint = (at: TablePoint) => {
      const box = canvas.getBoundingClientRect();
      return {
        x: ((at.x - box.left) * boardWidth) / box.width,
        y: ((at.y - box.top) * boardHeight) / box.height,
      };
    };

    function paintView() {
      const zoom = view.fit ? 1 : view.boardZoom / 100;
      layer.style.transform = `translate(${view.fit ? 0 : view.x * 100}%, ${view.fit ? 0 : view.y * 100}%) scale(${zoom})`;
      area.style.setProperty("--tray-width", `${view.trayWidth}%`);
      if (studio)
        table.style.setProperty(
          "--tray-fraction",
          String(view.trayWidth / 100),
        );
      shelf.style.setProperty("--tray-zoom", String(view.trayZoom / 100));
      for (const output of table.querySelectorAll<HTMLOutputElement>(
        "[data-zoom-value]",
      ))
        output.value = `${Math.round(output.dataset.zoomValue === "boardZoom" ? zoom * 100 : view.trayZoom)}%`;
      applyTableColor(table, view.tableColor);
      color.value = view.tableColor ?? "#efe6d3";
      const corner = table.querySelector<HTMLInputElement>(
        `[name="previewCorner"][value="${view.previewCorner}"]`,
      );
      if (corner) corner.checked = true;
      paintZoomPreview();
      fit?.setAttribute("aria-disabled", String(boardFits()));
      if (trayWidth) trayWidth.value = String(view.trayWidth);
      if (trayGrip) {
        const width = Math.round(view.trayWidth);
        trayGrip.setAttribute("aria-valuenow", String(width));
        trayGrip.setAttribute("aria-valuetext", `${width}%`);
      }
      if (studio)
        for (const button of filterButtons)
          button.setAttribute(
            "aria-pressed",
            String(button.dataset.filter === view.filter),
          );
    }

    function adjustView(next: Partial<StudioView>) {
      view = studioView({ ...view, ...next, ...fixedCamera }, minimumBoardZoom);
      paintView();
      if (
        hasPieceTray &&
        (next.trayZoom !== undefined || next.trayWidth !== undefined)
      )
        fitTray();
      if (!panel.hidden && (sharedWorkspace() || next.navigator))
        work.paint(selection);
    }

    const trayViewport = () =>
      shelfContent.querySelector<HTMLElement>(".shelf-viewport")!;
    // The content policy blocks style attributes, so set columns through CSSOM.
    function placeScatter() {
      for (const item of shelfContent.querySelectorAll<HTMLElement>(
        "[data-scatter-column]",
      ))
        item.style.setProperty("--slot", item.dataset.scatterColumn!);
    }
    placeScatter();
    let trayAnchor: number | undefined;
    function fitTray(keepPiece = true) {
      const viewport = trayViewport();
      const layout = getComputedStyle(
        viewport.querySelector(".seeded-shelf-pieces")!,
      );
      const fitted = Boolean(trayGrip?.offsetWidth);
      const base =
        Number.parseFloat(layout.getPropertyValue("--studio-tile")) || 56;
      const tile = Math.max(base, (base * view.trayZoom) / 100);
      const tracks = (size: number, gap: number) =>
        Math.max(1, Math.floor((size + gap) / (tile + gap)));
      const next = fitted
        ? tracks(viewport.clientWidth, Number.parseFloat(layout.columnGap)) *
          tracks(
            simpleStudio || workshop
              ? viewport.getBoundingClientRect().height
              : viewport.clientHeight,
            Number.parseFloat(layout.rowGap),
          )
        : 18;
      if (next === capacity) return;
      if (keepPiece) {
        const first = shelfContent.querySelector<HTMLElement>("[data-piece]");
        trayAnchor ??= first ? Number(first.dataset.piece) : undefined;
        const index = trayPieces().indexOf(trayAnchor ?? -1);
        if (index >= 0) {
          const page = Math.floor(index / next);
          if (workshop) workshopPage = page;
          else view.trayPage = page;
        }
      }
      capacity = next;
      if (fitted) view.trayScroll = 0;
      refreshShelf(true, true);
    }

    function refreshShelf(restoreFocus = true, keepAnchor = false) {
      if (!keepAnchor) trayAnchor = undefined;
      const focused =
        restoreFocus && shelfContent.contains(document.activeElement)
          ? (document.activeElement as HTMLButtonElement)
          : undefined;
      shelfContent.innerHTML = shelfMarkup();
      placeScatter();
      if (hasPieceTray) trayViewport().scrollTop = view.trayScroll;
      paintShelf();
      reportTray();
      if ((studio || workshop) && focused) {
        const target =
          focused.dataset.piece !== undefined
            ? shelfContent.querySelector<HTMLButtonElement>(
                `[data-piece="${focused.dataset.piece}"]`,
              )
            : (shelfContent.querySelector<HTMLButtonElement>(
                `[aria-label="${focused.getAttribute("aria-label")}"]:enabled`,
              ) ??
              shelfContent.querySelector<HTMLButtonElement>(
                "[data-tray-page]:enabled",
              ));
        const firstPiece = shelf.querySelector<HTMLButtonElement>(
          "[data-piece]:enabled",
        );
        const trayZoom = shelf.querySelector<HTMLButtonElement>(
          '[data-zoom="trayZoom"]',
        );
        (
          target ??
          (workshop ? firstPiece : trayZoom) ??
          firstPiece ??
          table.querySelector<HTMLButtonElement>(".workshop-filter-toggle")
        )?.focus({ preventScroll: true });
      }
    }

    const viewDirty = () =>
      JSON.stringify(view) !== JSON.stringify(studioView(attempt.studio));
    let queuedViewSave = false;
    function saveView() {
      if (gesture.active()) return;
      if (pending) queuedViewSave = true;
      else if (viewDirty()) void apply({ ...attempt, studio: view }, false);
    }

    function resetBoardView() {
      if (fixedBoard || gesture.active() || boardFits()) return;
      adjustView({ fit: false, boardZoom: 100, x: 0, y: 0 });
      saveView();
    }

    function zoomOutToFit(zoom: number) {
      if (playroom || zoom > minimumBoardZoom) return false;
      if (!view.fit) adjustView({ boardZoom: minimumBoardZoom, x: 0, y: 0 });
      return true;
    }
    paintView();
    if (hasPieceTray) {
      trayViewport().scrollTop = view.trayScroll;
      shelfContent.addEventListener(
        "scroll",
        () => {
          view = studioView(
            { ...view, trayScroll: trayViewport().scrollTop },
            minimumBoardZoom,
          );
          saveView();
        },
        { passive: true, capture: true },
      );
    }
    fit?.addEventListener("click", resetBoardView);
    function reportTray() {
      if (!trayCount) return;
      const loose = attempt.order.filter(groups.onShelf);
      trayCount.textContent = `${workshop ? trayPieces().length : loose.length} left`;
      if (hasPieceTray) {
        const edges = loose.filter((piece) =>
          isEdge(piece, grid.columns, grid.rows),
        ).length;
        const counts = {
          All: loose.length,
          Edges: edges,
          Middle: loose.length - edges,
        };
        const edgeFilter = sorting?.filters.Edge;
        const active = edgeFilter
          ? edgeFilter.size === 0 || edgeFilter.size === 3
            ? "All"
            : edgeFilter.size === 2 && edgeFilter.has(0) && edgeFilter.has(1)
              ? "Edges"
              : edgeFilter.size === 1 && edgeFilter.has(2)
                ? "Middle"
                : undefined
          : view.filter;
        for (const button of filterButtons) {
          const filter = button.dataset.filter as StudioView["filter"];
          button.setAttribute("aria-pressed", String(filter === active));
          button.textContent = `${filter} · ${counts[filter]}`;
          button.setAttribute("aria-description", `${counts[filter]} pieces`);
        }
      }
      const page = `Page ${shelfContent.querySelector(".tray-pages span")!.textContent}`;
      if (pageStatus!.textContent !== page) pageStatus!.textContent = page;
    }
    if (hasPieceTray) reportTray();
    trayWidth?.addEventListener("input", () => {
      if (gesture.active()) paintView();
      else adjustView({ trayWidth: trayWidth.valueAsNumber });
    });
    trayWidth?.addEventListener("change", saveView);
    const resizeDirection = () =>
      getComputedStyle(area).direction === "rtl" ? 1 : -1;
    trayGrip?.addEventListener("keydown", (event) => {
      const step = event.shiftKey ? 4 : 1;
      const widths: Record<string, number> = {
        Home: 24,
        End: 48,
        ArrowUp: view.trayWidth + step,
        ArrowDown: view.trayWidth - step,
        ArrowLeft: view.trayWidth - step * resizeDirection(),
        ArrowRight: view.trayWidth + step * resizeDirection(),
      };
      if (!Object.hasOwn(widths, event.key) || gesture.active()) return;
      event.preventDefault();
      adjustView({ trayWidth: widths[event.key] });
      saveView();
    });
    color.addEventListener("input", () =>
      adjustView({ tableColor: color.value }),
    );
    color.addEventListener("change", saveView);
    table.addEventListener("change", (event) => {
      const input = event.target;
      if (
        !(input instanceof HTMLInputElement) ||
        input.name !== "previewCorner"
      )
        return;
      adjustView({ previewCorner: input.value as StudioView["previewCorner"] });
      saveView();
    });
    table.addEventListener("click", (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>(
        "[data-zoom], [data-filter]",
      );
      if (!button || gesture.active()) return;
      if (button.dataset.filter) {
        const filter = button.dataset.filter as StudioView["filter"];
        if (workshopUI) {
          workshopUI.setEdgeFilter(filter);
          return;
        }
        adjustView({
          filter,
          trayPage: 0,
          trayScroll: 0,
        });
        refreshShelf();
        select(undefined, false);
      } else {
        adjustView({ trayZoom: view.trayZoom + Number(button.dataset.step) });
      }
      saveView();
    });
    const cursorMarker = board.querySelector<HTMLElement>(".board-cursor")!;
    const boardFeedback = root.querySelector("#board-position")!;
    const feedback = root.querySelector(".group-feedback")!;
    const connected = root.querySelector(".connected-count");
    const left = root.querySelector<HTMLButtonElement>(".turn-left");
    const right = root.querySelector<HTMLButtonElement>(".turn-right");
    const picker = root.querySelector<HTMLSelectElement>(
      '[name="staged-piece"]',
    )!;
    const clear = root.querySelector<HTMLButtonElement>(
      ".clear-group-selection",
    );
    const toggle = root.querySelector<HTMLButtonElement>(".work-toggle")!;
    const panel = root.querySelector<HTMLElement>("#group-work-area")!;
    const details = root.querySelector<HTMLElement>(".work-details")!;
    const surface = panel.querySelector<HTMLButtonElement>(".work-surface")!;
    const image = new Image();
    image.src = art.src;
    const work = workArea(
      surface,
      panel.querySelector("#work-position")!,
      cut,
      image,
      groups,
      () => (sharedWorkspace() ? camera() : undefined),
      workshop ? visibleLoose : undefined,
    );
    let cursor = 0;
    let selection: number | undefined;
    let pickupOrigin: HTMLElement | undefined;
    let ready = false;
    let pending = false;
    let boardPlaced = placed;
    let hintPiece: number | undefined;
    const workshopUI =
      sorting &&
      bindWorkshopTools(
        root,
        sorting,
        () => {
          if (
            selection !== undefined &&
            !boardPlaced.has(selection) &&
            !visibleLoose(selection)
          )
            select(undefined, false);
          workshopPage = 0;
          view.trayScroll = 0;
          refreshShelf();
          reportGroups();
          updateSelectionControls(selection);
          workshopUI?.paint();
        },
        () => ready && !pending && !gesture.active(),
      );
    const selectionCanvas = board.querySelector<HTMLCanvasElement>(
      ".workshop-board-selection",
    );
    function paintWorkshopBoard() {
      if (!selectionCanvas || !sorting) return;
      const context = selectionCanvas.getContext("2d")!;
      context.clearRect(0, 0, boardWidth, boardHeight);
      if (
        selection === undefined ||
        !boardPlaced.has(selection) ||
        carried?.has(selection)
      )
        return;
      const members = groups.placedGroup(selection).members;
      strokeWorkshopSelection(
        context,
        members.length > 1
          ? groupPaths(cut, members).outline
          : pieceOutline(cut, selection),
      );
    }
    function updateSelectionControls(piece: number | undefined) {
      selection = piece;
      if (clear) clear.hidden = piece === undefined;
      for (const button of shelf.querySelectorAll<HTMLButtonElement>(
        "[data-piece]",
      ))
        button.setAttribute(
          "aria-pressed",
          String(Number(button.dataset.piece) === piece),
        );
      picker.value = piece === undefined ? "" : String(piece);
      if (left && right)
        left.disabled = right.disabled =
          piece === undefined || !ready || (workshop && boardPlaced.has(piece));
      if (!panel.hidden) work.paint(selection);
      paintWorkshopBoard();
    }
    const repaintBoard = () => {
      paintWorkshopBoard();
      const help = currentHelp();
      if (ready)
        paintBoard(
          canvas,
          cut,
          image,
          carried
            ? new Set([...boardPlaced].filter((piece) => !carried!.has(piece)))
            : boardPlaced,
          1.8,
          {
            ...help,
            hint: help.hints ? hintPiece : undefined,
            fillHint: playroom,
          },
        );
    };

    function paintHint() {
      const highlighted = currentHelp().hints ? hintPiece : undefined;
      for (const button of shelf.querySelectorAll<HTMLElement>("[data-piece]"))
        button.toggleAttribute(
          "data-hint-target",
          playroom && Number(button.dataset.piece) === highlighted,
        );
    }

    function paintShelf() {
      if (playroom) paintHint();
      for (const button of shelf.querySelectorAll<HTMLButtonElement>(
        "[data-piece]",
      )) {
        const piece = Number(button.dataset.piece);
        if (hasPieceTray)
          button.setAttribute("aria-pressed", String(piece === selection));
        const group = groups.group(piece);
        const tile = button.querySelector("canvas")!;
        if (group?.status === "tray" && group.members.length > 1) {
          const { canvas } = work.lift(piece, undefined, 1);
          const scale = Math.min(
            tile.width / canvas.width,
            tile.height / canvas.height,
          );
          const width = canvas.width * scale;
          const height = canvas.height * scale;
          const context = tile.getContext("2d")!;
          context.clearRect(0, 0, tile.width, tile.height);
          context.drawImage(
            canvas,
            (tile.width - width) / 2,
            (tile.height - height) / 2,
            width,
            height,
          );
          continue;
        }
        paintPiece(
          tile,
          cut,
          image,
          piece,
          groups.rotation(piece),
          trayBitmapScale,
          trayLineScale,
        );
      }
    }

    function select(piece: number | undefined, announce = true) {
      updateSelectionControls(piece);
      if (piece === undefined) {
        pickupOrigin = undefined;
        if (announce)
          feedback.textContent = sorting ? "" : "Selection cleared.";
        return;
      }
      const count = groups.group(piece)?.members.length ?? 1;
      if (announce)
        feedback.textContent = `${position(piece)} piece${orientation(piece)} selected${count > 1 ? ` · group of ${count}` : ""}.`;
    }

    function reportBoard(announce = true) {
      const col = cursor % grid.columns;
      const row = Math.floor(cursor / grid.columns);
      cursorMarker.style.left = `${(100 * cut.x[col]) / units / boardWidth}%`;
      cursorMarker.style.top = `${(100 * cut.y[row]) / units / boardHeight}%`;
      cursorMarker.style.width = `${(100 * (cut.x[col + 1] - cut.x[col])) / units / boardWidth}%`;
      cursorMarker.style.height = `${(100 * (cut.y[row + 1] - cut.y[row])) / units / boardHeight}%`;
      const positionText = `${position(cursor)}${boardPlaced.has(cursor) ? " · placed" : ""}`;
      if (announce && boardFeedback.textContent !== positionText)
        boardFeedback.textContent = positionText;
    }

    const areaList = table.querySelector<HTMLElement>(
      "#group-work-area .sorting-area-list",
    );

    function paintAreaList() {
      if (!areaList) return;
      const focused = (document.activeElement as HTMLElement | null)?.dataset
        .areaToggle;
      const areas = groups.areas();
      areaList.hidden = !areas.length;
      const rows = areas.map((area, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.areaToggle = String(index);
        button.dataset.studioView = "";
        button.style.setProperty("--area-band", areaBands[area.band]);
        button.setAttribute("aria-expanded", String(!area.collapsed));
        const count = area.anchors.reduce(
          (sum, anchor) => sum + groups.group(anchor)!.members.length,
          0,
        );
        button.textContent = `${area.name} · ${count} · ${area.band}`;
        button.setAttribute(
          "aria-label",
          `${area.collapsed ? "Expand" : "Collapse"} ${area.name}, ${count} pieces, ${area.band}`,
        );
        button.addEventListener("click", () => {
          if (pending || gesture.active()) return;
          void apply(groups.toggleArea(area), true, {
            message: `${area.name} ${area.collapsed ? "expanded" : "collapsed"}.`,
          });
        });
        return button;
      });
      areaList.replaceChildren(...rows);
      if (focused !== undefined)
        rows[Number(focused)]?.focus({ preventScroll: true });
    }

    function findArea(area: SortingArea) {
      if (pending || gesture.active()) return;
      reveal(true);
      const { x, y, width, height } = area.bounds;
      const zoom = Math.max(
        minimumBoardZoom,
        Math.min(
          250,
          (100 * boardWidth) / (width * 1.25),
          (100 * boardHeight) / (height * 1.25),
        ),
      );
      adjustView({
        fit: false,
        boardZoom: zoom,
        x: ((0.5 - (x + width / 2) / boardWidth) * zoom) / 100,
        y: ((0.5 - (y + height / 2) / boardHeight) * zoom) / 100,
        workOpen: true,
        navigator: {
          ...navigatorState(view.navigator),
          mode: "Workspace",
        },
      });
    }

    function fileSelection(
      selected: ReadonlySet<number>,
      destination: Parameters<typeof groups.fileSelection>[1],
      keyboard: boolean,
    ) {
      const ignored = [...selected].filter(
        (piece) => groups.group(piece)?.status === "locked",
      );
      const result = groups.fileSelection(selected, destination, camera());
      if (!result) {
        const eligible = [...selected].filter(
          (piece) => groups.group(piece)?.status !== "locked",
        );
        const alreadyFiled = eligible.every(
          (piece) => groups.areaOf(piece) === destination,
        );
        const message = eligible.length
          ? (alreadyFiled
              ? `Selection is already in ${destination.name}.`
              : `There is no room to file this selection in ${destination.name}.`) +
            skipped(ignored, "locked")
          : skipped(ignored, "locked").trim();
        feedback.textContent = message;
        return false;
      }
      findArea(result.area);
      void apply(result.attempt, keyboard, {
        message:
          `${result.count} filed in ${result.area.name}.` +
          skipped(ignored, "locked"),
      });
      return true;
    }

    function reportGroups() {
      paintAreaList();
      const { connected: count } = groupProgress(attempt.layout?.groups ?? []);
      if (connected) {
        const progress = `${count} connected off the board`;
        if (connected.textContent !== progress)
          connected.textContent = progress;
        if (studio) connected.toggleAttribute("data-empty", count === 0);
      }
      root
        .querySelector<HTMLElement>(".table-progress")!
        .style.setProperty(
          "--placed-progress",
          `${(100 * boardPlaced.size) / grid.count}%`,
        );
      picker.replaceChildren(new Option("Choose a piece", ""));
      for (const group of attempt.layout?.groups ?? []) {
        if (
          groups.areaOf(group.members[0])?.collapsed ||
          !visibleLoose(group.members[0])
        )
          continue;
        if (
          group.status !== "unplaced" &&
          (group.status !== "tray" || group.members.length === 1)
        )
          continue;
        for (const piece of group.members)
          picker.add(
            new Option(
              `${position(piece)}${orientation(piece)}${group.members.length > 1 ? ` · group of ${group.members.length}` : ""}`,
              String(piece),
            ),
          );
      }
      picker.closest<HTMLElement>(".staged-picker")!.hidden =
        picker.options.length === 1;
    }

    function reveal(open: boolean) {
      if (playroom) return;
      panel.hidden = details.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
      if (open) work.paint(selection);
    }
    toggle?.addEventListener("click", (event) => {
      if (gesture.active()) return;
      reveal(panel.hidden === true);
      if (!panel.hidden && event.detail === 0) surface.focus();
      else toggle.focus({ preventScroll: true });
      adjustView({ workOpen: !panel.hidden });
      saveView();
    });
    clear?.addEventListener("click", () => {
      select(undefined);
      (panel.hidden ? board : surface).focus();
    });
    if (!playroom && (view.workOpen ?? groups.staged().length > 0))
      reveal(true);
    reportGroups();

    void image
      .decode()
      .then(() => {
        if (!board.isConnected) return;
        ready = true;
        board.disabled = false;
        repaintBoard();
        paintShelf();
        select(selection, false);
        workshopUI?.paint();
        refreshHistory();
      })
      .catch(() => {
        if (board.isConnected) {
          boardFeedback.classList.remove("visually-hidden");
          boardFeedback.textContent =
            "The picture is unavailable. Return Home to reopen it.";
        }
      });

    async function apply(
      next:
        SeededAttempt | undefined | (() => Promise<SeededAttempt | undefined>),
      keyboard: boolean,
      options: {
        shelf?: boolean;
        clear?: boolean;
        focus?: HTMLElement;
        nextShelfFocus?: boolean;
        message?: string;
        gathered?: BoardRect;
        cell?: string;
      } = {},
    ) {
      if (!next || pending) return;
      pending = true;
      if (
        typeof next !== "function" &&
        (attempt.studio || next.studio || viewDirty())
      )
        next = { ...next, studio: view };
      refreshHistory();
      const previouslyFocused = document.activeElement;
      picker.disabled = true;
      let focused = options.focus ?? previouslyFocused;
      const stepping = typeof next === "function";
      const focusedPiece =
        previouslyFocused instanceof HTMLButtonElement
          ? previouslyFocused.dataset.piece
          : undefined;
      try {
        if (typeof next === "function") next = await next();
        else if (!(await commit(next, keyboard, options.cell))) return;
        if (!next || !board.isConnected) return;
        const activeAfterSave = document.activeElement;
        const movedFocus =
          activeAfterSave !== document.body &&
          activeAfterSave !== previouslyFocused;
        const movedToPiece =
          movedFocus && activeAfterSave instanceof HTMLButtonElement
            ? activeAfterSave.dataset.piece
            : undefined;
        const changedBoard = next.placed !== attempt.placed;
        const changedLayout = next.layout !== attempt.layout;
        if (changedLayout) work.markGathered(options.gathered);
        attempt = next;
        groups.update(next);
        if (changedBoard) {
          boardPlaced = new Set(next.placed);
          hintPiece = undefined;
          if (playroom) paintHint();
          root.querySelector(".board-hint")!.textContent = "";
        }
        if (changedBoard || changedLayout) repaintBoard();
        if (sorting && (changedBoard || changedLayout)) sorting.refresh();
        const rebuildShelf =
          options.shelf || (sorting && (changedBoard || changedLayout));
        if (rebuildShelf) {
          refreshShelf();
        } else if (
          ready &&
          selection !== undefined &&
          groups.onShelf(selection)
        ) {
          const button = shelf.querySelector<HTMLButtonElement>(
            `[data-piece="${selection}"]`,
          );
          if (button) {
            button.setAttribute(
              "aria-label",
              `${position(selection)} piece${orientation(selection)}`,
            );
            paintPiece(
              button.querySelector("canvas")!,
              cut,
              image,
              selection,
              groups.rotation(selection),
              trayBitmapScale,
              trayLineScale,
            );
          }
        }
        if (
          (stepping || (sorting && rebuildShelf && !options.focus)) &&
          focusedPiece !== undefined
        )
          focused =
            shelf.querySelector(`[data-piece="${focusedPiece}"]`) ?? board;
        if (options.nextShelfFocus && keyboard)
          focused =
            [...shelf.querySelectorAll<HTMLButtonElement>("[data-piece]")].find(
              (button) => button.getClientRects().length,
            ) ?? board;
        reportGroups();
        select(options.clear ? undefined : selection, false);
        workshopUI?.paint();
        if (options.message !== undefined)
          feedback.textContent = options.message;
        else if (selection !== undefined)
          feedback.textContent = `${position(selection)} piece${orientation(selection)} selected.`;
        if (changedBoard || changedLayout) reportBoard(!options.cell);
        picker.disabled = false;
        if (movedFocus) {
          if (movedToPiece !== undefined && !activeAfterSave?.isConnected)
            (
              shelf.querySelector<HTMLButtonElement>(
                `[data-piece="${movedToPiece}"]`,
              ) ?? board
            ).focus({ preventScroll: true });
        } else if (
          focused instanceof HTMLElement &&
          focused.isConnected &&
          (keyboard || focused === previouslyFocused) &&
          (document.activeElement === document.body ||
            document.activeElement === previouslyFocused ||
            document.activeElement === focused)
        )
          focused.focus({ preventScroll: true });
      } finally {
        picker.disabled = false;
        pending = false;
        refreshHistory();
        if (queuedViewSave) {
          queuedViewSave = false;
          if (board.isConnected) saveView();
        }
        if (
          stepping &&
          document.activeElement === document.body &&
          previouslyFocused instanceof HTMLElement
        )
          previouslyFocused.focus({ preventScroll: true });
      }
    }

    shelf.addEventListener("click", (event) => {
      if (gesture.active() || !(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLButtonElement>("button");
      if (!button) return;
      if (button.dataset.trayPage !== undefined) {
        const name = button.getAttribute("aria-label")!;
        if (workshop) {
          workshopPage = Number(button.dataset.trayPage);
          view.trayScroll = 0;
        } else if (pagedPlayroom) {
          view.trayPage = Number(button.dataset.trayPage);
          hintPiece = undefined;
          root.querySelector(".board-hint")!.textContent = "";
          repaintBoard();
        } else
          adjustView({
            trayPage: Number(button.dataset.trayPage),
            trayScroll: 0,
          });
        refreshShelf(false);
        select(workshop ? selection : undefined, false);
        if (hasPieceTray || pagedPlayroom || event.detail === 0)
          (
            shelf.querySelector<HTMLButtonElement>(
              `button[aria-label="${name}"]:enabled`,
            ) ??
            shelf.querySelector<HTMLButtonElement>("[data-tray-page]:enabled")
          )?.focus();
        if (!pagedPlayroom) saveView();
        return;
      }
      if (pending) return;
      if (event.detail !== 0 || button.dataset.piece === undefined) return;
      const piece = Number(button.dataset.piece);
      select(selection === piece ? undefined : piece);
      if (selection !== undefined) {
        pickupOrigin = button;
        board.focus();
      }
    });

    shelf.addEventListener("keydown", (event) => {
      if (
        !(event.target instanceof HTMLButtonElement) ||
        event.target.dataset.piece === undefined ||
        gesture.active() ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      )
        return;
      const key = event.key.toLowerCase();
      const step =
        key === "arrowleft" || key === "arrowup"
          ? -1
          : key === "arrowright" || key === "arrowdown"
            ? 1
            : 0;
      if (!step) return;
      event.preventDefault();
      const pieces = [
        ...shelf.querySelectorAll<HTMLButtonElement>("[data-piece]:enabled"),
      ].filter((piece) => piece.getClientRects().length);
      pieces[pieces.indexOf(event.target) + step]?.focus();
    });

    board.addEventListener("focus", () => reportBoard());
    board.addEventListener("keydown", (event) => {
      if (gesture.active() || pending) return;
      let col = cursor % grid.columns;
      let row = Math.floor(cursor / grid.columns);
      switch (event.key) {
        case "ArrowLeft":
          col = Math.max(0, col - 1);
          break;
        case "ArrowRight":
          col = Math.min(grid.columns - 1, col + 1);
          break;
        case "ArrowUp":
          row = Math.max(0, row - 1);
          break;
        case "ArrowDown":
          row = Math.min(grid.rows - 1, row + 1);
          break;
        default:
          return;
      }
      event.preventDefault();
      cursor = row * grid.columns + col;
      reportBoard();
      if (!playroom) {
        const bounds = board.getBoundingClientRect();
        const content = canvas.getBoundingClientRect();
        const [cx, cy] = groups.center(cursor);
        const x = content.left + (cx / units / boardWidth) * content.width;
        const y = content.top + (cy / units / boardHeight) * content.height;
        const dx =
          x < bounds.left || x > bounds.right
            ? bounds.left + bounds.width / 2 - x
            : 0;
        const dy =
          y < bounds.top || y > bounds.bottom
            ? bounds.top + bounds.height / 2 - y
            : 0;
        if (dx || dy) {
          navigate("board", { x: dx, y: dy }, 1, { x, y });
          saveView();
        }
      }
    });
    function placeOnBoard(
      piece: number | undefined,
      at?: TablePoint,
      clearOnMiss = false,
    ) {
      if (!ready || pending) return;
      const keyboard = at === undefined;
      const { x, y } = at ? boardPoint(at) : { x: 0, y: 0 };
      if (!keyboard) {
        const col = cut.x.findIndex((edge) => edge > x * units) - 1;
        const row = cut.y.findIndex((edge) => edge > y * units) - 1;
        if (col >= 0 && row >= 0) cursor = row * grid.columns + col;
        reportBoard();
      }
      if (piece === undefined) return;
      // Legacy tap targets keep their cut outline. Dragging always uses
      // coordinate tolerances, including before a legacy layout is extended.
      const target = keyboard
        ? cursor
        : !clearOnMiss &&
            !attempt.layout &&
            !attempt.boardHelp &&
            canvas
              .getContext("2d")!
              .isPointInPath(pieceOutline(cut, piece), x, y)
          ? piece
          : ([Math.round(x * units), Math.round(y * units)] as const);
      const next = groups.place(piece, target, clearOnMiss);
      if (next) {
        if (typeof target === "number") activity?.board();
        else activity?.snap();
      }
      if (clearOnMiss) select(undefined, false);
      if (!next) feedback.textContent = "";
      void apply(next, keyboard, {
        shelf: true,
        clear: true,
        focus: board,
        nextShelfFocus: true,
        message:
          next && next.placed.length - attempt.placed.length > 1
            ? "Group placed."
            : "",
      });
      return !!next;
    }
    function canLiftPlaced(piece: number) {
      return (
        !playroom &&
        boardPlaced.has(piece) &&
        groups.group(piece)?.status !== "locked"
      );
    }
    board.addEventListener("click", (event) => {
      if (event.detail !== 0 || gesture.active() || pending) return;
      if (selection !== undefined && !boardPlaced.has(selection))
        placeOnBoard(selection);
      else if (canLiftPlaced(cursor)) {
        select(selection === cursor ? undefined : cursor);
        if (selection !== undefined) pickupOrigin = board;
      }
    });

    picker.addEventListener("change", () => {
      const piece = picker.value === "" ? undefined : Number(picker.value);
      select(piece);
      if (piece !== undefined) pickupOrigin = picker;
      if (piece !== undefined) work.aim(piece);
    });
    function workspacePoint(at?: TablePoint, onBoard = false) {
      if (!at) return work.cursor();
      if (!onBoard && !panel.hidden) return work.point(at);
      const point = boardPoint(at);
      return [
        Math.round(point.x * units),
        Math.round(point.y * units),
      ] as const;
    }

    function openWork() {
      if (!panel.hidden) return;
      reveal(true);
      if (!playroom) adjustView({ workOpen: true });
    }

    function takeOut(piece: number, point?: ReturnType<typeof workspacePoint>) {
      const next = groups.takeOut(piece, point);
      if (!next) return;
      if (point || boardPlaced.has(piece)) openWork();
      if (!point) workshopPage = 0;
      void apply(next, !point, {
        message: `${position(piece)} piece taken out.`,
      });
    }

    function skipped(pieces: number[], reason: string) {
      if (!pieces.length) return "";
      const names = pieces.slice(0, 3).map(position).join(", ");
      return ` Skipped ${names}${pieces.length > 3 ? ` and ${pieces.length - 3} more` : ""} (${reason}).`;
    }

    function placeOnWork(source: number, at?: TablePoint) {
      if (playroom || !ready || pending) return;
      const keyboard = at === undefined;
      const destination = workspacePoint(at);
      const area = groups.areaAt(destination);
      if (area) {
        fileSelection(new Set([source]), area, keyboard);
        return;
      }
      const result = groups.dropOnWorkArea(source, destination);
      if (result) {
        if (result.connected > 0) activity?.snap();
        else activity?.board();
        const joinedExistingGroups =
          result.connected > 0 &&
          groupProgress(result.attempt.layout?.groups ?? []).connected ===
            groupProgress(attempt.layout?.groups ?? []).connected;
        if (panel.hidden) {
          reveal(true);
          if (!playroom) adjustView({ workOpen: true });
        }
        void apply(result.attempt, keyboard, {
          shelf: groups.onShelf(source),
          clear: true,
          focus: surface,
          message: joinedExistingGroups ? "Groups joined." : "",
        });
      }
    }
    surface.addEventListener("click", (event) => {
      if (event.detail !== 0 || gesture.active() || !ready || pending) return;
      if (selection !== undefined) placeOnWork(selection);
    });

    function navigationArea(target: Element): NavigationArea | undefined {
      if (hasPieceTray && target.closest(".studio-tray-grip")) return "resize";
      if (board.contains(target)) return "board";
      if (sharedWorkspace() && surface.contains(target)) return "work";
      if (
        hasPieceTray &&
        shelfContent.contains(target) &&
        target.closest(".shelf-viewport")
      )
        return "tray";
    }

    function navigate(
      surface: NavigationArea,
      delta: TablePoint,
      scale: number,
      at: TablePoint,
    ) {
      if (surface === "resize") {
        const direction = resizeDirection();
        adjustView({
          trayWidth:
            view.trayWidth + (direction * 100 * delta.x) / area.clientWidth,
        });
        return;
      }
      if (surface === "tray") {
        if (Math.abs(scale - 1) <= 0.015) trayViewport().scrollTop -= delta.y;
        else if (hasPieceTray) adjustView({ trayZoom: view.trayZoom * scale });
        return;
      }
      if (fixedBoard) return;
      const box = (
        surface === "work" ? panel.querySelector("canvas")! : board
      ).getBoundingClientRect();
      const zoom = view.fit ? 100 : view.boardZoom;
      if (scale < 1 && zoomOutToFit(zoom * scale)) return;
      const next = studioView({ boardZoom: zoom * scale }).boardZoom;
      const ratio = next / zoom;
      const x = view.fit ? 0 : view.x;
      const y = view.fit ? 0 : view.y;
      adjustView({
        fit: false,
        boardZoom: next,
        ...cameraOffset(
          x * ratio +
            (delta.x + (at.x - box.left - box.width / 2) * (1 - ratio)) /
              box.width,
          y * ratio +
            (delta.y + (at.y - box.top - box.height / 2) * (1 - ratio)) /
              box.height,
          next,
        ),
      });
    }

    function edge(at: TablePoint) {
      const dx = at.x < 24 ? 1 : innerWidth - at.x < 24 ? -1 : 0;
      const dy = at.y < 24 ? 1 : innerHeight - at.y < 24 ? -1 : 0;
      if (dx || dy) return { x: dx, y: dy };
    }

    if (!playroom)
      table.addEventListener(
        "wheel",
        (event) => {
          const target = event.target as Element;
          const area =
            navigationArea(target) ??
            (hasPieceTray &&
            shelf.contains(target) &&
            target.closest(".studio-zoom")
              ? "tray"
              : undefined);
          if (
            (area !== "board" && area !== "tray" && area !== "work") ||
            (fixedBoard && area !== "tray") ||
            !event.deltaY ||
            event.shiftKey
          )
            return;
          if (
            area === "tray" &&
            target.closest(".shelf-viewport") &&
            !event.ctrlKey &&
            !event.metaKey &&
            !gesture.active()
          )
            return;
          event.preventDefault();
          if (gesture.active()) return;
          navigate(area, { x: 0, y: 0 }, Math.exp(-event.deltaY * 0.005), {
            x: event.clientX,
            y: event.clientY,
          });
          saveView();
        },
        { passive: false },
      );

    const boardOutlines = new Map<number, Path2D>();
    function placedHit(x: number, y: number) {
      const padding =
        (hitPadding * boardWidth) / canvas.getBoundingClientRect().width;
      const width = boardWidth / grid.columns;
      const height = boardHeight / grid.rows;
      const ctx = canvas.getContext("2d")!;
      let exact: number | undefined;
      let padded: number | undefined;
      ctx.save();
      ctx.lineWidth = padding * 2;
      for (
        let row = Math.max(0, Math.floor((y - padding) / height) - 1);
        row <=
          Math.min(grid.rows - 1, Math.floor((y + padding) / height) + 1) &&
        exact === undefined;
        row++
      ) {
        for (
          let col = Math.max(0, Math.floor((x - padding) / width) - 1);
          col <=
          Math.min(grid.columns - 1, Math.floor((x + padding) / width) + 1);
          col++
        ) {
          const piece = row * grid.columns + col;
          if (!boardPlaced.has(piece)) continue;
          let outline = boardOutlines.get(piece);
          if (!outline) {
            outline = pieceOutline(cut, piece);
            boardOutlines.set(piece, outline);
          }
          if (ctx.isPointInPath(outline, x, y)) {
            exact = piece;
            break;
          }
          if (padded === undefined && ctx.isPointInStroke(outline, x, y))
            padded = piece;
        }
      }
      ctx.restore();
      return exact ?? padded;
    }

    const openWorkspace = (target: Element) =>
      !playroom &&
      !target.closest("button, input, select, a, summary") &&
      area.contains(target) &&
      !target.closest(".seeded-shelf, .studio-controls, .table-more");
    const gesture = bindTableGesture(table, {
      navigation: playroom
        ? undefined
        : {
            area: navigationArea,
            move: navigate,
            edge,
            finish: saveView,
          },
      changed: () => refreshHistory(),
      available: () => ready && !pending,
      destination: (target) =>
        board.contains(target) ||
        surface.contains(target) ||
        ((workshop ||
          (selection !== undefined && boardPlaced.has(selection))) &&
          openWorkspace(target)),
      hit(target, at, alt) {
        const extracting = (piece: number) =>
          !!(workshop && alt && (groups.group(piece)?.members.length ?? 0) > 1);
        if (surface.contains(target)) {
          const point = work.point(at);
          const piece = work.hit(point);
          if (piece === undefined) return;
          const [x, y] = groups.position(groups.group(piece)!, piece);
          const scale = work.screenScale() / units;
          return {
            piece,
            extract: extracting(piece),
            offset: { x: (point[0] - x) * scale, y: (point[1] - y) * scale },
          };
        }
        if (!playroom && board.contains(target)) {
          const { x, y } = boardPoint(at);
          const cell = placedHit(x, y);
          if (cell === undefined || (!workshop && !canLiftPlaced(cell))) return;
          const [cx, cy] = groups.center(cell);
          const scale = canvas.getBoundingClientRect().width / boardWidth;
          return {
            piece: cell,
            fixed: !canLiftPlaced(cell),
            extract: canLiftPlaced(cell) && extracting(cell),
            offset: {
              x: (x - cx / units) * scale,
              y: (y - cy / units) * scale,
            },
          };
        }
        const button = shelfHit(shelf, target, at);
        if (button) {
          const piece = Number(button.dataset.piece);
          return { piece, extract: extracting(piece) };
        }
      },
      lift(piece, extract) {
        if (boardPlaced.has(piece)) {
          const scale = canvas.getBoundingClientRect().width / boardWidth;
          const proxy = work.lift(piece, selection, scale, extract);
          carried = new Set(
            extract ? [piece] : groups.placedGroup(piece).members,
          );
          repaintBoard();
          return {
            canvas: proxy.canvas,
            restore() {
              carried = undefined;
              repaintBoard();
            },
          };
        }
        if (!groups.onShelf(piece))
          return work.lift(
            piece,
            selection,
            extract ? work.screenScale() : undefined,
            extract,
          );
        if (
          groups.group(piece)?.members.length &&
          groups.group(piece)!.members.length > 1
        )
          return work.lift(
            piece,
            selection,
            canvas.getBoundingClientRect().width / boardWidth,
            extract,
          );
        const button = shelf.querySelector<HTMLButtonElement>(
          `[data-piece="${piece}"]`,
        )!;
        const source = button.querySelector("canvas")!;
        const proxy = document.createElement("canvas");
        proxy.width = source.width;
        proxy.height = source.height;
        proxy.getContext("2d")!.drawImage(source, 0, 0);
        proxy.style.width = `${(canvas.getBoundingClientRect().width * source.width) / boardWidth}px`;
        button.classList.add("carrying");
        return {
          canvas: proxy,
          restore: () => button.classList.remove("carrying"),
        };
      },
      tap(target, at, piece, extract) {
        if (!ready || pending) return;
        if (!workshop && piece !== undefined) feedback.textContent = "";
        if (extract && piece !== undefined) takeOut(piece);
        else if (surface.contains(target)) {
          if (selection !== undefined) placeOnWork(selection, at);
          else if (piece !== undefined) {
            select(piece, false);
            work.aim(piece);
          }
        } else if (board.contains(target)) {
          if (
            piece !== undefined &&
            (selection === undefined || boardPlaced.has(selection))
          ) {
            cursor = piece;
            reportBoard();
            select(selection === piece ? undefined : piece, false);
            return;
          }
          if (!playroom && !fixedBoard && selection === undefined) {
            const now = performance.now();
            if (
              lastTap &&
              now - lastTap.time < 350 &&
              Math.hypot(at.x - lastTap.at.x, at.y - lastTap.at.y) < 20
            ) {
              lastTap = undefined;
              resetBoardView();
              return;
            }
            lastTap = { at, time: now };
          }
          placeOnBoard(selection, at);
        } else if (piece !== undefined) {
          select(selection === piece ? undefined : piece, false);
        } else if (
          selection !== undefined &&
          boardPlaced.has(selection) &&
          openWorkspace(target)
        ) {
          placeOnWork(selection, at);
        }
      },
      drop(piece, at, target, extract) {
        if (!target) return;
        const onWork = surface.contains(target) || openWorkspace(target);
        if (extract) {
          if (shelf.contains(target)) takeOut(piece);
          else if (onWork || board.contains(target))
            takeOut(piece, workspacePoint(at, board.contains(target)));
          return;
        }
        if (target && board.contains(target)) placeOnBoard(piece, at, true);
        else if (target && surface.contains(target)) placeOnWork(piece, at);
        else if (target && boardPlaced.has(piece) && openWorkspace(target))
          placeOnWork(piece, at);
      },
    });

    const refreshHistory = bindHistoryControls(
      table,
      (direction) =>
        ready && !pending && !gesture.active() && history.available(direction),
      async (direction) => {
        await apply(() => history.step(direction), true, {
          shelf: true,
          clear: true,
          message: "",
        });
      },
    );

    const turn = (steps: -1 | 1 | 2, keyboard: boolean) => {
      if (!ready || pending || gesture.active()) return;
      if (selection !== undefined)
        void apply(groups.turn(selection, steps), keyboard);
    };
    if (left && right) {
      bindTurnControl(left, -1, turn);
      bindTurnControl(right, 1, turn);
    }
    const refreshHelp = bindLiveHelp(
      root,
      () => attempt,
      owner,
      async (choices) => {
        if (pending)
          throw new Error("Wait for the current move to save, then try again.");
        await apply(
          { ...attempt, boardHelp: boardHelpSnapshot(attempt, choices) },
          true,
        );
      },
      saveTimer,
      (focused) => {
        const piece =
          focused?.closest<HTMLElement>("[data-piece]")?.dataset.piece;
        hintPiece =
          (piece === undefined ? selection : Number(piece)) ??
          hintPiece ??
          attempt.order.find(groups.onShelf);
        if (hintPiece !== undefined && pagedPlayroom) {
          const index = trayPieces().indexOf(hintPiece);
          if (index >= 0 && Math.floor(index / capacity) !== view.trayPage) {
            view.trayPage = Math.floor(index / capacity);
            refreshShelf();
          }
        }
        if (playroom) paintHint();
        repaintBoard();
        return hintPiece === undefined
          ? undefined
          : `Try ${position(hintPiece).toLowerCase()}.`;
      },
      (help) => {
        if (playroom) {
          if (!help.hints) hintPiece = undefined;
          paintHint();
        }
        if (ready) {
          paintShelf();
          if (!panel.hidden) work.paint(selection);
        }
        repaintBoard();
      },
      activity,
      {
        open: view.referenceOpen,
        change(open) {
          adjustView({ referenceOpen: open });
          saveView();
        },
      },
    );
    const tools = root.querySelector<HTMLElement>(".puzzle-actions")!;
    const helpActions = root.querySelector(".board-help-actions")!;
    const picture =
      helpActions.querySelector<HTMLButtonElement>(".picture-peek");
    tools.prepend(
      root.querySelector(".history-controls")!,
      ...helpActions.children,
    );
    addToolbarIcons(
      header.querySelector(".home")!,
      tools,
      picture ?? undefined,
      fit ?? undefined,
    );
    header.append(tools);
    if (playroom) header.after(root.querySelector(".board-hint")!);
    const reference = root.querySelector("#board-reference");
    if (reference) root.querySelector(".board-viewport")!.append(reference);
    if (hasPieceTray) {
      function layoutTray() {
        simpleStudio = studio && Boolean(trayGrip?.offsetWidth);
        table.classList.toggle("studio-fitted", simpleStudio);
        area.style.setProperty(
          "--studio-header-extra",
          `${Math.max(0, header.offsetHeight - 56)}px`,
        );
        fitTray();
      }
      layoutTray();
      const observer = new ResizeObserver(() => {
        if (table.isConnected) layoutTray();
        else observer.disconnect();
      });
      observer.observe(header);
      observer.observe(shelfContent);
    }

    table.addEventListener("keydown", (input) => {
      const event = input as KeyboardEvent;
      if (
        event.defaultPrevented ||
        workshopUI?.dialog.open ||
        (event.target instanceof Element &&
          event.target.closest("dialog[open]"))
      )
        return;
      const key = event.key.toLowerCase();
      if (
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        (event.target instanceof Element &&
          event.target.closest("input, select, textarea, [contenteditable]"))
      )
        return;
      if (key === "escape") {
        gesture.cancel();
        if (selection !== undefined) {
          const origin = pickupOrigin;
          select(undefined);
          if (origin?.isConnected) origin.focus();
        } else if (shelf.contains(event.target as Element))
          workshopUI?.resetFilters(true);
      } else if (gesture.active()) return;
      else if (!playroom && key === "w") {
        reveal(true);
        surface.focus();
        adjustView({ workOpen: true });
        saveView();
      } else if (!playroom && ["+", "=", "-", "0"].includes(key)) {
        const focused = event.target as Element;
        const area = hasPieceTray && shelf.contains(focused) ? "tray" : "board";
        if (key === "0") {
          if (area === "board") resetBoardView();
          else adjustView({ trayZoom: 100 });
        } else {
          const box = board.getBoundingClientRect();
          navigate(area, { x: 0, y: 0 }, key === "-" ? 0.9 : 1.1, {
            x: box.left + box.width / 2,
            y: box.top + box.height / 2,
          });
        }
        activity?.reference();
        saveView();
      } else if (pending) return;
      else if (
        (key === "q" || key === "e") &&
        selection !== undefined &&
        groups.turning
      ) {
        if (!event.repeat)
          turn(event.shiftKey ? 2 : key === "q" ? -1 : 1, true);
      } else return;
      event.preventDefault();
    });
    reportBoard();
    return { refreshHelp, refreshHistory };
  }
  return { markup, bind };
}
