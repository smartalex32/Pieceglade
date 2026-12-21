import {
  bindCellPlacement,
  cellPlacementMarkup,
  scanLauncher,
} from "./cell-placement";
import { homeIcon, pictureIcon } from "./appearance-shell";
import { areaBands, type SortingArea } from "./sorting-areas";
import { cameraRect, navigatorState, type BoardRect } from "./navigator-state";
import {
  bindNavigator,
  navigatorChip,
  navigatorPanel,
} from "./table-navigator";
import {
  navigatorWorkspace,
  offScreen,
  gatherWorkspace,
  type NavigatorWorkspace,
} from "./navigator-workspace";
import {
  bindHistoryControls,
  historyControls,
  type HistoryDirection,
} from "./history-controls";
import { pictureMetadata } from "./picture-metadata";
import { pictureCredit, type Artwork } from "./catalogue";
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
import { gridLabel } from "./puzzle-setup";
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
  studioChoices,
  studioTrayFilters,
  studioView,
  type StudioView,
} from "./studio-tools";
import { workArea } from "./work-area";
import {
  insideLoop,
  workshopColours,
  workshopSelection,
  workshopShapes,
} from "./workshop-selection";
import {
  bindWorkshopTools,
  workshopFilterButton,
  workshopTools,
} from "./workshop-tools";
import "./seeded-table.css";
import {
  bindLiveHelp,
  boardChoices,
  boardHelpSnapshot,
  boardMode,
  liveHelpMarkup,
} from "./play-controls";
import { effectiveLiveHelp, type LiveHelp, type PlayOwner } from "./play-rules";

// Fitted Playroom keeps grown-up tools behind More; stay open across re-renders of one attempt.
let moreFor: string | undefined;
// Touch tablets start each visit with the Navigator collapsed until it is opened.
let navigatorShown = false;

