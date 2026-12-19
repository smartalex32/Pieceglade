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
import { pictureCredit, type Artwork } from "./catalogue";
import { paintBoard, paintPiece, pieceOutline } from "./cut-canvas";
import { mixUpButton, shelfCapacity } from "./loose-pieces";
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
  studioView,
  type StudioView,
} from "./studio-tools";
import { workArea } from "./work-area";
import "./seeded-table.css";
import {
  bindLiveHelp,
  boardChoices,
  boardHelpSnapshot,
  boardMode,
  liveHelpMarkup,
} from "./play-controls";
import { effectiveLiveHelp, type PlayOwner } from "./play-rules";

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
  const navigatorOpen =
    mode === "Workshop" && !matchMedia("(max-width: 600px)").matches;
  const groups = createTableGroups(
    cut,
    initial,
    () => currentHelp().snap,
    !playroom,
  );
  let view = studioView(initial.studio);
  const scatter = playroom && grid.count <= 24;
  const padding = Math.ceil(
    Math.min(boardWidth / grid.columns, boardHeight / grid.rows) * 0.24 + 2,
  );
  let pieceWidth = Math.ceil(boardWidth / grid.columns) + 2 * padding;
  let pieceHeight = Math.ceil(boardHeight / grid.rows) + 2 * padding;
  if (groups.turning)
    pieceWidth = pieceHeight = Math.max(pieceWidth, pieceHeight);
  const columns = Math.ceil(grid.count / 4);
  const position = (piece: number) =>
    `Row ${Math.floor(piece / grid.columns) + 1}, column ${(piece % grid.columns) + 1}`;
  const orientation = (piece: number) =>
    groups.turning ? ` · ${groups.rotation(piece) * 90}°` : "";

  const capacity = studio ? 18 : shelfCapacity;

  function shelfMarkup() {
    const loose = attempt.order.filter(
      (piece) =>
        groups.onShelf(piece) &&
        (!studio ||
          view.filter === "All" ||
          isEdge(piece, grid.columns, grid.rows) === (view.filter === "Edges")),
    );
    const pages = Math.ceil(loose.length / capacity);
    const page = studio ? Math.min(view.trayPage, Math.max(0, pages - 1)) : 0;
    const shelf = loose.slice(page * capacity, (page + 1) * capacity);
    const waiting = loose.length - shelf.length;
    const shelfMembers = new Set(shelf);
    return `<div class="shelf-viewport"><div class="seeded-shelf-pieces">
      ${(scatter ? attempt.order : shelf)
        .map((piece) =>
          groups.onShelf(piece)
            ? `<button class="${shelfMembers.has(piece) ? "" : "scatter-only"}" type="button" data-piece="${piece}" aria-label="${position(piece)} piece${orientation(piece)}" aria-pressed="false"><canvas width="${pieceWidth}" height="${pieceHeight}" aria-hidden="true"></canvas></button>`
            : '<span class="scatter-only" aria-hidden="true"></span>',
        )
        .join("")}
      ${'<span class="shelf-empty" aria-hidden="true"></span>'.repeat(studio ? 0 : shelfCapacity - shelf.length)}
    </div></div>
    <div class="seeded-shelf-controls">
      ${studio ? "" : `<p role="status" class="shelf-count">${waiting ? `${waiting} more are waiting` : "No pieces waiting"}</p>`}
      ${mixUpButton(loose.length)}
      ${
        studio && pages > 1
          ? `<div class="tray-pages" role="group" aria-label="Tray pages">
        <button type="button" class="secondary" data-studio-view data-tray-page="${page - 1}" aria-label="Previous tray page" ${page === 0 ? "disabled" : ""}>‹</button>
        <span>${page + 1} of ${pages}</span>
        <button type="button" class="secondary" data-studio-view data-tray-page="${page + 1}" aria-label="Next tray page" ${page + 1 === pages ? "disabled" : ""}>›</button>
      </div>`
          : ""
      }
    </div>`;
  }

  const markup = `<section class="table seeded-table${studio ? " studio-table" : !playroom ? " advanced-table" : ""}${scatter ? " seeded-playroom" : ""}">
    ${header}
    <div class="seeded-play-area">
      <div class="seeded-surfaces">
      <div class="seeded-board-frame">
        ${playroom ? "" : `<div class="studio-picture-toggle">${navigatorChip}</div>`}
        <div class="board-viewport">
        <button type="button" class="seeded-board" disabled aria-label="Puzzle board" aria-describedby="board-instructions board-position" data-cut="${cutDigest(cut)}">
          <span class="board-layer"><canvas width="${boardWidth}" height="${boardHeight}" aria-hidden="true"></canvas><span class="spatial-cursor board-cursor" aria-hidden="true"></span></span>
        </button>
        ${playroom ? "" : '<p class="frame-status" role="status" hidden>Frame locked</p>'}
        </div>
        ${studio ? studioChoices("board") : ""}
        <p id="board-position" class="visually-hidden" role="status"></p>
      </div>
      <section id="group-work-area" aria-label="Work area" hidden>
      <button type="button" class="work-surface" aria-label="Work surface" aria-describedby="work-instructions work-position">
        <canvas width="${boardWidth}" height="${boardHeight}" aria-hidden="true"></canvas><span class="spatial-cursor work-cursor" aria-hidden="true"></span>
      </button>
      <p id="work-position" class="visually-hidden" role="status"></p>
      </section>
      </div>
      <section class="seeded-shelf" aria-label="Loose pieces">${studio ? studioChoices("tray") : ""}<div class="shelf-content">${shelfMarkup()}</div></section>
    </div>
    <div class="group-tools" role="group" aria-label="Piece controls">
      ${historyControls}
      <button type="button" class="secondary work-toggle" ${studio ? "data-studio-view" : ""} aria-expanded="false" aria-controls="group-work-area">Work area</button>
      ${
        groups.turning
          ? `<button type="button" class="secondary turn-left" aria-label="Turn left" aria-describedby="turn-instructions" disabled><span aria-hidden="true">↶</span></button>
        <button type="button" class="secondary turn-right" aria-label="Turn right" aria-describedby="turn-instructions" disabled><span aria-hidden="true">↷</span></button>
        <span id="turn-instructions">Tap to turn a quarter. Hold for a half turn. On a keyboard, use Q / E or Shift + Q / E.</span>`
          : ""
      }
      <button type="button" class="secondary clear-group-selection" hidden>Clear selection</button>

      ${playroom ? "" : '<button type="button" class="secondary group-lock" disabled>Lock placed group</button>'}
      <p class="connected-count" role="status"></p>
      <p class="group-feedback" role="status"></p>
    </div>
    <div class="work-details" hidden>
      <div class="staged-picker" hidden><label for="staged-piece">Piece in work area</label> <select id="staged-piece" name="staged-piece"></select></div>
      <p id="work-instructions">Drag a piece or group here, or select it and tap here to set it down. Set it beside a matching neighbour to join them. Use arrows to aim, Shift + arrows for larger steps, and Enter to set down. Escape clears the selection.</p>
    </div>
    <div><p id="board-instructions">Drag a piece or group to its space, or select it and tap its space. On the board, use arrow keys to change row or column and Enter to place. W opens the work area.</p>
      <p>${gridLabel(grid)} · ${mode} · Turning ${groups.turning ? "on" : "off"}</p>
      ${liveHelpMarkup(art, attempt)}
      ${save}
      ${pictureCredit(art)}
    </div>
    ${playroom ? "" : navigatorPanel}
  </section>`;

  function bind(
    root: HTMLElement,
    commit: (attempt: SeededAttempt, keyboard: boolean) => Promise<boolean>,
    mixUp: (event: MouseEvent) => void,
    history: {
      available: (direction: HistoryDirection) => boolean;
      step: (direction: HistoryDirection) => Promise<SeededAttempt | undefined>;
    },
  ) {
    const area = root.querySelector<HTMLElement>(".seeded-play-area")!;
    area.style.setProperty("--piece-width", String(pieceWidth / boardWidth));
    area.style.setProperty("--piece-height", String(pieceHeight / boardWidth));
    area.style.setProperty("--scatter-columns", String(columns));
    const table = root.querySelector<HTMLElement>(".seeded-table")!;
    const shelf = root.querySelector<HTMLElement>(".seeded-shelf")!;
    const shelfContent = shelf.querySelector<HTMLElement>(".shelf-content")!;
    const board = root.querySelector<HTMLButtonElement>(".seeded-board")!;
    const canvas = board.querySelector("canvas")!;
    const layer = board.querySelector<HTMLElement>(".board-layer")!;
    const frameStatus = root.querySelector<HTMLElement>(".frame-status");
    const fit = root.querySelector<HTMLButtonElement>(".studio-fit");
    const trayWidth =
      shelf.querySelector<HTMLInputElement>('[name="trayWidth"]');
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
    const navigatorSettings = () =>
      navigatorState(view.navigator, navigatorOpen);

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
      shelf.style.setProperty("--tray-zoom", String(view.trayZoom / 100));
      table.dataset.felt = view.felt;
      if (fit) fit.textContent = view.fit ? "Restore view" : "Fit board";
      if (trayWidth) trayWidth.value = String(view.trayWidth);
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
      for (const button of filterButtons)
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.filter === view.filter),
        );
    }

    function adjustView(next: Partial<StudioView>) {
      view = studioView({ ...view, ...next });
      paintView();
      paintNavigator();
      if (!panel.hidden && (sharedWorkspace() || next.navigator))
        work.paint(selection);
    }

    const trayViewport = () =>
      shelfContent.querySelector<HTMLElement>(".shelf-viewport")!;
    function refreshShelf() {
      shelfContent.innerHTML = shelfMarkup();
      if (studio) trayViewport().scrollTop = view.trayScroll;
      paintShelf();
      reportTray();
    }

    const viewDirty = () =>
      JSON.stringify(view) !== JSON.stringify(studioView(attempt.studio));
    let queuedViewSave = false;
    function saveView() {
      if (gesture.active()) return;
      if (pending) queuedViewSave = true;
      else if (viewDirty()) void apply({ ...attempt, studio: view }, false);
    }

    function toggleFit() {
      if (gesture.active()) return;
      adjustView({ fit: !view.fit });
      saveView();
    }
    if (!playroom) paintView();
    if (studio) {
      trayViewport().scrollTop = view.trayScroll;
      shelfContent.addEventListener(
        "scroll",
        () => {
          view = studioView({ ...view, trayScroll: trayViewport().scrollTop });
          saveView();
        },
        { passive: true, capture: true },
      );
    }
    fit?.addEventListener("click", toggleFit);
    function reportTray() {
      if (!trayCount) return;
      const loose = attempt.order.filter(groups.onShelf);
      trayCount.textContent = `${loose.length} left`;
      const edges = loose.filter((piece) =>
        isEdge(piece, grid.columns, grid.rows),
      ).length;
      shelf.querySelector('[data-filter="Edges"]')!.textContent =
        `Edges · ${edges}`;
    }
    if (studio) reportTray();
    trayWidth?.addEventListener("input", () => {
      if (gesture.active()) paintView();
      else adjustView({ trayWidth: trayWidth.valueAsNumber });
    });
    trayWidth?.addEventListener("change", saveView);
    table.addEventListener("click", (event) => {
      const button = (event.target as Element).closest<HTMLButtonElement>(
        "[data-zoom], [data-filter], [data-felt-choice]",
      );
      if (!button || gesture.active()) return;
      if (button.dataset.filter) {
        adjustView({
          filter: button.dataset.filter as StudioView["filter"],
          trayPage: 0,
          trayScroll: 0,
        });
        refreshShelf();
        select(undefined, false);
      } else if (button.dataset.feltChoice) {
        adjustView({ felt: button.dataset.feltChoice as StudioView["felt"] });
      } else {
        const key = button.dataset.zoom as "boardZoom" | "trayZoom";
        const current = key === "boardZoom" && view.fit ? 100 : view[key];
        adjustView({
          [key]: current + Number(button.dataset.step),
          ...(key === "boardZoom" ? { fit: false } : {}),
        });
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
    )!;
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
    );
    let cursor = 0;
    let selection: number | undefined;
    let ready = false;
    let pending = false;
    let boardPlaced = placed;
    let hintPiece: number | undefined;
    const repaintBoard = () => {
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
          },
        );
    };

    function paintShelf() {
      for (const button of shelf.querySelectorAll<HTMLButtonElement>(
        "[data-piece]",
      )) {
        const piece = Number(button.dataset.piece);
        paintPiece(
          button.querySelector("canvas")!,
          cut,
          image,
          piece,
          groups.rotation(piece),
        );
      }
    }

    function select(piece: number | undefined, announce = true) {
      selection = piece;
      clear.hidden = piece === undefined;
      for (const button of shelf.querySelectorAll<HTMLButtonElement>(
        "[data-piece]",
      ))
        button.setAttribute(
          "aria-pressed",
          String(Number(button.dataset.piece) === piece),
        );
      picker.value = piece === undefined ? "" : String(piece);
      if (left && right)
        left.disabled = right.disabled = piece === undefined || !ready;
      if (!panel.hidden) work.paint(selection);
      if (piece === undefined) {
        if (announce) feedback.textContent = "Selection cleared.";
        return;
      }
      const count = groups.group(piece)?.members.length ?? 1;
      if (announce)
        feedback.textContent = `${position(piece)} piece${orientation(piece)} selected${count > 1 ? ` · group of ${count}` : ""}.`;
    }

    function reportBoard() {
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
      boardFeedback.textContent = `${position(cursor)}${boardPlaced.has(cursor) ? (locked ? " · locked" : " · placed") : ""}`;
      if (lock) {
        lock.disabled = !boardPlaced.has(cursor);
        lock.textContent = locked ? "Unlock placed group" : "Lock placed group";
      }
    }

    function reportGroups() {
      if (!playroom) workspace = navigatorWorkspace(cut, groups);
      paintNavigator();
      const { connected: count } = groupProgress(groups.staged());
      const progress = `${count} connected off the board`;
      if (connected.textContent !== progress) connected.textContent = progress;
      picker.replaceChildren(new Option("Choose a piece", ""));
      for (const group of groups.staged())
        for (const piece of group.members)
          picker.add(
            new Option(
              `${position(piece)}${orientation(piece)}${group.members.length > 1 ? ` · group of ${group.members.length}` : ""}`,
              String(piece),
            ),
          );
      picker.closest<HTMLElement>(".staged-picker")!.hidden =
        picker.options.length === 1;
    }

    function reveal(open: boolean) {
      panel.hidden = details.hidden = !open;
      toggle.setAttribute("aria-expanded", String(open));
      if (open) work.paint(selection);
    }
    toggle.addEventListener("click", (event) => {
      if (gesture.active()) return;
      reveal(panel.hidden === true);
      if (!panel.hidden && event.detail === 0) surface.focus();
      if (!playroom) {
        adjustView({ workOpen: !panel.hidden });
        saveView();
      }
    });
    clear.addEventListener("click", () => {
      select(undefined);
      (panel.hidden ? board : surface).focus();
    });
    if (view.workOpen ?? groups.staged().length > 0) reveal(true);
    reportGroups();

    void image
      .decode()
      .then(() => {
        if (!board.isConnected) return;
        ready = true;
        paintNavigator();
        board.disabled = false;
        repaintBoard();
        paintShelf();
        select(selection, false);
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
        else if (!(await commit(next, keyboard))) return;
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
        if (next.layout !== attempt.layout) work.markGathered(options.gathered);
        attempt = next;
        groups.update(next);
        if (changedBoard) {
          boardPlaced = new Set(next.placed);
          hintPiece = undefined;
          root.querySelector(".board-hint")!.textContent = "";
        }
        if (changedBoard || lock) repaintBoard();
        if (options.shelf) {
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
            );
          }
        }
        if (stepping && focusedPiece !== undefined)
          focused =
            shelf.querySelector(`[data-piece="${focusedPiece}"]`) ?? board;
        if (options.nextShelfFocus && keyboard)
          focused =
            [...shelf.querySelectorAll<HTMLButtonElement>("[data-piece]")].find(
              (button) => button.getClientRects().length,
            ) ?? board;
        reportGroups();
        select(options.clear ? undefined : selection, false);
        if (options.message !== undefined)
          feedback.textContent = options.message;
        else if (selection !== undefined)
          feedback.textContent = `${position(selection)} piece${orientation(selection)} selected.`;
        if (changedBoard || lock) reportBoard();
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
        adjustView({
          trayPage: Number(button.dataset.trayPage),
          trayScroll: 0,
        });
        refreshShelf();
        select(undefined, false);
        if (event.detail === 0)
          (
            shelf.querySelector<HTMLButtonElement>(
              `button[aria-label="${name}"]:enabled`,
            ) ??
            shelf.querySelector<HTMLButtonElement>("[data-tray-page]:enabled")
          )?.focus();
        saveView();
        return;
      }
      if (pending) return;
      if (button.matches(".mix-up")) {
        mixUp(event);
        return;
      }
      if (event.detail !== 0 || button.dataset.piece === undefined) return;
      const piece = Number(button.dataset.piece);
      select(selection === piece ? undefined : piece);
      if (selection !== undefined && event.detail === 0) board.focus();
    });

    board.addEventListener("focus", reportBoard);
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
      const next = groups.place(piece, target);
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
      else if (canLiftPlaced(cursor))
        select(selection === cursor ? undefined : cursor);
    });

    picker.addEventListener("change", () => {
      const piece = picker.value === "" ? undefined : Number(picker.value);
      select(piece);
      if (piece !== undefined) work.aim(piece);
    });
    function placeOnWork(source: number, at?: TablePoint) {
      if (!ready || pending) return;
      const keyboard = at === undefined;
      const point = at && panel.hidden ? boardPoint(at) : undefined;
      const result = groups.dropOnWorkArea(
        source,
        point
          ? [Math.round(point.x * units), Math.round(point.y * units)]
          : at
            ? work.point(at)
            : work.cursor(),
      );
      if (result) {
        if (result.connected > 0) activity?.snap();
        else activity?.board();
        const joinedExistingGroups =
          result.connected > 0 &&
          groupProgress(result.attempt.layout?.groups ?? []).connected ===
            groupProgress(groups.staged()).connected;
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
      if (event.detail === 0 && selection !== undefined && !gesture.active())
        placeOnWork(selection);
    });

    function navigationArea(target: Element): NavigationArea | undefined {
      if (navigator?.map.contains(target)) return "navigator";
      if (navigator?.handle.contains(target)) return "navigator-move";
      if (studio && target.closest(".studio-tray-grip")) return "resize";
      if (board.contains(target)) return "board";
      if (sharedWorkspace() && surface.contains(target)) return "work";
      if (
        studio &&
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
        const direction = getComputedStyle(area).direction === "rtl" ? 1 : -1;
        adjustView({
          trayWidth:
            view.trayWidth + (direction * 100 * delta.x) / area.clientWidth,
        });
        return;
      }
      if (surface === "tray") {
        if (Math.abs(scale - 1) > 0.015)
          adjustView({ trayZoom: view.trayZoom * scale });
        else trayViewport().scrollTop -= delta.y;
        return;
      }
      const box = (
        surface === "work" ? panel.querySelector("canvas")! : board
      ).getBoundingClientRect();
      const zoom = view.fit ? 100 : view.boardZoom;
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
            (studio && shelf.contains(target) && target.closest(".studio-zoom")
              ? "tray"
              : undefined);
          if (
            (area !== "board" && area !== "tray" && area !== "work") ||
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
      !target.closest("button, input, select, a") &&
      area.contains(target) &&
      !target.closest(".seeded-shelf, .studio-controls, .table-navigator");
    const gesture = bindTableGesture(table, {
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
        (selection !== undefined &&
          boardPlaced.has(selection) &&
          openWorkspace(target)),
      hit(target, at) {
        if (surface.contains(target)) {
          const point = work.point(at);
          const piece = work.hit(point);
          if (piece === undefined) return;
          const [x, y] = groups.position(groups.group(piece)!, piece);
          const scale = work.screenScale() / units;
          return {
            piece,
            offset: { x: (point[0] - x) * scale, y: (point[1] - y) * scale },
          };
        }
        if (!playroom && board.contains(target)) {
          const { x, y } = boardPoint(at);
          const cell = placedHit(x, y);
          if (cell === undefined || !canLiftPlaced(cell)) return;
          const [cx, cy] = groups.center(cell);
          const scale = canvas.getBoundingClientRect().width / boardWidth;
          return {
            piece: cell,
            offset: {
              x: (x - cx / units) * scale,
              y: (y - cy / units) * scale,
            },
          };
        }
        const button = shelfHit(shelf, target, at);
        if (button) return { piece: Number(button.dataset.piece) };
      },
      lift(piece) {
        if (boardPlaced.has(piece)) {
          const scale = canvas.getBoundingClientRect().width / boardWidth;
          const proxy = work.lift(piece, selection, scale);
          carried = new Set(groups.placedGroup(piece).members);
          repaintBoard();
          return {
            canvas: proxy.canvas,
            restore() {
              carried = undefined;
              repaintBoard();
            },
          };
        }
        if (!groups.onShelf(piece)) return work.lift(piece, selection);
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
      tap(target, at, piece) {
        if (!ready || pending) return;
        if (navigator?.map.contains(target)) navigator.tap(at);
        else if (navigator?.handle.contains(target)) navigator.nextCorner();
        else if (surface.contains(target)) {
          if (selection !== undefined) placeOnWork(selection, at);
          else if (piece !== undefined) {
            select(piece);
            work.aim(piece);
          }
        } else if (board.contains(target)) {
          if (
            piece !== undefined &&
            (selection === undefined || boardPlaced.has(selection))
          ) {
            cursor = piece;
            reportBoard();
            select(selection === piece ? undefined : piece);
            return;
          }
          if (!playroom && selection === undefined) {
            const now = performance.now();
            if (
              lastTap &&
              now - lastTap.time < 350 &&
              Math.hypot(at.x - lastTap.at.x, at.y - lastTap.at.y) < 20
            ) {
              lastTap = undefined;
              toggleFit();
              return;
            }
            lastTap = { at, time: now };
          }
          placeOnBoard(selection, at);
        } else if (piece !== undefined) {
          select(selection === piece ? undefined : piece);
        } else if (
          selection !== undefined &&
          boardPlaced.has(selection) &&
          openWorkspace(target)
        ) {
          placeOnWork(selection, at);
        }
      },
      drop(piece, at, target) {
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
      if (ready && !gesture.active() && selection !== undefined)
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
      () => {
        hintPiece =
          selection ??
          attempt.order.find(groups.onShelf) ??
          groups.staged()[0]?.members[0];
        repaintBoard();
        return hintPiece === undefined
          ? undefined
          : `Try ${position(hintPiece).toLowerCase()}.`;
      },
      repaintBoard,
      activity,
      studio
        ? {
            open: view.referenceOpen,
            change(open) {
              adjustView({ referenceOpen: open });
              saveView();
            },
          }
        : undefined,
    );
    if (studio) {
      const reference = root.querySelector<HTMLElement>("#board-reference")!;
      const picture = root.querySelector<HTMLButtonElement>(".picture-peek")!;
      picture.setAttribute("data-studio-view", "");
      const tools = root.querySelector(".studio-picture-toggle")!;
      tools.prepend(root.querySelector(".history-controls")!);
      tools.append(picture);
      const header = document.createElement("div");
      header.className = "studio-picture-header";
      header.innerHTML =
        '<span>Picture</span><button type="button" data-studio-view aria-label="Close reference picture">×</button>';
      header.querySelector("button")!.addEventListener("click", () => {
        if (gesture.active()) return;
        picture.click();
        picture.focus();
      });
      reference.prepend(header);
      root.querySelector(".board-viewport")!.append(reference);
    }
    if (!playroom) {
      navigator = bindNavigator(table, cut, image, {
        state: navigatorSettings,
        remembered: () => view.navigator !== undefined,
        camera,
        available: () => ready && !gesture.active(),
        referenceActivity: activity?.reference,
        update(next) {
          if (next.mode === "Workspace" && panel.hidden) reveal(true);
          adjustView({
            navigator: navigatorState({ ...navigatorSettings(), ...next }),
            workOpen: !panel.hidden,
          });
        },
        pan: panNavigator,
        save: saveView,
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
            navigator: { ...navigatorSettings(), open: false },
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
              75,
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
            navigator: { ...navigatorSettings(), open: false },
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
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.target instanceof HTMLSelectElement
      )
        return;
      const key = event.key.toLowerCase();
      if (
        key === "escape" &&
        navigator?.panel.contains(event.target as Element) &&
        !gesture.active()
      ) {
        navigator.toggle();
      } else if (key === "escape") {
        gesture.cancel();
        if (selection !== undefined) select(undefined);
      } else if (gesture.active()) return;
      else if (key === "n" && navigator) navigator.toggle();
      else if (navigator?.panel.contains(event.target as Element)) return;
      else if (key === "w") {
        reveal(true);
        surface.focus();
        if (!playroom) {
          adjustView({ workOpen: true });
          saveView();
        }
      } else if (!playroom && ["+", "=", "-", "0"].includes(key)) {
        const focused = event.target as Element;
        const area = board.contains(focused)
          ? "board"
          : studio && shelf.contains(focused)
            ? "tray"
            : undefined;
        if (!area) return;
        if (key === "0") {
          if (area === "board") toggleFit();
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
      else if (key === "l" && lock && !lock.disabled) toggleLock();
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
