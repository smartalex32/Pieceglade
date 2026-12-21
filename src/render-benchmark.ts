import { starter } from "./catalogue";
import { paintPiece } from "./cut-canvas";
import { findGrid } from "./puzzle-grids";
import { createCut, seededEngineVersion } from "./seeded-cut";

export const benchmarkMinimumPieces = 750;
export const renderAdvice = "This puzzle may feel slow on this device.";
export const renderDetailExplanation =
  "Lower detail can make the board and tray less sharp. The puzzle and saving work the same.";
const storageKey = "pieceglade:render-benchmark:v1";
type Benchmark = "fast" | "slow" | "unavailable";
let result: Promise<Benchmark> | undefined;

/**
 * Time three batches of textured 4,000-piece tray tiles with the production
 * Canvas 2D painter. Use a 25 ms budget (40 FPS), not input-event cadence.
 * This is an advisory proxy, not a measurement of sustained physical play.
 */
async function measure(): Promise<Benchmark> {
  try {
    const cached = localStorage.getItem(storageKey);
    if (cached === "fast" || cached === "slow") return cached;
  } catch {
    // The advisory still works in this session without storage.
  }
  try {
    const image = new Image();
    image.src = starter.src;
    await image.decode();
    const grid = findGrid("80x50")!;
    const cut = createCut(grid, {
      engineVersion: seededEngineVersion,
      artworkVersion: starter.id,
      grid: grid.id,
      seed: 1,
    });
    const tiles = Array.from({ length: 24 }, () => {
      const canvas = document.createElement("canvas");
      canvas.width = 140;
      canvas.height = 140;
      return canvas;
    });
    const samples: number[] = [];
    for (let run = 0; run < 3; run++) {
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => resolve()),
      );
      if (document.hidden) return "unavailable";
      const start = performance.now();
      tiles.forEach((tile, index) =>
        paintPiece(tile, cut, image, index + run * tiles.length, 0, 5),
      );
      // Read a rendered pixel from each tile to include deferred drawing.
      for (const tile of tiles)
        tile.getContext("2d")!.getImageData(70, 70, 1, 1);
      samples.push(performance.now() - start);
    }
    samples.sort((a, b) => a - b);
    const advice = samples[1] > 25 ? "slow" : "fast";
    try {
      localStorage.setItem(storageKey, advice);
    } catch {
      // A denied cache does not discard the result.
    }
    return advice;
  } catch {
    return "unavailable";
  }
}

export function renderBenchmark() {
  return (result ??= new Promise<Benchmark>((resolve) => {
    const timeout = window.setTimeout(() => resolve("unavailable"), 1500);
    void measure().then((advice) => {
      window.clearTimeout(timeout);
      resolve(advice);
    });
  }));
}

export function confirmRenderDetail() {
  const opener = document.activeElement;
  const dialog = document.createElement("dialog");
  dialog.className = "player-dialog render-advice-dialog";
  dialog.setAttribute("aria-labelledby", "render-advice-title");
  dialog.innerHTML = `
    <h2 id="render-advice-title">${renderAdvice}</h2>
    <p>${renderDetailExplanation}</p>
    <form method="dialog" class="player-actions">
      <button class="secondary" value="cancel" autofocus>Back</button>
      <button class="secondary" value="lower">Play with lower detail</button>
      <button class="primary" value="full">Start anyway</button>
    </form>`;
  return new Promise<boolean | undefined>((resolve) => {
    dialog.addEventListener(
      "close",
      () => {
        const choice = dialog.returnValue;
        dialog.remove();
        if (opener instanceof HTMLElement)
          opener.focus({ preventScroll: true });
        resolve(
          choice === "lower" ? true : choice === "full" ? false : undefined,
        );
      },
      { once: true },
    );
    document.body.append(dialog);
    dialog.showModal();
  });
}
