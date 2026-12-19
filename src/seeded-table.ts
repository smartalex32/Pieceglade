import { pictureCredit, type Artwork } from "./catalogue";
import { paintBoard, paintPiece, pieceOutline } from "./cut-canvas";
import { mixUpButton, shelfCapacity } from "./loose-pieces";
import type { TableAttempt } from "./guest-save";
import { findGrid } from "./puzzle-grids";
import { gridLabel } from "./puzzle-setup";
import {
  boardHeight,
  boardWidth,
  createCut,
  cutDigest,
  seededEngineVersion,
  units,
} from "./seeded-cut";
import { bindTableGesture } from "./table-gesture";
import "./seeded-table.css";

type SeededAttempt = Extract<
  TableAttempt,
  { engineVersion: typeof seededEngineVersion }
>;

export function seededTable(
  attempt: SeededAttempt,
  art: Artwork,
  placed: ReadonlySet<number>,
  header: string,
  save: string,
) {
  const grid = findGrid(attempt.grid)!;
  const cut = createCut(grid, attempt);
  const loose = attempt.order.filter((piece) => !placed.has(piece));
  const scatter = grid.mode === "Playroom";
  const shelf = loose.slice(0, shelfCapacity);
  const waiting = loose.length - shelf.length;
  // Cut edges extend by at most 24% of the shorter cell dimension.
  // Leave room on both sides for those tabs and the canvas outline.
  const padding = Math.ceil(
    Math.min(boardWidth / grid.columns, boardHeight / grid.rows) * 0.24 + 2,
  );
  const pieceWidth = Math.ceil(boardWidth / grid.columns) + 2 * padding;
  const pieceHeight = Math.ceil(boardHeight / grid.rows) + 2 * padding;
  const columns = Math.ceil(grid.count / 4);
  const shelfMembers = new Set(shelf);
  const position = (piece: number) =>
    `Row ${Math.floor(piece / grid.columns) + 1}, column ${(piece % grid.columns) + 1}`;
  const markup = `<section class="table seeded-table${scatter ? " seeded-playroom" : ""}">
    ${header}
    <div class="seeded-play-area">
      <div class="seeded-board-frame">
        <button type="button" class="seeded-board" disabled aria-label="Puzzle board" aria-describedby="board-instructions board-position" data-cut="${cutDigest(cut)}">
          <canvas width="${boardWidth}" height="${boardHeight}" aria-hidden="true"></canvas>
        </button>
        <p id="board-position" role="status"></p>
      </div>
      <section class="seeded-shelf" aria-label="Loose pieces">
        <div class="seeded-shelf-pieces">
          ${(scatter ? attempt.order : shelf)
            .map((piece) =>
              placed.has(piece)
                ? '<span class="scatter-only" aria-hidden="true"></span>'
                : `<button class="${shelfMembers.has(piece) ? "" : "scatter-only"}" type="button" data-piece="${piece}" aria-label="${position(piece)} piece" aria-pressed="false"><canvas width="${pieceWidth}" height="${pieceHeight}" aria-hidden="true"></canvas></button>`,
            )
            .join("")}
          ${'<span class="shelf-empty" aria-hidden="true"></span>'.repeat(shelfCapacity - shelf.length)}
        </div>
        <div class="seeded-shelf-controls">
          <p role="status" class="shelf-count">${waiting ? `${waiting} more are waiting` : "No pieces waiting"}</p>
          ${scatter ? mixUpButton(loose.length) : ""}
        </div>
      </section>
    </div>
    <div><p id="board-instructions">Drag a piece, or tap it and then tap its space. On the board, use arrow keys to move and Enter to place. Press Escape to put a piece back.</p>
      <p>${gridLabel(grid)} · ${grid.mode}</p>
      ${save}
      ${pictureCredit(art)}
    </div>
  </section>`;
  function bind(
    root: HTMLElement,
    place: (piece: number, slot: number, keyboard: boolean) => void,
  ) {
    const area = root.querySelector<HTMLElement>(".seeded-play-area")!;
    const table = area.closest<HTMLElement>(".seeded-table")!;
    const access = {
      highContrast: table.hasAttribute("data-table-contrast"),
      thickOutlines: table.hasAttribute("data-table-thick-outlines"),
    };
    area.style.setProperty("--piece-width", String(pieceWidth / boardWidth));
    area.style.setProperty("--piece-height", String(pieceHeight / boardWidth));
    area.style.setProperty("--scatter-columns", String(columns));
    const board = root.querySelector<HTMLButtonElement>(".seeded-board")!;
    const canvas = board.querySelector("canvas")!;
    const ctx = canvas.getContext("2d")!;
    const pieces = Array.from(
      root.querySelectorAll<HTMLButtonElement>("[data-piece]"),
    );
    const feedback = root.querySelector("#board-position")!;
    const image = new Image();
    image.src = art.src;
    let cursor: number | undefined;
    let selection: number | undefined;
    let ready = false;
    function paint() {
      if (!ready) return;
      paintBoard(canvas, cut, image, placed);
      if (cursor === undefined || document.activeElement !== board) return;
      const col = cursor % grid.columns;
      const row = Math.floor(cursor / grid.columns);
      const bounds = [
        cut.x[col],
        cut.y[row],
        cut.x[col + 1] - cut.x[col],
        cut.y[row + 1] - cut.y[row],
      ] as const;
      ctx.lineWidth = access.thickOutlines ? 8 : access.highContrast ? 6 : 4;
      ctx.strokeStyle = access.highContrast ? "#141414" : "#1e2440";
      const [x, y, width, height] = bounds.map((value) => value / units);
      ctx.strokeRect(x, y, width, height);
      if (access.highContrast) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#fff";
        ctx.strokeRect(x, y, width, height);
      }
    }
    void image
      .decode()
      .then(() => {
        if (!board.isConnected) return;
        ready = true;
        board.disabled = false;
        paint();
        pieces.forEach((button) =>
          paintPiece(
            button.querySelector("canvas")!,
            cut,
            image,
            Number(button.dataset.piece),
          ),
        );
      })
      .catch(() => {
        if (board.isConnected)
          feedback.textContent =
            "The picture is unavailable. Return Home to reopen it.";
      });

    function report() {
      feedback.textContent = `${position(cursor ?? 0)}${placed.has(cursor ?? 0) ? " · placed" : ""}`;
      paint();
    }
    board.addEventListener("focus", report);
    board.addEventListener("blur", paint);
    board.addEventListener("keydown", (event) => {
      const current = cursor ?? 0;
      let col = current % grid.columns;
      let row = Math.floor(current / grid.columns);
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
      report();
    });
    function placeAt(piece: number, slot: number, keyboard: boolean) {
      if (!ready || placed.has(piece)) return;
      if (slot === piece) place(piece, slot, keyboard);
      else
        feedback.textContent = keyboard
          ? `${position(slot)} · that piece goes in a different space.`
          : "That piece goes in a different space.";
    }

    function placeAtPoint(piece: number, { x, y }: { x: number; y: number }) {
      const box = canvas.getBoundingClientRect();
      const target = ctx.isPointInPath(
        pieceOutline(cut, piece),
        ((x - box.left) * boardWidth) / box.width,
        ((y - box.top) * boardHeight) / box.height,
      );
      placeAt(piece, target ? piece : -1, false);
    }

    function select(piece?: number) {
      selection = piece;
      pieces.forEach((item) =>
        item.setAttribute(
          "aria-pressed",
          String(Number(item.dataset.piece) === selection),
        ),
      );
      feedback.textContent = "";
    }

    const pieceNumber = (button: HTMLButtonElement) =>
      Number(button.dataset.piece);
    const toggle = (button: HTMLButtonElement) => {
      const piece = pieceNumber(button);
      select(selection === piece ? undefined : piece);
    };

    const cancel = bindTableGesture(
      table,
      board,
      area.querySelector(".seeded-shelf")!,
      pieces,
      {
        select: toggle,
        tap: (point) => {
          if (selection !== undefined) placeAtPoint(selection, point);
        },
        drop: (button, point) => {
          select(undefined);
          placeAtPoint(pieceNumber(button), point);
        },
      },
    );

    table.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      cancel();
      if (selection === undefined) return;
      const button = pieces.find((item) => pieceNumber(item) === selection);
      select(undefined);
      if (document.activeElement === board) button?.focus();
    });
    board.addEventListener("click", (event) => {
      if (event.detail === 0 && selection !== undefined)
        placeAt(selection, cursor ?? 0, true);
    });
    pieces.forEach((button) =>
      button.addEventListener("click", (event) => {
        if (event.detail !== 0 || !ready) return;
        toggle(button);
        if (selection !== undefined) board.focus();
      }),
    );
  }
  return { markup, bind };
}
