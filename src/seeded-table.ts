import { pictureCredit, type Artwork } from "./catalogue";
import { paintBoard, paintPiece, pieceOutline } from "./cut-canvas";
import type { TableAttempt } from "./guest-save";
import { findGrid } from "./puzzle-grids";
import { countLabel, gridLabel } from "./puzzle-setup";
import {
  boardHeight,
  boardWidth,
  createCut,
  cutDigest,
  seededEngineVersion,
  units,
} from "./seeded-cut";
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
  const shelf = loose.slice(0, 8);
  const position = (piece: number) =>
    `Row ${Math.floor(piece / grid.columns) + 1}, column ${(piece % grid.columns) + 1}`;
  const markup = `<section class="table seeded-table">
    ${header}
    <div class="seeded-play-area">
      <div class="seeded-board-frame">
        <button type="button" class="seeded-board" disabled aria-label="Puzzle board" aria-describedby="board-instructions board-position" data-cut="${cutDigest(cut)}">
          <canvas width="${boardWidth}" height="${boardHeight}" aria-hidden="true"></canvas>
        </button>
        <p id="board-position" role="status"></p>
      </div>
      <section class="seeded-shelf" aria-label="Loose pieces">
        <h2>Loose pieces</h2>
        <p>Showing ${shelf.length} of ${countLabel(loose.length)} loose pieces</p>
        <div class="seeded-shelf-pieces">
          ${shelf.map((piece) => `<button type="button" data-piece="${piece}" aria-label="${position(piece)} piece" aria-pressed="false"><canvas width="144" height="108" aria-hidden="true"></canvas></button>`).join("")}
        </div>
      </section>
    </div>
    <div><p id="board-instructions">Select a piece, then tap its space. On the board, use arrow keys to change row or column and Enter to place.</p>
      <p>${gridLabel(grid)} · ${grid.mode}</p>
      ${save}
      ${pictureCredit(art)}
    </div>
  </section>`;
  function bind(
    root: HTMLElement,
    place: (piece: number, slot: number, keyboard: boolean) => void,
  ) {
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
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#1e2440";
      ctx.strokeRect(
        bounds[0] / units,
        bounds[1] / units,
        bounds[2] / units,
        bounds[3] / units,
      );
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
    board.addEventListener("click", (event) => {
      if (selection === undefined || !ready) return;
      const box = canvas.getBoundingClientRect();
      const keyboard = event.detail === 0;
      const slot = keyboard
        ? (cursor ?? 0)
        : ctx.isPointInPath(
              pieceOutline(cut, selection),
              ((event.clientX - box.left) * boardWidth) / box.width,
              ((event.clientY - box.top) * boardHeight) / box.height,
            )
          ? selection
          : -1;
      if (slot === selection) place(selection, slot, keyboard);
      else
        feedback.textContent = keyboard
          ? `${position(slot)} · that piece goes in a different space.`
          : "That piece goes in a different space.";
    });
    pieces.forEach((button) =>
      button.addEventListener("click", (event) => {
        const piece = Number(button.dataset.piece);
        selection = selection === piece ? undefined : piece;
        pieces.forEach((item) =>
          item.setAttribute(
            "aria-pressed",
            String(Number(item.dataset.piece) === selection),
          ),
        );
        if (selection !== undefined && event.detail === 0) board.focus();
      }),
    );
  }
  return { markup, bind };
}