export function addToolbarIcons(
  home: Element,
  tools: Element,
  picture?: Element,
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
      picture?.matches(".picture-peek")
        ? tools.querySelector(".navigator-chip")
        : undefined,
      '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/><circle cx="12" cy="12" r="3"/>',
    ],
    [
      tools.querySelector(".studio-fit"),
      '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
    ],
    [
      tools.querySelector(".work-toggle"),
      '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 9h3v3H8zM13 12h3v3h-3z"/>',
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
  // A low-count Studio board opened in portrait can enter the fitted layout on rotation.
  const portraitStudio =
    studio &&
    touch &&
    matchMedia(
      "(orientation: portrait) and (min-width: 600px) and (min-height: 700px)",
    ).matches;
  // Studio and Workshop fit touch tablets in landscape with their settings behind the same More.
  const toolsMore =
    workshop ||
    playroom ||
    portraitStudio ||
    (!playroom &&
      touch &&
      matchMedia(
        "(orientation: landscape) and (min-width: 700px) and (min-height: 600px)",
      ).matches);
  let moreOpen = toolsMore && moreFor === initial.id;
  const groups = createTableGroups(
    cut,
    initial,
    () => currentHelp().snap,
    !playroom,
    playroom,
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
    ? workshopSelection(
        grid.count,
        (piece) => groups.group(piece)?.members ?? [piece],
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
        <button type="button" class="secondary" data-studio-view data-tray-page="${page - 1}" aria-label="Previous tray page" ${page === 0 ? "disabled" : ""}>←</button>
        <span>${pages ? page + 1 : 0} of ${pages}</span>
        <button type="button" class="secondary" data-studio-view data-tray-page="${page + 1}" aria-label="Next tray page" ${page + 1 >= pages ? "disabled" : ""}>→</button>
      </div>`
          : ""
      }
    </div>`;
  }

  const moreButton = `<button type="button" class="secondary table-more-toggle" aria-expanded="${moreOpen}" aria-controls="table-more">${workshop ? "Tools" : "More"}</button>`;
  const turnButtons = groups.turning
    ? `<button type="button" class="secondary turn-left" aria-label="Turn left" aria-describedby="turn-instructions" disabled><span aria-hidden="true">↶</span></button>
        <button type="button" class="secondary turn-right" aria-label="Turn right" aria-describedby="turn-instructions" disabled><span aria-hidden="true">↷</span></button>
        <span id="turn-instructions">Tap to turn a quarter. Hold for a half turn. On a keyboard, use Q / E or Shift + Q / E.</span>`
    : "";
  const markup = `<section class="table seeded-table${studio ? " studio-table" : workshop ? " advanced-table workshop-table" : ""}${playroom ? " playroom-table" : ""}${scatter ? " seeded-playroom" : ""}${pagedPlayroom ? " playroom-paged" : ""}${hasPieceTray ? " piece-tray-table" : ""}"${studio && grid.count <= 48 ? " data-large-dock-pieces" : ""}>
    ${header}
    <div class="seeded-play-area"${smallPlayroom ? " data-small-playroom" : ""}>
      <section class="seeded-shelf" aria-label="Loose pieces">${pagedPlayroom ? '<h2 class="playroom-tray-title">Pieces</h2>' : ""}${playroom || toolsMore ? "" : scanLauncher}${
        hasPieceTray
          ? `<div class="studio-tray-card">
        ${studioChoices("tray")}
        <div class="shelf-content">${shelfMarkup()}</div>
        <span class="studio-tray-grip" role="separator" tabindex="0" aria-label="Resize tray" aria-orientation="vertical" aria-valuemin="24" aria-valuemax="48"></span>
      </div>
      ${studioTrayFilters()}
      <label class="studio-resize"><span>Tray width</span><input aria-label="Tray width" name="trayWidth" type="range" min="24" max="48" step="1"></label>
      <p class="visually-hidden studio-tray-page-status" role="status" aria-label="Tray page"></p>`
          : `<div class="shelf-content">${shelfMarkup()}</div>`
      }</section>
      <div class="seeded-surfaces">
      <div class="seeded-board-frame" role="region" aria-label="Board">
        ${playroom ? "" : `<div class="studio-picture-toggle puzzle-toolbar">${navigatorChip}${fixedBoard ? "" : '<button type="button" class="secondary studio-fit" aria-disabled="true">Fit board</button><output class="visually-hidden" aria-label="Board zoom" data-zoom-value="boardZoom"></output>'}${workshop ? workshopFilterButton : ""}${toolsMore ? `${studio ? turnButtons : ""}${moreButton}` : ""}</div>`}
        <div class="board-viewport">
        <button type="button" class="seeded-board" ${playroom ? "" : "data-studio-view"} disabled aria-label="Puzzle board" aria-describedby="board-instructions board-position" data-cut="${cutDigest(cut)}">
          <span class="board-layer"><canvas width="${boardWidth}" height="${boardHeight}" aria-hidden="true"></canvas>${workshop ? `<canvas class="workshop-board-selection" width="${boardWidth}" height="${boardHeight}" aria-hidden="true"></canvas>` : ""}<span class="spatial-cursor board-cursor" aria-hidden="true"></span></span>
        </button>
        ${playroom ? "" : '<p class="frame-status" role="status" hidden>Frame locked</p>'}
        </div>
        ${studio ? studioChoices("board", false) : ""}
        <p id="board-position" class="visually-hidden" role="status"></p>
      </div>
      <section id="group-work-area" aria-label="Work area" hidden>
      ${workshop ? '<div class="workshop-move-prompt" hidden><span id="workshop-move-instructions">Choose a destination on the work surface.</span><button type="button" class="secondary">Cancel move</button></div>' : ""}
      <button type="button" class="work-surface" aria-label="Work surface" aria-describedby="work-instructions work-position">
        <canvas width="${boardWidth}" height="${boardHeight}" aria-hidden="true"></canvas><span class="spatial-cursor work-cursor" aria-hidden="true"></span>
      </button>
      ${workshop ? '<section class="sorting-area-list" aria-label="Sorting areas" hidden></section>' : ""}
      <p id="work-position" class="visually-hidden" role="status"></p>
      </section>
      </div>
    </div>
    ${workshop ? workshopTools(turnButtons) : ""}
    ${playroom ? `<div class="playroom-toolbar puzzle-toolbar">${turnButtons}${moreButton}</div>` : ""}
    ${toolsMore ? `<div class="table-status">${playroom ? '<p class="group-feedback visually-hidden" role="status"></p>' : workshop ? "" : '<p class="group-feedback" role="status"></p>'}${workshop ? "" : '<p class="connected-count" role="status"></p>'}${save}</div><div id="table-more" class="table-more" role="region" aria-label="More table tools" ${moreOpen ? "" : "hidden"}>${studio || workshop ? `<div class="studio-more-heading"><h2>${workshop ? "Table tools" : "More"}</h2>` : ""}<button type="button" class="secondary table-more-close">${workshop ? "Close tools" : "Close More"}</button>${studio || workshop ? "</div>" : ""}` : ""}
    ${studio && toolsMore ? '<section class="studio-more-pieces"><h3 class="studio-more-label">Pieces</h3>' : ""}
    <div class="group-tools" role="group" aria-label="Piece controls">
      ${historyControls}
      ${playroom ? "" : `<button type="button" class="secondary work-toggle" ${studio ? "data-studio-view" : ""} aria-expanded="false" aria-controls="group-work-area">Work area</button>`}
      ${workshop || toolsMore ? "" : turnButtons}
      ${workshop ? "" : '<button type="button" class="secondary clear-group-selection" hidden>Clear selection</button>'}

      ${playroom || workshop ? "" : '<button type="button" class="secondary group-lock" disabled>Lock placed group</button>'}
      ${toolsMore || workshop ? "" : '<p class="connected-count" role="status"></p>'}
      ${workshop || toolsMore ? "" : '<p class="group-feedback" role="status"></p>'}
    </div>
    <div class="work-details" hidden>
      <div class="staged-picker" hidden><label for="staged-piece">Piece in work area</label> <select id="staged-piece" name="staged-piece"></select></div>
      ${studio ? '<p class="studio-work-cue" aria-hidden="true">Drag pieces here to work on them.</p>' : ""}
      <p id="work-instructions"${workshop ? ' class="visually-hidden"' : ""}>${workshop ? "Drag a piece or group here. Tap a piece to select it, or hold on empty felt and draw a loop." : "Drag a piece or group here, or select it and tap here to set it down."} Set it beside a matching neighbour to join them. Use arrows to aim, Shift + arrows for larger steps, and Enter to set down. Escape clears the selection.${studio ? " When pieces are staged, Tab to the piece chooser to select one." : ""}</p>
    </div>
    ${cellPlacementMarkup(grid.rows, grid.columns, groups.turning, playroom || toolsMore)}
    ${studio && toolsMore ? "</section>" : ""}
    <div>${studio && toolsMore ? '<h3 class="studio-more-label">Help</h3>' : ""}<p id="board-instructions">Drag a piece or group to its space, or select it and tap its space. Use Tab or arrows in the tray and Space or Enter to pick up. On the board, use arrows to aim and Space or Enter to place. Escape returns a held piece. H gives a hint.${playroom ? "" : " W opens the work area. G toggles the ghost picture."}${fixedBoard ? "" : " Pinch or scroll to zoom, and press 0 to fit the board. Hold Space and drag to pan."}${playroom ? "" : " Press N for Navigator."}${workshop ? " A adds a piece to the selection. Ctrl or Command + A adds matches, and adding Shift selects only matches. T sends the selection to the tray. L locks or unlocks." : ""}</p>
      <p class="table-rule-summary">${gridLabel(grid)} · ${mode} · Turning ${groups.turning ? "on" : "off"}</p>
      ${liveHelpMarkup(art, attempt)}
      ${toolsMore ? "" : save}
      ${pictureCredit(art)}
    </div>
    ${toolsMore ? "</div>" : ""}${playroom ? "" : navigatorPanel}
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
    const moreToggle =
      root.querySelector<HTMLButtonElement>(".table-more-toggle");
    const more = root.querySelector<HTMLElement>("#table-more");
    const closeMore =
      more?.querySelector<HTMLButtonElement>(".table-more-close");
    const setMore = (open: boolean, restoreFocus = true) => {
      moreOpen = open;
      moreFor = open ? initial.id : undefined;
      more!.hidden = !open;
      moreToggle!.setAttribute("aria-expanded", String(open));
      const fixed = getComputedStyle(more!).position === "fixed";
      if (
        open &&
        (playroom ||
          (more!.parentElement === moreToggle!.parentElement &&
            (studio || workshop)))
      ) {
        closeMore!.focus({ preventScroll: true });
        more!.scrollTop = 0;
      } else if (open && !fixed) {
        more!.scrollIntoView({ block: "nearest" });
      } else if (!open && restoreFocus) {
        moreToggle!.focus({ preventScroll: true });
      }
    };
    moreToggle?.addEventListener("click", () => setMore(!moreOpen));
    moreToggle?.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || !moreOpen) return;
      event.preventDefault();
      setMore(false);
    });
    closeMore?.addEventListener("click", () => setMore(false));
    more?.addEventListener("keydown", (event) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        moreToggle?.hidden ||
        (event.target as Element).closest("dialog[open]")
      )
        return;
      event.preventDefault();
      setMore(false);
    });
    const shelf = root.querySelector<HTMLElement>(".seeded-shelf")!;
    const shelfContent = shelf.querySelector<HTMLElement>(".shelf-content")!;
    const board = root.querySelector<HTMLButtonElement>(".seeded-board")!;
    const canvas = board.querySelector("canvas")!;
    const layer = board.querySelector<HTMLElement>(".board-layer")!;
    const frameStatus = root.querySelector<HTMLElement>(".frame-status");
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
    const zoomOutputs =
      root.querySelectorAll<HTMLOutputElement>("[data-zoom-value]");
    const feltButtons =
      root.querySelectorAll<HTMLButtonElement>("[data-felt-choice]");
    const filterButtons =
      shelf.querySelectorAll<HTMLButtonElement>("[data-filter]");
    let carried: ReadonlySet<number> | undefined;
    let navigator: ReturnType<typeof bindNavigator> | undefined;
    let workspace: NavigatorWorkspace[] = [];
    const camera = () =>
      view.fit
        ? cameraRect(1, 0, 0)
        : cameraRect(view.boardZoom / 100, view.x, view.y);
    const savedNavigator = () => navigatorState(view.navigator);
    const navigatorSettings = () => {
      const settings = savedNavigator();
      // A saved open card would cover the tray on touch until it is opened on purpose.
      return touch && !navigatorShown ? { ...settings, open: false } : settings;
    };
    function navigatorAfterFind(close: boolean) {
      const settings = savedNavigator();
      return { ...settings, open: settings.open && !close };
    }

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
    function panNavigator(x: number, y: number) {
      const rect = camera();
      const boardZoom = view.fit ? 100 : view.boardZoom;
      adjustView({
        fit: false,
        boardZoom,
        ...cameraOffset(
          (view.fit ? 0 : view.x) - x / rect.width,
          (view.fit ? 0 : view.y) - y / rect.height,
          boardZoom,
        ),
      });
    }

    function paintNavigator() {
      if (!navigator) return;
      const rect = camera();
      navigator.setPieces(
        boardPlaced,
        navigatorSettings().open
          ? workspace.flatMap(({ pieces }) =>
              pieces.map((piece) => ({
                ...piece,
                outside: offScreen(piece, rect),
              })),
            )
          : [],
      );
      navigator.setAreas(groups.areas());
      navigator.paint();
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
      table.dataset.felt = view.felt;
      fit?.setAttribute("aria-disabled", String(boardFits()));
      if (trayWidth) trayWidth.value = String(view.trayWidth);
      if (trayGrip) {
        const width = Math.round(view.trayWidth);
        trayGrip.setAttribute("aria-valuenow", String(width));
        trayGrip.setAttribute("aria-valuetext", `${width}%`);
      }
      for (const output of zoomOutputs) {
        const value =
          output.dataset.zoomValue === "boardZoom" && view.fit
            ? 100
            : view[output.dataset.zoomValue as "boardZoom" | "trayZoom"];
        output.value = `${Math.round(value)}%`;
      }
      for (const button of feltButtons)
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.feltChoice === view.felt),
        );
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
      paintNavigator();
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
          table.querySelector<HTMLButtonElement>("[data-workshop-filters]")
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
    if (!playroom) paintView();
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
    table.addEventListener("click", (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>(
        "[data-zoom], [data-filter], [data-felt-choice]",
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
      } else if (button.dataset.feltChoice) {
        adjustView({ felt: button.dataset.feltChoice as StudioView["felt"] });
      } else {
        adjustView({ trayZoom: view.trayZoom + Number(button.dataset.step) });
      }
      saveView();
    });
    const cursorMarker = board.querySelector<HTMLElement>(".board-cursor")!;
    const boardFeedback = root.querySelector("#board-position")!;
    const feedback = root.querySelector(".group-feedback")!;
    const connected = root.querySelector(".connected-count")!;
    const left = root.querySelector<HTMLButtonElement>(".turn-left");
    const right = root.querySelector<HTMLButtonElement>(".turn-right");
    const lock = root.querySelector<HTMLButtonElement>(".group-lock");
    const snap = root.querySelector<HTMLSelectElement>('[name="snap"]')!;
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
      sorting?.selected,
      workshop ? visibleLoose : undefined,
    );
    let cursor = 0;
    let selection: number | undefined;
    let pickupOrigin: HTMLElement | undefined;
    let ready = false;
    let pending = false;
    let boardPlaced = placed;
    let hintPiece: number | undefined;
    let workshopMember: number | undefined;
    let movingSelection = false;
    const movePrompt = panel.querySelector<HTMLElement>(
      ".workshop-move-prompt",
    );
    const batch = root.querySelector<HTMLElement>(".workshop-batch");
    const actionButton = (action: string) =>
      batch?.querySelector<HTMLButtonElement>(
        `[data-workshop-action="${action}"]`,
      );
    function setMovingSelection(moving: boolean) {
      movingSelection = moving;
      if (movePrompt) movePrompt.hidden = !moving;
      surface.setAttribute(
        "aria-describedby",
        "work-instructions work-position" +
          (moving ? " workshop-move-instructions" : ""),
      );
    }
    function cancelMove() {
      setMovingSelection(false);
      (moreOpen ? actionButton("move") : moreToggle)?.focus();
    }
    movePrompt?.querySelector("button")?.addEventListener("click", cancelMove);
    const workshopUI =
      sorting &&
      bindWorkshopTools(
        root,
        sorting,
        (filters) => {
          if (filters) {
            sorting.choose(
              [...sorting.selected].filter(
                (piece) => boardPlaced.has(piece) || visibleLoose(piece),
              ),
              false,
            );
            workshopPage = 0;
            view.trayScroll = 0;
            refreshShelf();
            reportGroups();
          }
          syncWorkshop(filters);
        },
        () => ready && !pending && !gesture.active(),
      );
    root
      .querySelector(".workshop-filter-toggle")
      ?.addEventListener("click", () => {
        if (moreOpen && workshopUI?.dialog.open) setMore(false, false);
      });
    for (const button of root.querySelectorAll(
      "[data-workshop-add], [data-workshop-loop]",
    ))
      button.addEventListener("click", () => {
        if (moreOpen) setMore(false);
      });
    const selectionCanvas = board.querySelector<HTMLCanvasElement>(
      ".workshop-board-selection",
    );
    function paintWorkshopBoard() {
      if (!selectionCanvas || !sorting) return;
      const context = selectionCanvas.getContext("2d")!;
      context.clearRect(0, 0, boardWidth, boardHeight);
      const seen = new Set<number>();
      for (const piece of sorting.selected) {
        if (!boardPlaced.has(piece) || carried?.has(piece) || seen.has(piece))
          continue;
        const members = groups.placedGroup(piece).members;
        for (const member of members) seen.add(member);
        strokeWorkshopSelection(
          context,
          members.length > 1
            ? groupPaths(cut, members).outline
            : pieceOutline(cut, piece),
        );
      }
    }
    function updateSelectionControls(piece: number | undefined) {
      selection = piece;
      if (clear) clear.hidden = piece === undefined;
      for (const button of shelf.querySelectorAll<HTMLButtonElement>(
        "[data-piece]",
      ))
        button.setAttribute(
          "aria-pressed",
          String(
            sorting
              ? sorting.selected.has(Number(button.dataset.piece))
              : Number(button.dataset.piece) === piece,
          ),
        );
      picker.value = piece === undefined ? "" : String(piece);
      if (left && right)
        left.disabled = right.disabled = piece === undefined || !ready;
      if (!panel.hidden) work.paint(selection);
    }
    function syncWorkshop(filters = false) {
      if (!sorting) return;
      const first = sorting.selected.values().next().value;
      if (first === undefined && movingSelection) setMovingSelection(false);
      const unit =
        first !== undefined &&
        sorting.selected.size === (groups.group(first)?.members.length ?? 1);
      if (workshopMember === undefined || !sorting.selected.has(workshopMember))
        workshopMember = first;
      updateSelectionControls(unit ? workshopMember : undefined);
      if (left && right)
        left.disabled = right.disabled =
          !ready ||
          ![...sorting.selected].some((piece) => !boardPlaced.has(piece));
      if (batch) {
        batch.hidden = !sorting.selected.size;
        const member =
          workshopMember === undefined
            ? undefined
            : groups.group(workshopMember);
        const extract = actionButton("extract")!;
        extract.setAttribute(
          "aria-disabled",
          String(
            !unit ||
              !member ||
              member.members.length < 2 ||
              member.status === "locked",
          ),
        );
        const lockSelection = actionButton("lock")!;
        const hasPlaced = [...sorting.selected].some((piece) =>
          boardPlaced.has(piece),
        );
        if (!hasPlaced && document.activeElement === lockSelection)
          actionButton("move")?.focus();
        lockSelection.hidden = !hasPlaced;
        lockSelection.textContent = [...sorting.selected].some(canLiftPlaced)
          ? "Lock"
          : "Unlock";
      }
      paintWorkshopBoard();
      workshopUI?.paint(filters);
    }
    function chooseWorkshop(piece: number, additive = false) {
      if (movingSelection) setMovingSelection(false);
      workshopMember = piece;
      sorting?.toggle(piece, additive || workshopUI?.adding() === true);
      if (boardPlaced.has(piece)) {
        cursor = piece;
        reportBoard();
      } else work.aim(piece);
      syncWorkshop();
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
            locked: attempt.layout?.groups
              .filter((group) => group.status === "locked")
              .map((group) => group.members),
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
        if (studio)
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
      if (sorting) {
        sorting.choose(piece === undefined ? [] : [piece], false);
        syncWorkshop();
      } else updateSelectionControls(piece);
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
      if (frameStatus) frameStatus.hidden = !groups.frameLocked();
      const col = cursor % grid.columns;
      const row = Math.floor(cursor / grid.columns);
      cursorMarker.style.left = `${(100 * cut.x[col]) / units / boardWidth}%`;
      cursorMarker.style.top = `${(100 * cut.y[row]) / units / boardHeight}%`;
      cursorMarker.style.width = `${(100 * (cut.x[col + 1] - cut.x[col])) / units / boardWidth}%`;
      cursorMarker.style.height = `${(100 * (cut.y[row + 1] - cut.y[row])) / units / boardHeight}%`;
      const navigator = root.querySelector<HTMLElement>(
        ".board-reference-marker",
      );
      if (navigator) {
        navigator.style.left = cursorMarker.style.left;
        navigator.style.top = cursorMarker.style.top;
        navigator.style.width = cursorMarker.style.width;
        navigator.style.height = cursorMarker.style.height;
      }
      const locked = groups.group(cursor)?.status === "locked";
      const positionText = `${position(cursor)}${boardPlaced.has(cursor) ? (locked ? " · locked" : " · placed") : ""}`;
      if (announce && boardFeedback.textContent !== positionText)
        boardFeedback.textContent = positionText;
      if (lock) {
        lock.disabled = !boardPlaced.has(cursor);
        lock.textContent = locked ? "Unlock placed group" : "Lock placed group";
      }
    }

    const areaDialog =
      table.querySelector<HTMLDialogElement>("#workshop-areas");
    const areaForm = areaDialog?.querySelector("form")!;
    const areaDestination = areaForm?.querySelector<HTMLSelectElement>(
      '[name="destination"]',
    )!;
    const areaName =
      areaForm?.querySelector<HTMLInputElement>('[name="name"]')!;
    const areaBand =
      areaForm?.querySelector<HTMLSelectElement>('[name="band"]')!;
    const areaFields = areaForm?.querySelector("fieldset")!;
    const areaStatus = areaForm?.querySelector('[role="status"]')!;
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

    function findArea(area: SortingArea, closeNavigator = true) {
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
          ...navigatorAfterFind(closeNavigator),
          mode: "Workspace",
        },
      });
      if (closeNavigator) {
        surface.scrollIntoView({ block: "nearest" });
        areaList
          ?.querySelector<HTMLButtonElement>(
            `[data-area-toggle="${groups.areas().indexOf(area)}"]`,
          )
          ?.focus({ preventScroll: true });
        saveView();
      }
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
        (areaDialog?.open ? areaStatus : feedback).textContent = message;
        return false;
      }
      areaDialog?.close();
      findArea(result.area, false);
      void apply(result.attempt, keyboard, {
        message:
          `${result.count} filed in ${result.area.name}.` +
          skipped(ignored, "locked"),
      });
      return true;
    }

    let areaPieces: ReadonlySet<number> | undefined;
    function openAreaDialog(
      pieces: ReadonlySet<number> | undefined = sorting?.selected,
    ) {
      if (!areaDialog) return;
      areaPieces = pieces;
      areaForm.reset();
      areaDialog.classList.remove("workshop-tall");
      areaDialog
        .querySelector("[data-area-height]")
        ?.setAttribute("aria-expanded", "false");
      areaStatus.textContent = "";
      areaDestination.replaceChildren(
        new Option("New sorting area", ""),
        ...groups
          .areas()
          .map((area, index) => new Option(area.name, String(index))),
      );
      areaFields.disabled = areaFields.hidden = false;
      areaDialog.showModal();
      areaName.focus();
    }

    areaDestination?.addEventListener("change", () => {
      areaFields.disabled = areaFields.hidden = areaDestination.value !== "";
      areaStatus.textContent = "";
    });
    areaDialog?.addEventListener("focusin", ({ target }) => {
      if (
        target instanceof HTMLElement &&
        target.closest(".sorting-area-fields")
      )
        requestAnimationFrame(() => {
          if (document.activeElement === target)
            target.scrollIntoView({ block: "nearest", inline: "nearest" });
        });
    });
    areaDialog
      ?.querySelector("[data-area-height]")
      ?.addEventListener("click", (event) => {
        const tall = areaDialog.classList.toggle("workshop-tall");
        if (tall) areaForm.querySelector(".sorting-area-fields")!.scrollTop = 0;
        (event.currentTarget as HTMLButtonElement).setAttribute(
          "aria-expanded",
          String(tall),
        );
      });
    areaForm
      ?.querySelector("[data-area-cancel]")
      ?.addEventListener("click", () => areaDialog?.close());
    areaForm?.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!areaPieces?.size || pending || gesture.active()) return;
      const name = areaName.value.trim();
      const existing =
        areaDestination.value === ""
          ? undefined
          : groups.areas()[Number(areaDestination.value)];
      if (!existing && !name) {
        areaStatus.textContent = "Enter a name for the sorting area.";
        areaName.focus();
        return;
      }
      if (
        !existing &&
        groups
          .areas()
          .some((area) => area.name.toLowerCase() === name.toLowerCase())
      ) {
        areaStatus.textContent = "An area already uses this name.";
        areaName.focus();
        return;
      }
      fileSelection(
        areaPieces,
        existing ?? { name, band: areaBand.value as SortingArea["band"] },
        true,
      );
    });

    const cellPlacement = bindCellPlacement(
      table.querySelector<HTMLDetailsElement>(".cell-placement")!,
      cut,
      initial.order,
      groups,
      () => boardPlaced,
      pictureMetadata[art.id]?.description,
      async (piece, target, announce) => {
        if (!ready || pending || gesture.active() || boardPlaced.has(piece))
          return;
        const next = groups.place(piece, target);
        const cell = position(target).toLowerCase();
        if (next) {
          activity?.board();
          await apply(next, true, { shelf: true, clear: true, cell });
          if (cellPlacement.scanDialog.open && boardPlaced.has(piece))
            announce();
          else if (board.isConnected && !boardPlaced.has(piece))
            announce(
              "Couldn’t place the piece. Try again after the current move saves.",
            );
          return;
        }

        const reason = groups.rotation(piece)
          ? `Turn it upright before placing at ${cell}.`
          : boardPlaced.has(target)
            ? `The cell at ${cell} is occupied.`
            : `It doesn’t fit at ${cell}.`;
        if (!groups.onShelf(piece)) {
          await apply(groups.sendToTray(new Set([piece])), true, {
            shelf: true,
            clear: true,
          });
          if (!groups.onShelf(piece)) {
            announce(`${reason} Couldn’t return it to the tray. Try again.`);
            return;
          }
        } else select(undefined, false);
        announce(`${reason} Back in the tray.`);
      },
      async (piece) => {
        if (ready && !pending && !gesture.active() && !boardPlaced.has(piece)) {
          await apply(groups.turn(piece, 1), true, {
            shelf: true,
            clear: true,
            message: "",
          });
          cellPlacement.announcePiece();
        }
      },
      {
        launcher: table.querySelector<HTMLButtonElement>(".scan-launcher")!,
        toolbar: () =>
          table
            .querySelector<HTMLButtonElement>(".table-header .home")!
            .focus(),
        canAct: () => ready && !pending && !gesture.active(),
        select: (piece) => {
          if (sorting) {
            if (movingSelection) setMovingSelection(false);
            workshopMember = piece;
            sorting.choose([piece], true);
            syncWorkshop();
          } else select(piece);
        },
        area: sorting
          ? {
              pieces: (piece) =>
                new Set(
                  sorting.selected.has(piece)
                    ? sorting.selected
                    : (groups.group(piece)?.members ?? [piece]),
                ),
              open: openAreaDialog,
            }
          : undefined,
      },
    );

    function reportGroups() {
      if (!playroom)
        workspace = navigatorWorkspace(
          cut,
          groups,
          groups.staged().filter((group) => !groups.areaOf(group.members[0])),
        );
      paintAreaList();
      paintNavigator();
      const { connected: count } = groupProgress(attempt.layout?.groups ?? []);
      const progress = `${count} connected${workshop ? "" : " off the board"}`;
      if (connected.textContent !== progress) connected.textContent = progress;
      if (studio) connected.toggleAttribute("data-empty", count === 0);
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
      if ((simpleStudio || workshop) && moreOpen) setMore(false, false);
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
        paintNavigator();
        board.disabled = false;
        repaintBoard();
        const colours = attempt.photoColours ?? workshopColours(image, cut);
        cellPlacement.setColours(colours);
        if (sorting) {
          syncWorkshop(true);
        }
        paintShelf();
        if (!sorting) select(selection, false);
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
        !playroom &&
        typeof next !== "function" &&
        (attempt.studio || next.studio || viewDirty())
      )
        next = { ...next, studio: view };
      refreshHistory();
      const previouslyFocused = document.activeElement;
      snap.disabled = picker.disabled = true;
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
        if (changedBoard || lock) repaintBoard();
        if (sorting && (changedBoard || changedLayout)) sorting.reconcile();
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
        cellPlacement.report(!!options.cell);
        if (sorting && !options.clear) syncWorkshop();
        else select(options.clear ? undefined : selection, false);
        if (options.message !== undefined)
          feedback.textContent = options.message;
        else if (selection !== undefined)
          feedback.textContent = `${position(selection)} piece${orientation(selection)} selected.`;
        if (changedBoard || lock) reportBoard(!options.cell);
        snap.disabled = picker.disabled = false;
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
        snap.disabled = picker.disabled = false;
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
        if (workshop) syncWorkshop();
        else select(undefined, false);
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
      if (workshop)
        chooseWorkshop(piece, event.shiftKey || event.metaKey || event.ctrlKey);
      else {
        select(selection === piece ? undefined : piece);
        if (selection !== undefined) pickupOrigin = button;
      }
      if (selection !== undefined && !workshopUI?.adding()) board.focus();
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
      if (key === "a" && workshop) {
        event.preventDefault();
        if (!event.repeat && !pending) {
          const piece = Number(event.target.dataset.piece);
          if (!sorting?.selected.has(piece)) chooseWorkshop(piece, true);
        }
        return;
      }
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
      const additive =
        event.shiftKey ||
        event.metaKey ||
        event.ctrlKey ||
        workshopUI?.adding();
      if (workshop && additive && boardPlaced.has(cursor))
        chooseWorkshop(cursor, true);
      else if (selection !== undefined && !boardPlaced.has(selection))
        placeOnBoard(selection);
      else if (workshop && boardPlaced.has(cursor)) chooseWorkshop(cursor);
      else if (canLiftPlaced(cursor)) {
        select(selection === cursor ? undefined : cursor);
        if (selection !== undefined) pickupOrigin = board;
      }
    });

    picker.addEventListener("change", () => {
      const piece = picker.value === "" ? undefined : Number(picker.value);
      if (workshop && piece !== undefined) chooseWorkshop(piece);
      else {
        select(piece);
        if (piece !== undefined) pickupOrigin = picker;
      }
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

    function moveSelection(source: number, at?: TablePoint, onBoard = false) {
      if (!sorting?.selected.has(source)) return;
      const destination = workspacePoint(at, onBoard);
      const area = !onBoard && groups.areaAt(destination);
      if (area) {
        if (fileSelection(sorting.selected, area, !at))
          setMovingSelection(false);
        return;
      }
      const trayPoints = new Map(
        [...shelf.querySelectorAll<HTMLButtonElement>("[data-piece]")].map(
          (button) => {
            const box = button.getBoundingClientRect();
            return [
              Number(button.dataset.piece),
              workspacePoint({
                x: box.left + box.width / 2,
                y: box.top + box.height / 2,
              }),
            ];
          },
        ),
      );
      const ignored = [...sorting.selected].filter(
        (id) => groups.group(id)?.status === "locked",
      );
      const next = groups.translated(
        sorting.selected,
        source,
        destination,
        trayPoints,
      );
      if (!next) {
        feedback.textContent =
          ignored.length === sorting.selected.size
            ? skipped(ignored, "locked").trim()
            : "The selection does not fit there.";
        return;
      }
      openWork();
      setMovingSelection(false);
      void apply(next, !at, {
        message: "Selection moved." + skipped(ignored, "locked"),
      });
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
      if (
        sorting?.selected.size &&
        workshopMember !== undefined &&
        (movingSelection || selection === undefined)
      )
        moveSelection(workshopMember);
      else if (selection !== undefined) placeOnWork(selection);
    });

    function navigationArea(target: Element): NavigationArea | undefined {
      if (navigator?.map.contains(target)) return "navigator";
      if (navigator?.handle.contains(target)) return "navigator-move";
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
      if (surface === "navigator" || surface === "navigator-move") {
        if (scale === 1) {
          if (surface === "navigator") navigator?.move(delta);
          else navigator?.movePanel(delta);
        }
        return;
      }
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
      !target.closest(
        ".seeded-shelf, .studio-controls, .table-navigator, .table-more",
      );
    const loopCanvas = table.querySelector<HTMLCanvasElement>(".workshop-loop");
    let loopSurface: HTMLElement;
    function drawLoop(points?: readonly TablePoint[]) {
      if (!loopCanvas) return;
      loopCanvas.hidden = !points;
      if (!points) return;
      const { devicePixelRatio: ratio } = window;
      if (
        loopCanvas.width !== Math.round(innerWidth * ratio) ||
        loopCanvas.height !== Math.round(innerHeight * ratio)
      ) {
        loopCanvas.width = Math.round(innerWidth * ratio);
        loopCanvas.height = Math.round(innerHeight * ratio);
        loopCanvas.style.width = `${innerWidth}px`;
        loopCanvas.style.height = `${innerHeight}px`;
      }
      const ctx = loopCanvas.getContext("2d")!;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (const { x, y } of points.slice(1)) ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fillStyle = "#ffc93c28";
      ctx.fill();
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#232a45";
      ctx.stroke();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#ffc93c";
      ctx.setLineDash([7, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const gesture = bindTableGesture(table, {
      loop: sorting && {
        eligible(target, touch) {
          if (surface.contains(target)) {
            loopSurface = surface;
            return touch || !!workshopUI?.looping() || !sharedWorkspace();
          }
          if (board.contains(target)) {
            loopSurface = board;
            return touch || !!workshopUI?.looping();
          }
          return false;
        },
        preview: drawLoop,
        finish(points, additive) {
          const bounds = loopSurface.getBoundingClientRect();
          const art = canvas.getBoundingClientRect();
          const candidates =
            loopSurface === surface
              ? work.piecePoints()
              : [...boardPlaced].filter(canLiftPlaced).map((piece) => {
                  const [x, y] = groups.center(piece);
                  return {
                    piece,
                    x: art.left + (art.width * x) / units / boardWidth,
                    y: art.top + (art.height * y) / units / boardHeight,
                  };
                });
          sorting.choose(
            candidates
              .filter(
                ({ x, y }) =>
                  x >= bounds.left &&
                  x <= bounds.right &&
                  y >= bounds.top &&
                  y <= bounds.bottom &&
                  insideLoop({ x, y }, points),
              )
              .map(({ piece }) => piece),
            additive || workshopUI?.adding() === true,
          );
          syncWorkshop();
        },
      },
      navigation: playroom
        ? undefined
        : {
            area: navigationArea,
            move: navigate,
            edge,
            start: (area) => {
              if (area === "navigator") navigator?.start();
            },
            finish: () => {
              navigator?.finish();
              saveView();
            },
          },
      proxyMoved: (proxy) => navigator?.avoid(proxy),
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
      tap(target, at, piece, additive, extract) {
        if (!ready || pending) return;
        if (!workshop && piece !== undefined) feedback.textContent = "";
        if (navigator?.map.contains(target)) navigator.tap(at);
        else if (navigator?.handle.contains(target)) navigator.nextCorner();
        else if (extract && piece !== undefined) takeOut(piece);
        else if (workshop && piece !== undefined && !movingSelection)
          chooseWorkshop(piece, additive);
        else if (workshop && sorting?.selected.size) {
          if (
            workshopMember !== undefined &&
            !additive &&
            (movingSelection || !workshopUI?.adding()) &&
            ((surface.contains(target) &&
              (movingSelection ||
                selection === undefined ||
                groups.areaAt(work.point(at)))) ||
              (movingSelection && openWorkspace(target)))
          ) {
            moveSelection(workshopMember, at);
            return;
          }
          if (
            board.contains(target) &&
            selection !== undefined &&
            !boardPlaced.has(selection) &&
            !additive &&
            !workshopUI?.adding() &&
            placeOnBoard(selection, at)
          )
            return;
          setMovingSelection(false);
          sorting.selected.clear();
          syncWorkshop();
        } else if (surface.contains(target)) {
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
        if (
          sorting?.selected.has(piece) &&
          sorting.selected.size > (groups.group(piece)?.members.length ?? 1)
        ) {
          if (shelf.contains(target)) organise("tray");
          else if (onWork || board.contains(target))
            moveSelection(piece, at, board.contains(target));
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
      if (sorting?.selected.size) {
        void apply(groups.batchTurn(sorting.selected, steps), keyboard);
      } else if (selection !== undefined)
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
        const next =
          choices.snap === boardChoices(attempt).snap
            ? attempt
            : groups.setSnap(choices.snap);
        await apply(
          { ...next, boardHelp: boardHelpSnapshot(next, choices) },
          true,
        );
      },
      saveTimer,
      (focused) => {
        const piece =
          focused?.closest<HTMLElement>("[data-piece]")?.dataset.piece;
        hintPiece =
          (piece === undefined ? selection : Number(piece)) ??
          (pagedPlayroom
            ? trayPieces()[view.trayPage * capacity]
            : undefined) ??
          attempt.order.find(groups.onShelf) ??
          groups.staged()[0]?.members[0];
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
        repaintBoard();
      },
      activity,
      studio
        ? {
            open: view.referenceOpen,
            change(open) {
              adjustView({ referenceOpen: open });
              if (simpleStudio) fitTray();
              saveView();
            },
          }
        : undefined,
    );
    if (playroom) {
      const tools = table.querySelector(".playroom-toolbar")!;
      tools.prepend(
        table.querySelector(".history-controls")!,
        table.querySelector(".piece-hint")!,
      );
      addToolbarIcons(header.querySelector(".home")!, tools);
      header.append(tools);
      header.after(table.querySelector(".board-hint")!);
    }
    if (studio) {
      const reference = root.querySelector<HTMLElement>("#board-reference")!;
      const picture = root.querySelector<HTMLButtonElement>(".picture-peek")!;
      picture.setAttribute("data-studio-view", "");
      const tools = root.querySelector(".studio-picture-toggle")!;
      tools.prepend(root.querySelector(".history-controls")!);
      if (moreToggle) moreToggle.before(picture, toggle);
      else tools.append(picture, toggle);
      addToolbarIcons(header.querySelector(".home")!, tools, picture);
      header.append(tools);
      const close = document.createElement("button");
      close.type = "button";
      close.className = "studio-picture-close";
      close.setAttribute("data-studio-view", "");
      close.setAttribute("aria-label", "Close reference picture");
      close.innerHTML =
        '<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="m6 6 12 12M18 6 6 18"/></svg>';
      close.addEventListener("click", () => {
        if (gesture.active()) return;
        picture.click();
        picture.focus({ preventScroll: true });
      });
      reference.append(close);
      root.querySelector(".board-viewport")!.append(reference);
    }
    if (workshop) {
      const tools = root.querySelector<HTMLElement>(".studio-picture-toggle")!;
      tools.prepend(root.querySelector(".history-controls")!);
      more!.append(root.querySelector(".workshop-selection-tools")!);
      moreToggle!.before(toggle);
      const quickTools = document.createElement("div");
      quickTools.className = "workshop-quick-tools";
      quickTools.append(root.querySelector(".table-player .player-switch")!);
      more!.querySelector(".studio-more-heading")!.after(quickTools);

      const instructions = more!.querySelector("#board-instructions")!;
      const help = instructions.parentElement!;
      const howTo = document.createElement("details");
      howTo.innerHTML = "<summary>How to play</summary>";
      howTo.append(instructions, help.querySelector(".table-rule-summary")!);
      quickTools.after(help);
      more!.append(howTo);
    }
    if (toolsMore) {
      // The staged-piece picker belongs to play, not to More.
      more!.before(root.querySelector(".work-details")!);
      if (workshop) {
        const tools = moreToggle!.parentElement!;
        addToolbarIcons(
          header.querySelector(".home")!,
          tools,
          tools.querySelector(".navigator-chip")!,
        );
        header.append(tools);
        moreToggle!.after(more!);
      }
      if (studio) {
        // The table colour remains a setting behind More.
        const controls = root.querySelector(
          ".seeded-board-frame .studio-controls",
        )!;
        const felts = controls.querySelector(".studio-felts")!;
        const feltSection = document.createElement("section");
        feltSection.innerHTML =
          '<h3 class="studio-more-label">Table colour</h3>';
        feltSection.append(felts);
        more!.querySelector(".studio-more-heading")!.after(feltSection);

        const tools = table.querySelector<HTMLElement>(
          ".studio-picture-toggle",
        )!;
        const frame = table.querySelector(".seeded-board-frame")!;
        const status = table.querySelector(".table-status")!;
        const home = header.querySelector<HTMLButtonElement>(".home")!;
        const reference = frame.querySelector("#board-reference")!;
        const trayCard = shelf.querySelector(".studio-tray-card")!;
        const filters = shelf.querySelector(".studio-filters")!.parentElement!;
        const trayZoom = trayCard.querySelector(".studio-zoom")!;
        const traySettings = trayZoom.parentElement!;
        const chip = tools.querySelector(".navigator-chip")!;
        const player = header.querySelector(".player-switch")!;
        const moreHeading = more!.querySelector(".studio-more-heading h2")!;
        const pieces = more!.querySelector(".studio-more-pieces")!;
        const help = more!.querySelector("#board-instructions")!.parentElement!;
        const access = pieces.querySelector(".cell-placement-region")!;
        const accessSection = document.createElement("section");
        const instructions = help.querySelector("#board-instructions")!;
        const rules = help.querySelector(".table-rule-summary")!;
        const playHelp = document.createElement("details");
        const extraTools = document.createElement("section");
        accessSection.innerHTML = '<h3 class="studio-more-label">Access</h3>';
        extraTools.className = "studio-controls studio-extra-tools";
        extraTools.innerHTML = '<h3 class="studio-more-label">View</h3>';
        playHelp.innerHTML = "<summary>How to play</summary>";
        function layoutStudio() {
          const compact =
            getComputedStyle(home).getPropertyValue("--studio-compact") === "1";
          if (portraitStudio) {
            moreToggle!.hidden = closeMore!.hidden = !compact;
            more!.hidden = compact && !moreOpen;
          }
          if (compact === simpleStudio) return;
          const resize = trayWidth!.closest(".studio-resize")!;
          const focused = document.activeElement as HTMLElement | null;
          const movingFocus =
            focused &&
            [
              tools,
              controls,
              details,
              more!,
              resize,
              player,
              reference,
              filters,
              trayZoom,
            ].some((node) => node.contains(focused));
          if (compact) {
            tools.append(more!);
            status.prepend(controls);
            panel.append(details);
          } else {
            frame.querySelector(".board-viewport")!.after(controls);
            status.after(details, more!);
            shelf.append(resize);
          }
          simpleStudio = compact;
          table.classList.toggle("studio-fitted", compact);
          moreToggle!.textContent = compact ? "Tools" : "More";
          more!.setAttribute(
            "aria-label",
            compact ? "Table tools" : "More table tools",
          );
          moreHeading.textContent = compact ? "Table tools" : "More";
          closeMore!.textContent = compact ? "Close tools" : "Close More";
          if (compact) {
            traySettings.after(filters, reference);
            pieces
              .querySelector(".group-tools")!
              .append(
                ...tools.querySelectorAll(
                  ".turn-left, .turn-right, #turn-instructions",
                ),
              );
            extraTools.append(chip, trayZoom);
            more!.querySelector(".table-tools")!.prepend(player);
            accessSection.append(access);
            playHelp.append(instructions, rules);
            pieces.after(accessSection, extraTools, playHelp);
            feltSection.before(help);
          } else {
            trayCard.after(filters);
            frame.querySelector(".board-viewport")!.append(reference);
            traySettings.append(trayZoom);
            tools.insertBefore(chip, moreToggle);
            moreToggle!.before(
              ...pieces.querySelectorAll(
                ".turn-left, .turn-right, #turn-instructions",
              ),
            );
            header.querySelector(".table-player")!.prepend(player);
            pieces.append(access);
            help
              .querySelector(".studio-more-label")!
              .after(instructions, rules);
            more!.append(help);
            accessSection.remove();
            extraTools.remove();
            playHelp.remove();
          }
          paintView();
          paintNavigator();
          if (compact && focused && resize.contains(focused))
            trayGrip?.focus({ preventScroll: true });
          else if (movingFocus && focused.getClientRects().length)
            focused.focus({ preventScroll: true });
        }
        layoutStudio();
        fitTray(false);
        // The Home button changes size with the compact layout query.
        const layoutObserver = new ResizeObserver(() => {
          if (!home.isConnected) {
            layoutObserver.disconnect();
            return;
          }
          layoutStudio();
          fitTray();
          if (simpleStudio) {
            area.style.setProperty(
              "--studio-header-extra",
              `${Math.max(0, header.offsetHeight - 56)}px`,
            );
            const top =
              moreToggle!.getBoundingClientRect().bottom + window.scrollY;
            more!.style.setProperty("--studio-more-top", `${top}px`);
          }
          if (!panel.hidden) work.paint(selection);
        });
        layoutObserver.observe(home);
        layoutObserver.observe(header);
        layoutObserver.observe(surface);
        layoutObserver.observe(shelfContent);
      }
    }
    if (!playroom) {
      navigator = bindNavigator(table, cut, image, {
        state: navigatorSettings,
        remembered: () =>
          view.navigator !== undefined && !(simpleStudio && boardFits()),
        returnFocus: () =>
          simpleStudio && boardFits() && !moreOpen ? moreToggle : undefined,
        camera,
        available: () => ready && !gesture.active(),
        referenceActivity: activity?.reference,
        update(next) {
          if (next.open) {
            navigatorShown = true;
            if ((simpleStudio || workshop) && moreOpen) setMore(false);
          }
          if (next.mode === "Workspace" && panel.hidden) reveal(true);
          adjustView({
            navigator: navigatorState({
              ...savedNavigator(),
              ...next,
            }),
            workOpen: !panel.hidden,
          });
        },
        pan: panNavigator,
        save: saveView,
        findArea,
        find() {
          if (pending) return;
          const rect = camera();
          const stray = workspace
            .flatMap(({ pieces }) => pieces)
            .find((piece) => offScreen(piece, rect));
          if (!stray) return;
          panNavigator(
            stray.x - rect.x - rect.width / 2,
            stray.y - rect.y - rect.height / 2,
          );
          reveal(true);
          adjustView({
            workOpen: true,
            navigator: navigatorAfterFind(true),
          });
          select(stray.piece);
          work.aim(stray.piece);
          surface.scrollIntoView({ block: "nearest" });
          void apply({ ...attempt, studio: view }, true, { focus: surface });
        },
        gather() {
          if (pending) return;
          const rect = camera();
          const { moves, count, area, remaining } = gatherWorkspace(
            cut,
            workspace,
            rect,
            undefined,
            groups.areas().map(({ bounds }) => bounds),
          );
          const next = groups.relocate(moves);
          if (!next) {
            feedback.textContent = "There is no room to gather these pieces.";
            return;
          }
          reveal(true);
          const needsRoom =
            area &&
            (area.x < rect.x ||
              area.y < rect.y ||
              area.x + area.width > rect.x + rect.width ||
              area.y + area.height > rect.y + rect.height);
          if (needsRoom) {
            const boardZoom = Math.max(
              minimumBoardZoom,
              Math.min(
                view.fit ? 100 : view.boardZoom,
                (100 * boardWidth) / (area.width * 1.1),
                (100 * boardHeight) / (area.height * 1.1),
              ),
            );
            adjustView({
              fit: false,
              boardZoom,
              ...cameraOffset(
                ((0.5 - (area.x + area.width / 2) / boardWidth) * boardZoom) /
                  100,
                ((0.5 - (area.y + area.height / 2) / boardHeight) * boardZoom) /
                  100,
                boardZoom,
              ),
            });
          }
          adjustView({
            workOpen: true,
            navigator: navigatorAfterFind(true),
          });
          surface.scrollIntoView({ block: "nearest" });
          void apply(next, true, {
            clear: true,
            focus: surface,
            gathered: area,
            message:
              (count === 1
                ? "1 stray gathered in the work area."
                : `${count} strays gathered in the work area.`) +
              (remaining ? ` ${remaining} could not fit.` : ""),
          });
        },
      });
      paintNavigator();
    }
    function organise(action: string) {
      if (!sorting?.selected.size || !ready || pending || gesture.active())
        return;
      if (action === "extract") {
        if (
          workshopMember !== undefined &&
          actionButton("extract")?.getAttribute("aria-disabled") === "false"
        )
          takeOut(workshopMember);
      } else if (action === "move") {
        if (moreOpen) setMore(false);
        openWork();
        saveView();
        feedback.textContent = "";
        setMovingSelection(true);
        surface.focus();
      } else if (action === "area") {
        openAreaDialog();
      } else if (action === "tray") {
        const next = groups.sendToTray(sorting.selected);
        const ignored = [...sorting.selected].filter(
          (piece) => groups.group(piece)?.status === "locked",
        );
        if (next) {
          activity?.reference();
          workshopPage = 0;
          void apply(next, true, {
            message: "Selection sent to tray." + skipped(ignored, "locked"),
          });
        } else feedback.textContent = skipped(ignored, "locked").trim();
      } else if (action === "lock") {
        const ignored = [...sorting.selected].filter(
          (piece) => !boardPlaced.has(piece),
        );
        const next = groups.lockSelection(sorting.selected);
        if (next)
          void apply(next, true, {
            message:
              (actionButton("lock")?.textContent === "Unlock"
                ? "Placed selection unlocked."
                : "Placed selection locked.") + skipped(ignored, "not placed"),
          });
        else feedback.textContent = skipped(ignored, "not placed").trim();
      } else if (action === "spread") {
        const items = groups
          .unitsFor(sorting.selected)
          .filter(
            (group) => group.status !== "locked" && group.status !== "placed",
          );
        if (!items.length) return;
        const point = work.cursor();
        const ignored = [...sorting.selected].filter((piece) =>
          boardPlaced.has(piece),
        );
        const destinations = navigatorWorkspace(
          cut,
          groups,
          items.map((group) =>
            group.status === "tray" || groups.onShelf(group.members[0])
              ? { ...group, status: "unplaced", position: point }
              : group,
          ),
        );
        const occupied = navigatorWorkspace(cut, groups).filter(
          ({ group }) => !sorting.selected.has(group.members[0]),
        );
        const x =
          destinations.reduce((sum, { bounds }) => sum + bounds.x, 0) /
          destinations.length;
        const y =
          destinations.reduce((sum, { bounds }) => sum + bounds.y, 0) /
          destinations.length;
        const result = gatherWorkspace(
          cut,
          [...occupied, ...destinations],
          {
            x,
            y,
            width: Math.min(boardWidth, camera().width),
            height: camera().height,
          },
          new Set(destinations.map(({ group }) => group)),
          groups.areas().map(({ bounds }) => bounds),
        );
        const changes = new Map(
          items.flatMap((item, index) => {
            const position = result.moves.get(destinations[index].group);
            return position
              ? [
                  [
                    item,
                    [{ ...item, position, status: "unplaced" as const }],
                  ] as const,
                ]
              : [];
          }),
        );
        const next = groups.updateUnits(changes);
        if (next) {
          openWork();
          void apply(next, true, {
            message:
              `${result.count} pieces spread out.${result.remaining ? ` ${result.remaining} could not fit.` : ""}` +
              skipped(ignored, "on the board"),
          });
        } else
          feedback.textContent = "There is no nearby space for the selection.";
      }
    }

    batch?.addEventListener("click", (event) => {
      const action = (event.target as HTMLElement).closest<HTMLButtonElement>(
        "[data-workshop-action]",
      )?.dataset.workshopAction;
      if (action) organise(action);
    });
    const toggleLock = () => {
      if (gesture.active()) return;
      const next = groups.lock(cursor);
      if (next)
        void apply(next, true, {
          message:
            groups.group(cursor)?.status === "locked"
              ? "Group unlocked."
              : "Group locked.",
        });
    };
    lock?.addEventListener("click", toggleLock);
    table.addEventListener("keydown", (input) => {
      const event = input as KeyboardEvent;
      if (
        event.defaultPrevented ||
        workshopUI?.dialog.open ||
        areaDialog?.open ||
        cellPlacement.scanDialog.open
      )
        return;
      const key = event.key.toLowerCase();
      if (workshop && key === "escape") {
        if (gesture.active()) gesture.cancel();
        else if (movingSelection) cancelMove();
        else if (navigator?.panel.contains(event.target as Element))
          navigator.toggle();
        else if (sorting?.selected.size) {
          select(undefined);
          if (
            event.target instanceof HTMLElement &&
            event.target.closest(".workshop-batch")
          )
            board.focus();
        } else if (
          !shelf.contains(event.target as Element) ||
          !workshopUI?.resetFilters()
        )
          return;
        event.preventDefault();
        return;
      }
      if (
        workshopUI &&
        (event.metaKey || event.ctrlKey) &&
        !event.altKey &&
        event.key.toLowerCase() === "a" &&
        !(event.target instanceof HTMLSelectElement) &&
        !(event.target instanceof HTMLInputElement) &&
        !gesture.active() &&
        ready &&
        !pending
      ) {
        event.preventDefault();
        workshopUI.selectMatches(event.shiftKey);
        return;
      }
      if (
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        (event.target instanceof Element &&
          event.target.closest("input, select, textarea, [contenteditable]"))
      )
        return;
      if (
        key === "escape" &&
        navigator?.panel.contains(event.target as Element) &&
        !gesture.active()
      ) {
        navigator.toggle();
      } else if (key === "escape") {
        gesture.cancel();
        if (selection !== undefined) {
          const origin = pickupOrigin;
          select(undefined);
          if (origin?.isConnected) origin.focus();
        }
      } else if (gesture.active()) return;
      else if (key === "n" && navigator) navigator.toggle();
      else if (navigator?.panel.contains(event.target as Element)) return;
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
        key === "a" &&
        sorting &&
        event.target === board &&
        boardPlaced.has(cursor)
      ) {
        if (!event.repeat && !sorting.selected.has(cursor))
          chooseWorkshop(cursor, true);
      } else if (key === "t" && sorting?.selected.size) organise("tray");
      else if (key === "l" && sorting?.selected.size) organise("lock");
      else if (
        key === "l" &&
        ((workshop && boardPlaced.has(cursor)) || (lock && !lock.disabled))
      )
        toggleLock();
      else if (
        (key === "q" || key === "e") &&
        (selection !== undefined || !!sorting?.selected.size) &&
        groups.turning
      ) {
        if (!event.repeat)
          turn(event.shiftKey ? 2 : key === "q" ? -1 : 1, true);
      } else return;
      event.preventDefault();
    });
    if (workshop) {
      const trayZoom = shelf.querySelector(".studio-zoom")!;
      const traySettings = trayZoom.parentElement!;
      const card = traySettings.parentElement!;
      const filters = shelf.querySelector(".studio-filters")!.parentElement!;
      const quickTools = more!.querySelector(".workshop-quick-tools")!;
      function layoutWorkshopTray() {
        const compact = Boolean(trayGrip!.offsetWidth);
        const zoomParent = compact ? quickTools : traySettings;
        if (
          trayZoom.parentElement !== zoomParent ||
          (filters.parentElement === card) !== compact
        ) {
          const focused = document.activeElement;
          zoomParent.append(trayZoom);
          (compact ? traySettings : card).after(filters);
          if (
            focused instanceof HTMLElement &&
            (trayZoom.contains(focused) || filters.contains(focused))
          )
            (focused.getClientRects().length ? focused : moreToggle)?.focus({
              preventScroll: true,
            });
        }
        fitTray();
      }
      layoutWorkshopTray();
      const trayObserver = new ResizeObserver(() => {
        if (table.isConnected) layoutWorkshopTray();
        else trayObserver.disconnect();
      });
      trayObserver.observe(shelfContent);
    }
    reportBoard();
    return { refreshHelp, refreshHistory };
  }
  return { markup, bind };
}
