import { emptyLayout, type AttemptLayout } from "./attempt-layout";
import { newPlayDefaults, permittedGrids, type PlayOwner } from "./play-rules";
import { pictureCredit, pictureImage, type Artwork } from "./catalogue";
import { photoPuzzle, sharpAt } from "./photo-puzzles";
import { paintBoard } from "./cut-canvas";
import {
  defaultGrid,
  findGrid,
  gridPresets,
  tableModes,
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
import {
  benchmarkMinimumPieces,
  renderAdvice,
  renderDetailExplanation,
  renderBenchmark,
} from "./render-benchmark";
import "./puzzle-setup.css";

const quickLadder = ["2x2", "3x2", "4x3", "6x4", "8x6"];

export const countLabel = (count: number) => count.toLocaleString("en-US");
export const gridLabel = (grid: GridPreset) => `${grid.columns} × ${grid.rows}`;

export function chooseCut(
  art: Artwork,
  initialGrid: GridPreset,
  lastGrid: GridPreset | undefined,
  owner: PlayOwner,
  fromKeyboard: boolean,
) {
  const allowed = permittedGrids(owner);
  const crop = photoPuzzle(art.id)?.photo.crop;
  const cap = owner.kind === "named" ? owner.permissions?.maxPieces : undefined;
  const allowTurning =
    owner.kind !== "named" || owner.permissions?.allowTurning !== false;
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
  // Three quick sizes ending at the current size, so it is always one of them.
  const quickFor = (current: GridPreset) => {
    const ladder = gridPresets.filter(
      (preset) =>
        preset === current ||
        (quickLadder.includes(preset.id) && allowed.includes(preset)),
    );
    const end = Math.min(
      Math.max(ladder.indexOf(current) + 1, 3),
      ladder.length,
    );
    return ladder.slice(Math.max(end - 3, 0), end);
  };
  let quickGrids = quickFor(initialGrid);
  const gridButton = (preset: GridPreset, illustrated = false) => {
    const last = illustrated && preset === lastGrid;
    return `<button type="button" class="size-choice" data-grid="${preset.id}" aria-label="${countLabel(preset.count)} pieces, ${preset.columns} columns by ${preset.rows} rows${last ? ", like last time" : ""}" aria-pressed="false" ${allowed.includes(preset) ? "" : 'disabled aria-describedby="size-limit"'}>
      ${illustrated ? `<canvas aria-hidden="true" width="${boardWidth}" height="${boardHeight}"></canvas>` : ""}
      <strong>${countLabel(preset.count)}</strong><small>${last ? "Like last time" : gridLabel(preset)}</small>
    </button>`;
  };
  dialog.innerHTML = `<section class="setup-art">
    <button type="button" class="secondary setup-back" ${fromKeyboard ? "autofocus" : ""}>Back</button>
    <div class="setup-preview">${pictureImage(art, "picture", false, "")}
      <canvas width="${boardWidth}" height="${boardHeight}" aria-hidden="true"></canvas>
    </div>
    <h2 id="setup-title" tabindex="-1" ${fromKeyboard ? "" : "autofocus"}>${art.title}</h2>${pictureCredit(art)}
  </section>
  <section class="setup-options" aria-labelledby="setup-size-title">
    <div class="setup-choices">
      <h3 id="setup-size-title">How many pieces?</h3>
      <fieldset class="setup-quick" aria-label="Quick sizes"><div class="size-options"></div></fieldset>
      ${cap === undefined ? "" : `<p id="size-limit">New puzzles can use up to ${countLabel(cap)} pieces.</p>`}
      <button type="button" class="setup-more" aria-expanded="false" aria-controls="setup-all">More options</button>
      <div class="setup-all" id="setup-all" hidden>
        ${tableModes
          .map(
            (mode) =>
              `<fieldset data-mode="${mode}"><legend>${mode}</legend><div class="size-options">${gridPresets
                .filter((preset) => preset.mode === mode)
                .map((preset) => gridButton(preset))
                .join("")}</div></fieldset>`,
          )
          .join("")}
        <label class="setup-turning"><span><strong>Turn pieces</strong> <small>${allowTurning ? "Fixed when this puzzle starts" : "Turning is off for new puzzles"}</small></span><input type="checkbox" name="turning" ${newPlayDefaults(owner, grid).turning ? "checked" : ""} ${allowTurning ? "" : "disabled"} /></label>
      </div>
      <p class="setup-soft-warning" hidden>The photo may look soft at this size.</p>
      <p class="visually-hidden" role="status"></p>
    </div>
    <div class="setup-start">
      <div class="setup-performance" hidden>
        <strong class="setup-performance-title"><span aria-hidden="true">◴</span> ${renderAdvice}</strong>
        <p>${renderDetailExplanation}</p>
        <label class="setup-turning"><span>Use lower rendering detail</span><input type="checkbox" role="switch" name="lowerDetail"></label>
      </div>
      <p class="visually-hidden" role="status" data-render-status></p>
      <button type="button" class="primary setup-play"><span>Play</span><small></small></button>
    </div>
  </section>`;
  document.body.append(dialog);
  dialog.showModal();

  const preview = dialog.querySelector<HTMLCanvasElement>(
    ".setup-preview canvas",
  )!;
  const image = dialog.querySelector<HTMLImageElement>(".setup-preview img")!;
  const fit = dialog.querySelector('.setup-choices > [role="status"]')!;
  const softWarning = dialog.querySelector<HTMLElement>(".setup-soft-warning")!;
  const play = dialog.querySelector<HTMLButtonElement>(".setup-play")!;
  const playSize = play.querySelector("small")!;
  const quick = dialog.querySelector(".setup-quick .size-options")!;
  const more = dialog.querySelector<HTMLButtonElement>(".setup-more")!;
  const sizeTitle = dialog.querySelector("#setup-size-title")!;
  const all = dialog.querySelector<HTMLElement>(".setup-all")!;
  let decoded = false;
  function paintQuick() {
    if (!decoded) return;
    quickGrids.forEach((preset) =>
      paintBoard(
        quick.querySelector<HTMLCanvasElement>(
          `[data-grid="${preset.id}"] canvas`,
        )!,
        createCut(preset, { ...inputs(), grid: preset.id }),
        image,
        undefined,
        7,
      ),
    );
  }
  function renderQuick() {
    quick.innerHTML = quickGrids
      .map((preset) => gridButton(preset, true))
      .join("");
    paintQuick();
  }
  renderQuick();
  function showAll(open: boolean) {
    all.hidden = !open;
    dialog.classList.toggle("setup-expanded", open);
    more.setAttribute("aria-expanded", String(open));
    more.textContent = open ? "Fewer options" : "More options";
    sizeTitle.textContent = open ? "More options" : "How many pieces?";
    if (!open && !quickGrids.includes(grid)) {
      quickGrids = quickFor(grid);
      renderQuick();
      update();
    }
  }
  function showFit() {
    const width = preview.getBoundingClientRect().width;
    const soft = crop !== undefined && !sharpAt(crop, grid);
    softWarning.hidden = !soft;
    const details = `${countLabel(grid.count)} pieces · ${grid.columns} columns × ${grid.rows} rows · ${Math.round(width / grid.columns)} × ${Math.round((width * 0.75) / grid.rows)} px at preview fit · ${owner.preferences?.pinnedMode ?? grid.mode} · Turning ${turning.checked ? "on" : "off"}${soft ? " · The photo may look soft at this size." : ""}`;
    if (fit.textContent !== details) fit.textContent = details;
  }
  const performanceNotice =
    dialog.querySelector<HTMLElement>(".setup-performance")!;
  const lowerDetail = dialog.querySelector<HTMLInputElement>(
    '[name="lowerDetail"]',
  )!;
  const playText = play.querySelector("span")!;
  const renderStatus = dialog.querySelector("[data-render-status]")!;
  let benchmarkSlow = false;
  let benchmarkStarted = false;
  function updatePerformance() {
    const large = grid.count >= benchmarkMinimumPieces;
    const warn = large && benchmarkSlow;
    if (performanceNotice.hidden === warn) {
      performanceNotice.hidden = !warn;
      renderStatus.textContent = warn ? renderAdvice : "";
    }
    const action = warn
      ? lowerDetail.checked
        ? "Play with lower detail"
        : "Start anyway"
      : "Play";
    playText.textContent = action;
    play.setAttribute(
      "aria-label",
      `${action} ${countLabel(grid.count)} pieces`,
    );
    if (!large || benchmarkStarted) return;
    benchmarkStarted = true;
    void renderBenchmark().then((advice) => {
      if (!dialog.isConnected) return;
      benchmarkSlow = advice === "slow";
      if (benchmarkSlow) updatePerformance();
    });
  }
  lowerDetail.addEventListener("change", updatePerformance);
  function update() {
    const label = `${countLabel(grid.count)} pieces`;
    updatePerformance();
    playSize.textContent = label;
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
  const turning = dialog.querySelector<HTMLInputElement>('[name="turning"]')!;
  turning.addEventListener("change", showFit);
  const resize = new ResizeObserver(showFit);
  resize.observe(preview);
  void image
    .decode()
    .then(() => {
      if (!dialog.isConnected) return;
      decoded = true;
      update();
      paintQuick();
    })
    .catch(() => {});
  update();

  type Choice = SeededCutInputs & {
    layout?: AttemptLayout;
    lowerDetail?: boolean;
  };
  return new Promise<Choice | undefined>((resolve) => {
    let choice: Choice | undefined;
    dialog.addEventListener(
      "close",
      () => {
        resize.disconnect();
        dialog.remove();
        resolve(choice);
      },
      { once: true },
    );
    dialog.addEventListener("click", (event) => {
      if (!(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLButtonElement>("button");
      if (button?.dataset.grid) {
        grid = findGrid(button.dataset.grid) ?? defaultGrid;
        update();
      } else if (button === more) {
        showAll(!dialog.classList.contains("setup-expanded"));
      } else if (button?.matches(".setup-play")) {
        if (!allowed.includes(grid)) return;
        choice = {
          ...inputs(),
          lowerDetail: !performanceNotice.hidden && lowerDetail.checked,
          layout: emptyLayout(
            turning.checked,
            newPlayDefaults(owner, grid).choices.snap,
          ),
        };
        dialog.close();
      } else if (button?.matches(".setup-back")) dialog.close();
    });
  });
}
