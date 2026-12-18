import "@fontsource/nunito/latin-400.css";
import "@fontsource/nunito/latin-700.css";
import "@fontsource/nunito/latin-900.css";
import "./style.css";
import artwork from "./dino-valley.svg?url";
import {
  boardHeight,
  boardWidth,
  home,
  pieceHeight,
  pieces,
  piecePath,
  pieceWidth,
  place,
  fitsDrop,
} from "./puzzle";

const app = document.querySelector<HTMLElement>("#app")!;
const mark = `<svg aria-hidden="true" viewBox="0 0 48 48"><circle cx="24" cy="9" r="4.1" fill="#f47b3b" stroke="#1e2440" stroke-width="2.5"/><rect x="5" y="15" width="38" height="28" rx="8" fill="#1e2440"/><path fill="#6cbca5" d="M5 33q11-10 23-3 8 5 15 0v5a8 8 0 0 1-8 8H13a8 8 0 0 1-8-8Z"/><path fill="#157669" d="M5 38q11-8 23-3 8 4 15 1a8 8 0 0 1-8 7H13a8 8 0 0 1-8-5Z"/></svg>`;
const brand = `<div class="brand">${mark}<span>Piece<span class="wordmark-end">glade</span></span></div>`;
const picture = (className: string) =>
  `<img class="${className}" src="${artwork}" alt="Dino Valley" width="1200" height="900" draggable="false" />`;

let placed: ReadonlySet<number>;
let selected: number | undefined;
let order = [2, 0, 3, 1];
let gesture:
  { id: number; x: number; y: number; proxy?: HTMLElement } | undefined;

const status = document.createElement("div");
status.className = "visually-hidden";
status.setAttribute("role", "status");
app.before(status);

function progressDots() {
  return `<div class="dots" aria-hidden="true">${pieces.map((_, index) => `<span class="${index < placed.size ? "filled" : ""}"></span>`).join("")}</div>`;
}

function clearGesture() {
  gesture?.proxy?.remove();
  gesture = undefined;
}

function boardPoint(event: MouseEvent, offset = 0) {
  const transform = app
    .querySelector<SVGSVGElement>(".board-image")
    ?.getScreenCTM();
  return (
    transform &&
    new DOMPoint(event.clientX, event.clientY - offset).matrixTransform(
      transform.inverse(),
    )
  );
}

function welcome() {
  clearGesture();
  status.textContent = "";
  app.innerHTML = `<section class="welcome">
    <div class="welcome-copy">${brand}
      <h1>Jigsaw puzzles for everyone at home.</h1>
      <p>A little puzzle with a big picture. Start a guest table and see what fits.</p>
      <button class="primary" type="button">Just play</button>
    </div>
    <div class="preview">${picture("picture")}</div>
  </section>`;
  app.querySelector("button")!.addEventListener("click", start);
}

function start(event: MouseEvent) {
  placed = new Set();
  selected = undefined;
  renderTable();
  app.scrollIntoView({ block: "start" });
  app
    .querySelector<HTMLElement>("h1")!
    .focus({ preventScroll: event.detail !== 0 });
}

function artworkLayer() {
  return `<image href="${artwork}" width="${boardWidth}" height="${boardHeight}" />`;
}

function clippedPiece(piece: number, id: string) {
  const path = piecePath(piece);
  return `<defs><clipPath id="${id}"><path d="${path}" /></clipPath></defs>
    <g clip-path="url(#${id})">${artworkLayer()}</g><path class="piece-outline" d="${path}" />`;
}

function pieceImage(piece: number, id: string) {
  const { x, y } = home(piece);
  return `<svg aria-hidden="true" viewBox="${x - 75} ${y - 75} ${pieceWidth + 150} ${pieceHeight + 150}">${clippedPiece(piece, id)}</svg>`;
}

