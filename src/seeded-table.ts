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
import { bindTableGesture, shelfHit, type TablePoint } from "./table-gesture";
import { createTableGroups, type SeededAttempt } from "./table-groups";
import { bindTurnControl } from "./turn-control";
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
  activity?: { reference: () => void; hint: () => void; snap: () => void },
) {
  const grid = findGrid(initial.grid)!;
  const cut = createCut(grid, initial);
  let attempt = initial;
  const mode = boardMode(initial);
  const currentHelp = () =>
    effectiveLiveHelp(owner(), mode, boardChoices(attempt));
  const groups = createTableGroups(cut, initial, () => currentHelp().snap);
  const playroom = mode === "Playroom";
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

  function shelfMarkup() {
    const loose = attempt.order.filter(groups.onShelf);
    const shelf = loose.slice(0, shelfCapacity);
    const waiting = loose.length - shelf.length;
    const shelfMembers = new Set(shelf);
    return `<div class="seeded-shelf-pieces">
      ${(scatter ? attempt.order : shelf)
        .map((piece) =>
          groups.onShelf(piece)
            ? `<button class="${shelfMembers.has(piece) ? "" : "scatter-only"}" type="button" data-piece="${piece}" aria-label="${position(piece)} piece${orientation(piece)}" aria-pressed="false"><canvas width="${pieceWidth}" height="${pieceHeight}" aria-hidden="true"></canvas></button>`
            : '<span class="scatter-only" aria-hidden="true"></span>',
        )
        .join("")}
      ${'<span class="shelf-empty" aria-hidden="true"></span>'.repeat(shelfCapacity - shelf.length)}
    </div>
    <div class="seeded-shelf-controls">
      <p role="status" class="shelf-count">${waiting ? `${waiting} more are waiting` : "No pieces waiting"}</p>
      ${mixUpButton(loose.length)}
    </div>`;
  }

  const markup = `<section class="table seeded-table${scatter ? " seeded-playroom" : ""}">
    ${header}
    <div class="seeded-play-area">
      <div class="seeded-surfaces">
      <div class="seeded-board-frame">
        <button type="button" class="seeded-board" disabled aria-label="Puzzle board" aria-describedby="board-instructions board-position" data-cut="${cutDigest(cut)}">
          <canvas width="${boardWidth}" height="${boardHeight}" aria-hidden="true"></canvas><span class="spatial-cursor board-cursor" aria-hidden="true"></span>
        </button>
        <p id="board-position" class="visually-hidden" role="status"></p>
      </div>
      <section id="group-work-area" aria-label="Work area" hidden>
      <button type="button" class="work-surface" aria-label="Work surface" aria-describedby="work-instructions work-position">
        <canvas width="${boardWidth}" height="${boardHeight}" aria-hidden="true"></canvas><span class="spatial-cursor work-cursor" aria-hidden="true"></span>
      </button>
      <p id="work-position" class="visually-hidden" role="status"></p>
      </section>
      </div>
      <section class="seeded-shelf" aria-label="Loose pieces">${shelfMarkup()}</section>
    </div>
    <div class="group-tools" role="group" aria-label="Piece controls">
      ${historyControls}
      <button type="button" class="secondary work-toggle" aria-expanded="false" aria-controls="group-work-area">Work area</button>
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
    const board = root.querySelector<HTMLButtonElement>(".seeded-board")!;
    const canvas = board.querySelector("canvas")!;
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
        paintBoard(canvas, cut, image, boardPlaced, 1.8, {
          ...help,
          hint: help.hints ? hintPiece : undefined,
        });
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
      reveal(panel.hidden === true);
      if (!panel.hidden && event.detail === 0) surface.focus();
    });
    clear.addEventListener("click", () => {
      select(undefined);
      (panel.hidden ? board : surface).focus();
    });
    if (groups.staged().length) reveal(true);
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
      } = {},
    ) {
      if (!next || pending) return;
      pending = true;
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
        const changedBoard = next.placed !== attempt.placed;
        attempt = next;
        groups.update(next);
        if (changedBoard) {
          boardPlaced = new Set(next.placed);
          hintPiece = undefined;
          root.querySelector(".board-hint")!.textContent = "";
          repaintBoard();
        }
        if (options.shelf) {
          shelf.innerHTML = shelfMarkup();
          paintShelf();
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
        if (
          focused instanceof HTMLElement &&
          focused.isConnected &&
          (keyboard || focused === previouslyFocused)
        )
          focused.focus({ preventScroll: true });
      } finally {
        snap.disabled = picker.disabled = false;
        pending = false;
        refreshHistory();
        if (
          stepping &&
          document.activeElement === document.body &&
          previouslyFocused instanceof HTMLElement
        )
          previouslyFocused.focus({ preventScroll: true });
      }
    }

    shelf.addEventListener("click", (event) => {
      if (pending || gesture.active() || !(event.target instanceof Element))
        return;
      const button = event.target.closest<HTMLButtonElement>("button");
      if (!button) return;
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
    });
    function placeOnBoard(
      piece: number | undefined,
      at?: TablePoint,
      clearOnMiss = false,
    ) {
      if (!ready || pending) return;
      const keyboard = at === undefined;
      const box = canvas.getBoundingClientRect();
      const x = at ? ((at.x - box.left) * boardWidth) / box.width : 0;
      const y = at ? ((at.y - box.top) * boardHeight) / box.height : 0;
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
      if (next && typeof target !== "number") activity?.snap();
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
    board.addEventListener("click", (event) => {
      if (event.detail === 0 && selection !== undefined && !gesture.active())
        placeOnBoard(selection);
    });

    picker.addEventListener("change", () => {
      const piece = picker.value === "" ? undefined : Number(picker.value);
      select(piece);
      if (piece !== undefined) work.aim(piece);
    });
    function placeOnWork(source: number, at?: TablePoint) {
      if (!ready || pending) return;
      const keyboard = at === undefined;
      const result = groups.dropOnWorkArea(
        source,
        at ? work.point(at) : work.cursor(),
      );
      if (result) {
        if (result.connected > 0) activity?.snap();
        const joinedExistingGroups =
          result.connected > 0 &&
          groupProgress(result.attempt.layout?.groups ?? []).connected ===
            groupProgress(groups.staged()).connected;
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

    const gesture = bindTableGesture(table, {
      changed: () => refreshHistory(),
      available: () => ready && !pending,
      destination: (target) =>
        board.contains(target) || surface.contains(target),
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
        const button = shelfHit(shelf, target, at);
        if (button) return { piece: Number(button.dataset.piece) };
      },
      lift(piece) {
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
        if (surface.contains(target)) {
          if (selection !== undefined) placeOnWork(selection, at);
          else if (piece !== undefined) {
            select(piece);
            work.aim(piece);
          }
        } else if (board.contains(target)) {
          placeOnBoard(selection, at);
        } else if (piece !== undefined) {
          select(selection === piece ? undefined : piece);
        }
      },
      drop(piece, at) {
        const target = document.elementFromPoint(at.x, at.y);
        if (target && board.contains(target)) placeOnBoard(piece, at, true);
        else if (target && surface.contains(target)) placeOnWork(piece, at);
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
    );
    const toggleLock = () => {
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
        event.target instanceof HTMLSelectElement ||
        pending
      )
        return;
      const key = event.key.toLowerCase();
      if (key === "escape") {
        gesture.cancel();
        if (selection !== undefined) select(undefined);
      } else if (gesture.active()) return;
      else if (key === "w") {
        reveal(true);
        surface.focus();
      } else if (key === "l" && lock && !lock.disabled) toggleLock();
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
