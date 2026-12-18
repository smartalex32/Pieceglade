import { pictureCredit, pictureImage, type Artwork } from "./catalogue";
import { paintBoard } from "./cut-canvas";
import {
  defaultGrid,
  findGrid,
  gridPresets,
  type GridPreset,
} from "./puzzle-grids";
import {
  boardHeight,
  boardWidth,
  createCut,
  cutDigest,
  seededEngineVersion,
  type SeededCutInputs,
} from "./seeded-cut";
import "./puzzle-setup.css";

export const countLabel = (count: number) => count.toLocaleString("en-US");
export const gridLabel = (grid: GridPreset) => `${grid.columns} × ${grid.rows}`;

export function chooseCut(
  art: Artwork,
  initialGrid: GridPreset,
  lastGrid?: GridPreset,
) {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  let grid = initialGrid;
  const inputs = (): SeededCutInputs => ({
    engineVersion: seededEngineVersion,
    artworkVersion: art.id,
    grid: grid.id,
    seed,
  });
  const dialog = document.createElement("dialog");
  dialog.className = "puzzle-setup";
  dialog.setAttribute("aria-labelledby", "setup-title");
  const quickGrids = [findGrid("3x2")!, findGrid("4x3")!, findGrid("6x4")!];
  const gridButton = (preset: GridPreset, illustrated = false) =>
    `<button type="button" class="size-choice" data-grid="${preset.id}" aria-label="${countLabel(preset.count)} pieces, ${preset.columns} columns by ${preset.rows} rows" aria-pressed="false">
      ${illustrated ? `<canvas aria-hidden="true" width="${boardWidth}" height="${boardHeight}"></canvas>` : ""}
      <strong>${countLabel(preset.count)}</strong><small>${gridLabel(preset)}</small>
    </button>`;
  dialog.innerHTML = `<section class="setup-art">
    <button type="button" class="secondary setup-back" autofocus>Back</button>
    <div class="setup-preview">${pictureImage(art, "picture", false, "")}
      <canvas width="${boardWidth}" height="${boardHeight}" aria-hidden="true"></canvas>
    </div>
    <h2 id="setup-title">${art.title}</h2>${pictureCredit(art)}
  </section>
  <section class="setup-options" aria-label="Puzzle size">
    <button type="button" class="primary setup-play"><span>Play</span><small></small></button>
    <fieldset><legend>Or pick how many</legend><div class="size-options">${quickGrids.map((preset) => gridButton(preset, true)).join("")}</div></fieldset>
    <details><summary>More options</summary>
      ${(["Playroom", "Studio", "Workshop"] as const)
        .map(
          (mode) =>
            `<fieldset data-mode="${mode}"><legend>${mode}</legend><div class="size-options">${gridPresets
              .filter((preset) => preset.mode === mode)
              .map((preset) => gridButton(preset))
              .join("")}</div></fieldset>`,
        )
        .join("")}
    </details>
    <p class="fit-details" role="status"></p>
    <button type="button" class="primary setup-start">Start puzzle</button>
  </section>`;
  document.body.append(dialog);
  dialog.showModal();

  const preview = dialog.querySelector<HTMLCanvasElement>(
    ".setup-preview canvas",
  )!;
  const image = dialog.querySelector<HTMLImageElement>(".setup-preview img")!;
  const fit = dialog.querySelector(".fit-details")!;
  const play = dialog.querySelector(".setup-play small")!;
  const start = dialog.querySelector(".setup-start")!;
  const options = dialog.querySelector("details")!;
  let decoded = false;
  function showFit() {
    const width = preview.getBoundingClientRect().width;
    fit.textContent = `${countLabel(grid.count)} pieces · ${grid.columns} columns × ${grid.rows} rows · ${Math.round(width / grid.columns)} × ${Math.round((width * 0.75) / grid.rows)} px at preview fit`;
  }
  function update() {
    const label = `${countLabel(grid.count)} pieces`;
    play.textContent = label + (lastGrid === grid ? " · like last time" : "");
    start.textContent = `Start puzzle · ${label}`;
    dialog
      .querySelectorAll<HTMLButtonElement>("[data-grid]")
      .forEach((button) =>
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.grid === grid.id),
        ),
      );
    showFit();
    const cut = createCut(grid, inputs());
    preview.dataset.cut = cutDigest(cut);
    if (decoded) paintBoard(preview, cut, image);
  }
  const resize = new ResizeObserver(showFit);
  resize.observe(preview);
  void image
    .decode()
    .then(() => {
      if (!dialog.isConnected) return;
      decoded = true;
      update();
      quickGrids.forEach((preset) => {
        const canvas = dialog.querySelector<HTMLCanvasElement>(
          `[data-grid="${preset.id}"] canvas`,
        )!;
        paintBoard(
          canvas,
          createCut(preset, { ...inputs(), grid: preset.id }),
          image,
          undefined,
          7,
        );
      });
    })
    .catch(() => {});
  update();

  return new Promise<SeededCutInputs | undefined>((resolve) => {
    let choice: SeededCutInputs | undefined;
    dialog.addEventListener(
      "close",
      () => {
        resize.disconnect();
        dialog.remove();
        resolve(choice);
      },
      { once: true },
    );
    options.addEventListener("toggle", () => {
      dialog.classList.toggle("all-sizes", options.open);
    });
    dialog.addEventListener("click", (event) => {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLButtonElement>("button");
      if (button?.dataset.grid) {
        grid = findGrid(button.dataset.grid) ?? defaultGrid;
        update();
      } else if (button?.matches(".setup-play, .setup-start")) {
        choice = inputs();
        dialog.close();
      } else if (button?.matches(".setup-back")) dialog.close();
    });
  });
}