function renderTable() {
  clearGesture();
  status.textContent = `${placed.size} of ${pieces.length} pieces placed`;
  app.innerHTML = `<section class="table">
    <header class="table-header"><button type="button" class="secondary home">Home</button>
      <h1 tabindex="-1">Dino Valley</h1>
      <div class="progress">${progressDots()}</div>
    </header>
    <div class="play-area">
      <div class="board" role="group" aria-label="Puzzle board">
        <svg class="board-image" aria-hidden="true" viewBox="0 0 ${boardWidth} ${boardHeight}">
          <g class="ghost">${artworkLayer()}</g>
          ${pieces.map((_, piece) => (placed.has(piece) ? clippedPiece(piece, `placed-${piece}`) : `<path class="guide" data-shape="${piece}" d="${piecePath(piece)}"/>`)).join("")}
        </svg>
        ${pieces.map((name, piece) => `<button class="space" type="button" data-slot="${piece}" aria-label="${name} space" ${placed.has(piece) ? "disabled" : ""}></button>`).join("")}
      </div>
      <div class="shelf" role="group" aria-label="Loose pieces">
        ${order.map((piece) => `<div class="shelf-cell">${placed.has(piece) ? "" : `<button class="piece" type="button" data-piece="${piece}" aria-label="${pieces[piece]} piece" aria-pressed="${piece === selected}">${pieceImage(piece, `loose-${piece}`)}</button>`}</div>`).join("")}
      </div>
    </div>
    <p class="instruction">Drag a piece, or tap it and then tap its space.</p>
  </section>`;
  app.querySelector(".home")!.addEventListener("click", welcome);
  app.querySelector(".board")!.addEventListener("click", (event) => {
    if (selected === undefined || !(event instanceof MouseEvent)) return;
    if (event.detail === 0) {
      if (event.target instanceof HTMLButtonElement) {
        attempt(selected, Number(event.target.dataset.slot), true);
      }
      return;
    }
    const point = boardPoint(event);
    const shape = app.querySelector<SVGPathElement>(
      `[data-shape="${selected}"]`,
    );
    if (point && shape?.isPointInFill(point)) attempt(selected, selected);
  });
  app.querySelectorAll<HTMLButtonElement>("[data-piece]").forEach(bindPiece);
}

function attempt(piece: number, slot: number, fromKeyboard = false) {
  const next = place(placed, piece, slot);
  if (next === placed) return;
  placed = next;
  selected = undefined;
  if (placed.size === pieces.length) {
    finish(fromKeyboard);
  } else {
    renderTable();
    if (fromKeyboard) app.querySelector<HTMLButtonElement>(".piece")!.focus();
  }
}

function bindPiece(button: HTMLButtonElement) {
  const piece = Number(button.dataset.piece);

  function selectPiece() {
    selected = selected === piece ? undefined : piece;
    app.querySelectorAll<HTMLButtonElement>("[data-piece]").forEach((item) => {
      item.setAttribute(
        "aria-pressed",
        String(Number(item.dataset.piece) === selected),
      );
    });
  }

  button.addEventListener("click", (event) => {
    if (event.detail === 0) selectPiece();
  });

  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary || gesture) return;
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY };
    button.setPointerCapture(event.pointerId);
  });

  button.addEventListener("pointermove", (event) => {
    if (!gesture || event.pointerId !== gesture.id) return;
    if (
      !gesture.proxy &&
      Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < 8
    )
      return;
    if (!gesture.proxy) {
      const proxy = document.createElement("div");
      const board = app.querySelector(".board")!.getBoundingClientRect();
      proxy.className = "held-piece";
      proxy.style.width = `${(board.width * (pieceWidth + 150)) / boardWidth}px`;
      proxy.innerHTML = pieceImage(piece, `held-${piece}`);
      document.body.append(proxy);
      gesture.proxy = proxy;
    }
    gesture.proxy.style.left = `${event.clientX}px`;
    gesture.proxy.style.top = `${event.clientY - lift(event)}px`;
  });

  button.addEventListener("pointerup", (event) => {
    if (!gesture || event.pointerId !== gesture.id) return;
    const dragged = Boolean(gesture.proxy);
    clearGesture();
    if (!dragged) {
      const box = button.getBoundingClientRect();
      if (
        event.clientX >= box.left &&
        event.clientX <= box.right &&
        event.clientY >= box.top &&
        event.clientY <= box.bottom
      ) {
        selectPiece();
      }
      return;
    }
    const point = boardPoint(event, lift(event));
    if (point && fitsDrop(piece, point.x, point.y)) attempt(piece, piece);
  });

  for (const type of ["pointercancel", "lostpointercapture"] as const) {
    button.addEventListener(type, (event) => {
      if (gesture?.id === event.pointerId) clearGesture();
    });
  }
}

function lift(event: PointerEvent) {
  return event.pointerType === "touch" ? 24 : 0;
}

function finish(fromKeyboard: boolean) {
  clearGesture();
  status.textContent = `${placed.size} of ${pieces.length} pieces placed`;
  app.innerHTML = `<section class="finish">
    <div class="preview">${picture("picture")}</div>
    <div class="finish-copy"><h1 tabindex="-1">You did it!</h1><p>Dino Valley · all ${pieces.length} pieces</p>
      <div class="finish-progress">${progressDots()}</div>
      <button class="primary again" type="button">Again</button>
      <button class="secondary home" type="button">Home</button>
    </div>
  </section>`;
  app
    .querySelector<HTMLButtonElement>(".again")!
    .addEventListener("click", (event) => {
      order = [...order.slice(1), order[0]];
      start(event);
    });
  app.querySelector(".home")!.addEventListener("click", welcome);
  app.querySelector<HTMLElement>("h1")!.focus({ preventScroll: !fromKeyboard });
}

welcome();
