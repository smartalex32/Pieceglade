import "./photo-import.css";
import {
  changePhotoPuzzle,
  newId,
  PhotoPermissionChanged,
  photoChangeKey,
  readSavedPhotos,
  readPhotoPermission,
  savePhotoPuzzle,
} from "./guest-save";
import { grownUpGate } from "./grown-up-gate";
import { photoPermissionVersion } from "./photo-permission-version";
import {
  cropFrame,
  drawTurned,
  turnedSize,
  type Point,
  type Size,
} from "./photo-crop";
import type {
  PhotoOutput,
  PhotoRequest,
  PhotoResponse,
} from "./photo-import-worker";
import { findGrid, type GridPreset } from "./puzzle-grids";
import { permittedGrids, quickPlayGrid, type PlayOwner } from "./play-rules";
import { countLabel, gridLabel } from "./puzzle-setup";
import {
  photoPuzzle,
  photoPuzzles,
  setPhotoPuzzles,
  sharpAt,
  type ListedPhoto,
  type PhotoPuzzle,
} from "./photo-puzzles";
import { renderPhoto } from "./photo-render";
import PhotoWorker from "./photo-import-worker?worker";

import { makeChoices, sources } from "./make-view";

export function mountPhotoImport(
  panel: HTMLElement,
  player: string | null,
  playerName: string,
  classic: boolean,
  playSettings: BroadcastChannel,
  owner: () => PlayOwner,
  play: (
    id: string,
    fromKeyboard: boolean,
    grid?: GridPreset,
    output?: PhotoOutput,
  ) => void,
) {
  const status = panel.querySelector<HTMLElement>(".photo-status")!;
  const body = panel.querySelector<HTMLElement>(".photo-body")!;
  let worker: Worker | undefined;
  let preview: ImageBitmap | undefined;
  let url: string | undefined;
  let invalidatePicker: (() => void) | undefined;
  let disposed = false;
  let generation: AbortController | undefined;

  function clear() {
    generation?.abort();
    generation = undefined;
    worker?.terminate();
    worker = undefined;
    preview?.close();
    preview = undefined;
    if (url) URL.revokeObjectURL(url);
    url = undefined;
    invalidatePicker = undefined;
  }

  const current = () => !disposed && panel.isConnected;

  function message(text: string) {
    status.textContent = text;
  }

  function choose(text = "", focus = false) {
    clear();
    panel.dataset.makePhase = "choose";
    panel.insertBefore(status, body);
    body.innerHTML = makeChoices(classic);
    message(text);
    const input = body.querySelector("input")!;
    const buttons = [
      ...body.querySelectorAll<HTMLButtonElement>("[data-photo-source]"),
    ];
    const actions = body.querySelector<HTMLDialogElement>(
      ".photo-permission-actions",
    )!;
    const open = actions.querySelector<HTMLButtonElement>(".photo-open")!;
    const resting = body.querySelector<HTMLElement>(".make-resting")!;
    const privacy = body.querySelector<HTMLElement>(".make-privacy")!;
    const strip = body.querySelector<HTMLElement>(".make-strip")!;
    const sourceGrid = body.querySelector<HTMLElement>(".photo-sources")!;
    const lead = body.querySelector<HTMLElement>(".make-lead")!;
    const ask = body.querySelector<HTMLElement>(".make-ask")!;
    const settings = body.querySelector<HTMLButtonElement>(".make-settings")!;
    let permission: Awaited<ReturnType<typeof readPhotoPermission>> | undefined;
    let pending = false;
    let revision: number | undefined;
    let awaitingFile = false;
    let version: string | undefined;
    let source = 0;
    const changed = "Photo permission changed. Choose a source again.";
    const checkFailed = "Photo permission could not be checked. Try again.";
    const playerChanged =
      "The active player changed. Use the player menu to choose who is making the puzzle.";

    function reflectPermission() {
      const off = permission?.decision === "off";
      resting.hidden = !off;
      privacy.hidden = sourceGrid.hidden = lead.hidden = off;
      strip.classList.toggle("make-strip-resting", off);
      ask.hidden = permission?.decision !== "ask";
      if (off)
        resting.querySelector(".make-off-reason")!.textContent =
          `A grown-up has turned off making new photo puzzles for ${playerName}. Your saved photo puzzles below still work.`;
      buttons.forEach((button) => {
        button.disabled = permission?.decision === "player-changed";
      });
    }

    let read = 0;
    async function refreshPermission(restoreFocus = false) {
      const request = ++read;
      try {
        const latest = await readPhotoPermission(player);
        if (!current() || !input.isConnected || request !== read) return;
        permission = latest;
        reflectPermission();
        if (latest.decision === "player-changed") message(playerChanged);
        if (restoreFocus) {
          if (latest.decision === "off") resting.querySelector("h2")!.focus();
          else if (!buttons[0].disabled) buttons[0].focus();
        }
      } catch {
        if (!current() || !input.isConnected || request !== read) return;
        permission = undefined;
        reflectPermission();
        message(checkFailed);
        if (restoreFocus) buttons[0].focus();
      }
    }

    invalidatePicker = () => {
      if (actions.open) choose(changed, true);
      else if (!pending && !awaitingFile)
        void refreshPermission(
          buttons.includes(document.activeElement as HTMLButtonElement),
        );
    };

    function launch(approvedVersion: string) {
      try {
        if (photoPermissionVersion() !== approvedVersion) {
          choose(changed, true);
          return;
        }
      } catch {
        choose(checkFailed, true);
        return;
      }
      const { accept, capture } = sources[source];
      input.accept = accept;
      if (capture) input.setAttribute("capture", capture);
      else input.removeAttribute("capture");
      version = approvedVersion;
      awaitingFile = true;
      message("");
      // WebKit needs the native file input activated during this tap.
      input.click();
    }

    async function request(index: number) {
      if (pending || !current() || document.querySelector("dialog[open]"))
        return;
      source = index;
      awaitingFile = false;
      revision = undefined;
      version = undefined;
      if (permission?.decision === "open") {
        launch(permission.version);
        return;
      }
      pending = true;
      message("Checking photo permission.");
      try {
        let latest = await readPhotoPermission(player);
        if (!current() || !input.isConnected) return;
        if (latest.decision === "ask") {
          buttons[source].focus();
          revision = await grownUpGate("photo");
          if (!current() || !input.isConnected) return;
          if (revision === undefined) {
            message("Photo access was cancelled.");
            buttons[source].focus();
            return;
          }
          latest = await readPhotoPermission(player, revision);
        }
        if (!current() || !input.isConnected) return;
        if (latest.decision !== "open") {
          choose(
            latest.decision === "player-changed" ? playerChanged : "",
            true,
          );
          return;
        }
        version = latest.version;
        if (revision === undefined) permission = latest;
        const { title, art } = sources[source];
        actions.querySelector("img")!.src = art;
        actions.querySelector("h2")!.textContent = [
          "Ready for your photos",
          "Ready for the camera",
          "Ready for your files",
        ][source];
        actions.querySelector(".make-picker-note")!.textContent =
          `Your device opens ${["its photo picker", "the camera", "its file picker"][source]} next. Only the picture you pick comes into Pieceglade.`;
        open.querySelector("span")!.textContent = [
          "Open the photo picker",
          "Open the camera",
          "Open the file picker",
        ][source];
        actions.querySelector<HTMLElement>(".make-approved")!.hidden =
          revision === undefined;
        actions.dataset.source = title.toLowerCase();
        message("");
        buttons[source].focus();
        actions.showModal();
        open.focus();
      } catch {
        if (current() && input.isConnected) choose(checkFailed, true);
      } finally {
        pending = false;
      }
    }

    buttons.forEach((button, index) =>
      button.addEventListener("click", () => void request(index)),
    );
    open.addEventListener("click", () => {
      if (!current() || !actions.open || !version) return;
      actions.close();
      launch(version);
    });
    actions
      .querySelector(".photo-cancel")!
      .addEventListener("click", () => actions.close());
    settings.addEventListener("click", () =>
      panel.dispatchEvent(new Event("photo-settings")),
    );
    void refreshPermission(focus);
    input.addEventListener("cancel", () => {
      awaitingFile = false;
      revision = undefined;
      message("No photo was chosen.");
    });
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      input.value = "";
      if (!file || !awaitingFile) return;
      awaitingFile = false;
      const approval = revision;
      const pickedVersion = version;
      revision = undefined;
      pending = true;
      let permission;
      try {
        permission = await readPhotoPermission(player, approval);
      } catch {
        if (current())
          choose("Photo permission could not be checked. Try again.", true);
        return;
      }
      if (!current() || !input.isConnected) return;
      if (
        permission.decision === "open" &&
        permission.version === pickedVersion
      )
        decode(file, permission.version);
      else if (permission.decision === "off") choose("", true);
      else
        choose(
          permission.decision === "player-changed" ? playerChanged : changed,
          true,
        );
    });
    const saved = body.querySelector<HTMLElement>(".saved-photo-puzzles")!;
    const more = body.querySelector<HTMLButtonElement>(".make-more")!;
    more.addEventListener("click", () => {
      saved.hidden = !saved.hidden;
      more.setAttribute("aria-expanded", String(!saved.hidden));
      more.textContent = saved.hidden ? "See all" : "Hide list";
    });
    function showSaved() {
      if (!current() || !saved.isConnected) return;
      const records = photoPuzzles();
      const open = more.getAttribute("aria-expanded") === "true";
      renderPhotoLists(saved, play, player, owner, message);
      saved.hidden = !open || !records.length;
      more.hidden = !records.length;
      const thumbs = body.querySelector(".make-thumbs")!;
      thumbs.replaceChildren(
        ...records.slice(0, 3).map(({ artwork }) => {
          const image = new Image();
          image.src = artwork.thumb;
          image.alt = "";
          return image;
        }),
      );
      body.querySelector(".make-count")!.textContent = records.length
        ? `${records.length} saved · play again any size`
        : "No photo puzzles saved yet";
    }
    updateList = showSaved;
    showSaved();
    void readSavedPhotos(player)
      .then((records) => {
        if (!current() || !saved.isConnected) return;
        setPhotoPuzzles(records);
        showSaved();
      })
      .catch(() => {
        if (current() && saved.isConnected && !status.textContent)
          message(
            "Saved photo puzzles could not be checked. Open this page again to retry.",
          );
      });
  }

  function decode(file: File, version: string) {
    panel.dataset.makePhase = "crop";
    invalidatePicker = undefined;
    updateList = undefined;
    body.innerHTML =
      '<h2 tabindex="-1">Opening your photo</h2><button class="secondary" type="button">Cancel</button>';
    body.querySelector("h2")!.focus();
    body
      .querySelector("button")!
      .addEventListener("click", () => choose("", true));
    message("Reading the photo on this device.");
    try {
      const session = new PhotoWorker();
      worker = session;
      session.onerror = () => {
        if (worker === session && current())
          choose(
            "This photo could not be opened here. Resize a copy or try another photo.",
            true,
          );
      };
      session.onmessage = ({ data }: MessageEvent<PhotoResponse>) => {
        if ("preview" in data) {
          if (worker !== session || !current()) {
            data.preview.close();
            return;
          }
          preview = data.preview;
          edit(data, data.suggestion, data.preview, session, version);
        } else if ("error" in data && worker === session && current())
          choose(data.error, true);
      };
      session.postMessage({ file } satisfies PhotoRequest);
    } catch {
      choose(
        "This browser could not open the photo. Try a current browser.",
        true,
      );
    }
  }

  function edit(
    original: Size,
    suggestion: Point,
    photo: ImageBitmap,
    session: Worker,
    version: string,
  ) {
    body.innerHTML = `
      <div class="photo-crop-intro">
        <h2 tabindex="-1">Crop your photo</h2>
        <p>Location and camera details are removed from saved copies. Photos stay on this device.</p>
      </div>
      <div class="photo-editor">
        <figure class="photo-frame">
          <div class="photo-stage"><canvas class="photo-canvas" role="img" aria-label="Photo with a landscape crop frame"></canvas></div>
          <figcaption>Drag the frame or use the move buttons. Pinch or use Zoom to adjust.</figcaption>
        </figure>
        <div class="photo-controls">
          <p class="photo-dimensions"></p>
          <label class="photo-zoom">Zoom <input type="range" min="1" max="4" step="0.05" value="1"></label>
          <fieldset class="photo-pan"><legend>Move crop</legend>
            <button class="secondary" type="button" data-pan="-1,0" aria-label="Move crop left">←</button>
            <button class="secondary" type="button" data-pan="0,-1" aria-label="Move crop up">↑</button>
            <button class="secondary" type="button" data-pan="0,1" aria-label="Move crop down">↓</button>
            <button class="secondary" type="button" data-pan="1,0" aria-label="Move crop right">→</button>
          </fieldset>
          <div class="photo-tools">
            <button class="secondary photo-turn" type="button" aria-label="Turn photo 90 degrees clockwise">Turn</button>
            <button class="secondary photo-reset" type="button" aria-label="Reset to suggested crop">Reset</button>
            <button class="secondary photo-thirds" type="button" aria-pressed="false">Thirds</button>
          </div>
          <label class="photo-original"><input type="checkbox"> Also keep the uncropped photo</label>
          <button class="primary photo-export" type="button">Preview crop</button>
          <button class="secondary photo-replace" type="button">Choose another photo</button>
        </div>
      </div>
      <section class="photo-result" aria-labelledby="photo-result-title" hidden>
        <h2 id="photo-result-title" tabindex="-1">Choose a puzzle size</h2>
        <div class="photo-result-layout">
          <img alt="Your cropped photo">
          <div class="photo-controls">
            <label>All sizes <select class="photo-size"></select></label>
            <div class="photo-tools photo-quick-sizes" aria-label="Suggested sizes"></div>
            <p class="photo-sharpness" aria-live="polite"></p>
            <p class="photo-space"></p>
            <div class="photo-tools">
              <button class="primary photo-make" type="button">Make puzzle</button>
              <button class="secondary photo-smaller" type="button" hidden></button>
              <button class="secondary photo-back" type="button">Back to crop</button>
            </div>
          </div>
        </div>
      </section>
      <section class="photo-generating photo-result-layout" aria-labelledby="photo-progress-title" hidden>
        <img alt="" class="photo-output-picture">
        <div class="photo-controls">
          <h2 id="photo-progress-title" tabindex="-1">Making your puzzle</h2>
          <progress max="100" value="0" aria-label="Puzzle generation"></progress>
          <p class="photo-cancel-note">Cancel keeps your crop and size.</p>
          <div><button class="secondary" type="button">Cancel</button></div>
        </div>
      </section>
      <section class="photo-ready photo-result-layout" aria-labelledby="photo-ready-title" hidden>
        <img class="photo-output-picture" alt="Your saved photo puzzle">
        <div class="photo-controls">
          <h2 id="photo-ready-title" tabindex="-1">Your puzzle is ready</h2>
          <p class="photo-ready-size"></p>
          <p>Your crop is saved on this device for replay at other sizes.</p>
          <div class="photo-tools">
            <button class="primary photo-play" type="button">Play now</button>
            <button class="secondary photo-later" type="button">Later</button>
          </div>
        </div>
      </section>`;
    const intro = body.querySelector<HTMLElement>(".photo-crop-intro")!;
    const editor = body.querySelector<HTMLElement>(".photo-editor")!;
    const result = body.querySelector<HTMLElement>(".photo-result")!;
    const canvas = body.querySelector("canvas")!;
    const dimensions = body.querySelector(".photo-dimensions")!;
    const slider = body.querySelector("input")!;
    const thirdsButton =
      body.querySelector<HTMLButtonElement>(".photo-thirds")!;
    const exportButton =
      body.querySelector<HTMLButtonElement>(".photo-export")!;
    const ctx = canvas.getContext("2d")!;
    let turns = 0;
    let zoom = 1;
    let center = suggestion;
    let thirds = false;
    let scale = 1;
    let size = original;
    let frame = cropFrame(size, center, zoom);
    const pointers = new Map<number, Point>();
    const maxZoom = Math.max(
      1,
      Math.min(4, Math.min(original.width, original.height) / 4),
    );
    slider.max = String(maxZoom);

    function render() {
      size = turnedSize(original, turns);
      frame = cropFrame(size, center, zoom);
      center = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 };
      const units = Math.floor(
        Math.min(1008, frame.width / 4, frame.height / 3),
      );
      dimensions.textContent = `4:3 · ${units * 4} × ${units * 3} pixels`;
      slider.value = String(zoom);
      scale = Math.min(760 / size.width, 440 / size.height);
      canvas.width = Math.max(1, Math.round(size.width * scale));
      canvas.height = Math.max(1, Math.round(size.height * scale));
      ctx.save();
      ctx.scale(scale, scale);
      drawTurned(ctx, photo, size, turns);
      ctx.restore();
      const { x, y, width, height } = frame;
      ctx.fillStyle = "rgba(0, 0, 0, .55)";
      ctx.beginPath();
      ctx.rect(0, 0, canvas.width, canvas.height);
      ctx.rect(x * scale, y * scale, width * scale, height * scale);
      ctx.fill("evenodd");
      ctx.strokeStyle = "white";
      ctx.lineWidth = 2;
      ctx.strokeRect(
        x * scale + 1,
        y * scale + 1,
        width * scale - 2,
        height * scale - 2,
      );
      if (thirds) {
        ctx.beginPath();
        for (const third of [1 / 3, 2 / 3]) {
          ctx.moveTo((x + width * third) * scale, y * scale);
          ctx.lineTo((x + width * third) * scale, (y + height) * scale);
          ctx.moveTo(x * scale, (y + height * third) * scale);
          ctx.lineTo((x + width) * scale, (y + height * third) * scale);
        }
        ctx.stroke();
      }
    }

    function setZoom(value: number) {
      zoom = Math.max(1, Math.min(maxZoom, value));
      render();
    }

    slider.addEventListener("input", () => setZoom(Number(slider.value)));
    canvas.addEventListener(
      "wheel",
      (event) => {
        if (editor.inert) return;
        event.preventDefault();
        setZoom(zoom * Math.exp(-event.deltaY * 0.002));
      },
      { passive: false },
    );
    canvas.addEventListener("pointerdown", (event) => {
      if (editor.inert || event.button !== 0 || pointers.size >= 2) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", (event) => {
      const previous = pointers.get(event.pointerId);
      if (!previous) return;
      const next = { x: event.clientX, y: event.clientY };
      const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
      pointers.set(event.pointerId, next);
      const pixelsPerUnit = canvas.clientWidth / size.width;
      if (other) {
        const before = Math.hypot(previous.x - other.x, previous.y - other.y);
        const after = Math.hypot(next.x - other.x, next.y - other.y);
        if (before > 0) setZoom((zoom * after) / before);
      } else {
        center = {
          x: center.x + (next.x - previous.x) / pixelsPerUnit,
          y: center.y + (next.y - previous.y) / pixelsPerUnit,
        };
        render();
      }
    });
    canvas.addEventListener("lostpointercapture", (event) =>
      pointers.delete(event.pointerId),
    );

    body.querySelectorAll<HTMLButtonElement>("[data-pan]").forEach((button) =>
      button.addEventListener("click", () => {
        const [x, y] = button.dataset.pan!.split(",").map(Number);
        center = {
          x: center.x + (x * frame.width) / 12,
          y: center.y + (y * frame.height) / 12,
        };
        render();
      }),
    );
    body.querySelector(".photo-turn")!.addEventListener("click", () => {
      center = { x: size.height - center.y, y: center.x };
      turns = (turns + 1) % 4;
      render();
    });
    body.querySelector(".photo-reset")!.addEventListener("click", () => {
      turns = 0;
      zoom = 1;
      center = suggestion;
      render();
    });
    thirdsButton.addEventListener("click", () => {
      thirds = !thirds;
      thirdsButton.setAttribute("aria-pressed", String(thirds));
      render();
    });
    body
      .querySelector(".photo-replace")!
      .addEventListener("click", () => choose("", true));
    const select = result.querySelector("select")!;
    const sharpness = result.querySelector(".photo-sharpness")!;
    const space = result.querySelector(".photo-space")!;
    const make = result.querySelector<HTMLButtonElement>(".photo-make")!;
    const smaller = result.querySelector<HTMLButtonElement>(".photo-smaller")!;
    const generating = body.querySelector<HTMLElement>(".photo-generating")!;
    const progress = generating.querySelector("progress")!;
    const cancel = generating.querySelector("button")!;
    const cancelNote = generating.querySelector(".photo-cancel-note")!;
    const ready = body.querySelector<HTMLElement>(".photo-ready")!;
    const quick = result.querySelector(".photo-quick-sizes")!;
    let master: Blob;
    let uncropped: Blob | undefined;
    const retain = body.querySelector<HTMLInputElement>(
      ".photo-original input",
    )!;
    const canKeepOriginal = () => {
      const player = owner();
      return (
        player.kind === "guest" ||
        player.permissions?.keepPhotoOriginals !== false
      );
    };
    retain.parentElement!.hidden = !canKeepOriginal();
    let chosen = quickPlayGrid(owner());
    let free: number | undefined;
    let retry = false;
    let suggestSmaller = false;

    function phaseStatus(section: HTMLElement) {
      const controls = section.querySelector(".photo-controls")!;
      controls.insertBefore(status, controls.lastElementChild);
    }
    const megabytes = (bytes: number) => `${(bytes / 1_000_000).toFixed(1)} MB`;
    const estimate = () =>
      master.size +
      (uncropped?.size ?? 0) +
      480 * 360 * 4 +
      160 * 120 * 4 +
      4096;

    function showSizes() {
      const allowed = permittedGrids(owner());
      if (!chosen || !allowed.includes(chosen)) chosen = quickPlayGrid(owner());
      select.replaceChildren(
        ...allowed.map(
          (grid) =>
            new Option(
              `${countLabel(grid.count)} pieces · ${gridLabel(grid)}${sharpAt(frame, grid) ? "" : " · Soft"}`,
              grid.id,
            ),
        ),
      );
      if (chosen) select.value = chosen.id;
      select.disabled = !chosen;
      make.disabled = !chosen;
      const sharp = allowed.filter((size) => sharpAt(frame, size)).at(-1);
      sharpness.textContent = chosen
        ? `${sharpAt(frame, chosen) ? "Sharp" : "Soft"} at ${countLabel(chosen.count)} pieces. ${Math.floor(frame.width / chosen.columns)} × ${Math.floor(frame.height / chosen.rows)} source pixels per piece. ${sharp ? `Sharp up to ${countLabel(sharp.count)} pieces.` : "Even the smallest size will look soft."} Sharp needs 48 pixels on each side.`
        : "The current piece limit leaves no available sizes.";
      make.textContent = chosen
        ? `${retry ? "Retry" : "Make"} ${countLabel(chosen.count)}-piece puzzle`
        : "Make puzzle";
      const suggested = allowed
        .filter((grid) => grid.mode === chosen?.mode)
        .slice(0, 3);
      if (chosen && !suggested.includes(chosen)) suggested.splice(2, 1, chosen);
      if (sharp && !suggested.includes(sharp)) suggested.push(sharp);
      suggested.sort((a, b) => a.count - b.count);
      const fallback =
        suggestSmaller && chosen
          ? allowed.filter((grid) => grid.count < chosen!.count).at(-1)
          : undefined;
      smaller.hidden = !fallback;
      if (fallback) {
        smaller.textContent = `Try ${countLabel(fallback.count)} pieces`;
        smaller.onclick = () => {
          chosen = fallback;
          retry = suggestSmaller = false;
          showSizes();
          make.click();
        };
      }
      quick.replaceChildren(
        ...suggested.map((grid) => {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "secondary";
          const dimensions = document.createElement("small");
          dimensions.textContent = gridLabel(grid);
          button.append(countLabel(grid.count), dimensions);
          button.setAttribute("aria-label", `${countLabel(grid.count)} pieces`);
          button.setAttribute("aria-pressed", String(grid === chosen));
          button.addEventListener("click", () => {
            chosen = grid;
            retry = suggestSmaller = false;
            showSizes();
            quick
              .querySelector<HTMLButtonElement>('[aria-pressed="true"]')
              ?.focus();
          });
          return button;
        }),
      );
    }

    async function checkSpace() {
      const report = await navigator.storage
        ?.estimate?.()
        .catch(() => undefined);
      free =
        report?.quota !== undefined && report.usage !== undefined
          ? Math.max(0, report.quota - report.usage)
          : undefined;
      space.textContent = `Estimated storage up to ${megabytes(estimate())}. ${free === undefined ? "Free space could not be estimated." : `${megabytes(free)} available.`}`;
    }

    select.addEventListener("change", () => {
      chosen = findGrid(select.value);
      retry = suggestSmaller = false;
      showSizes();
    });

    function endGeneration(text: string) {
      generating.hidden = true;
      result.hidden = false;
      phaseStatus(result);
      showSizes();
      message(text);
      make.focus();
    }

    cancel.addEventListener("click", () => generation?.abort());
    make.addEventListener("click", async () => {
      const grid = chosen;
      if (generation || !grid) return;
      if (!permittedGrids(owner()).includes(grid)) {
        showSizes();
        message("The piece limit changed. Choose an available size.");
        return;
      }
      const run = new AbortController();
      generation = run;
      result.hidden = true;
      generating.hidden = false;
      phaseStatus(generating);
      progress.value = 0;
      cancel.disabled = false;
      cancelNote.textContent = "Cancel keeps your crop and size.";
      generating.querySelector("img")!.src = url!;
      generating.querySelector("h2")!.textContent =
        `Making your ${countLabel(grid.count)}-piece puzzle`;
      generating.querySelector("h2")!.focus();
      message("Checking storage.");
      try {
        await checkSpace();
        run.signal.throwIfAborted();
        if (free !== undefined && free < estimate())
          throw new DOMException("Insufficient space", "QuotaExceededError");
        const output = await renderPhoto(master, grid, {
          thumbnails: true,
          signal: run.signal,
          progress(value, stage) {
            progress.value = value;
            message(stage);
          },
        });
        run.signal.throwIfAborted();
        const thumbnails = output.thumbnails!;
        if (
          free !== undefined &&
          free <
            master.size +
              (uncropped?.size ?? 0) +
              thumbnails[0].size +
              thumbnails[1].size
        )
          throw new DOMException("Insufficient space", "QuotaExceededError");
        progress.value = 90;
        message("Saving your puzzle.");
        cancel.disabled = true;
        cancelNote.textContent = "Your puzzle is being saved.";
        const photo: PhotoPuzzle = {
          id: `photo-${newId()}`,
          crop: frame,
          source: original,
          turns,
          master,
          original: uncropped,
          thumbnails,
          grid: grid.id,
        };
        const records = await savePhotoPuzzle(player, version, photo);
        if (!current()) return;
        setPhotoPuzzles(records);
        worker?.terminate();
        worker = undefined;
        preview?.close();
        preview = undefined;
        generating.hidden = true;
        ready.hidden = false;
        phaseStatus(ready);
        ready.querySelector("img")!.src = url!;
        ready.querySelector(".photo-ready-size")!.textContent =
          `${photoPuzzle(photo.id)!.artwork.title} · ${countLabel(grid.count)} pieces`;
        const playNow = ready.querySelector<HTMLButtonElement>(".photo-play")!;
        playNow.onclick = (event) => {
          playNow.focus({ preventScroll: true });
          play(photo.id, event.detail === 0, grid, output);
        };
        message("Photo puzzle saved.");
        ready.querySelector("h2")!.focus();
      } catch (error) {
        if (!current()) return;
        if (error instanceof PhotoPermissionChanged) {
          choose(error.message, true);
          return;
        }
        const quota =
          error instanceof DOMException && error.name === "QuotaExceededError";
        retry = !run.signal.aborted;
        suggestSmaller = retry && !quota && !cancel.disabled;
        endGeneration(
          run.signal.aborted
            ? "Generation cancelled. Your crop and size are still here."
            : quota
              ? "There is not enough storage. Free some space and try again. Your crop and size are still here."
              : error instanceof Error
                ? error.message
                : "Could not save the puzzle. Try again.",
        );
      } finally {
        if (generation === run) generation = undefined;
      }
    });
    ready
      .querySelector(".photo-later")!
      .addEventListener("click", () =>
        choose("Photo puzzle saved. Find it under Your photo puzzles.", true),
      );
    session.onerror = () => {
      if (!current() || worker !== session) return;
      editor.inert = false;
      editor.removeAttribute("aria-busy");
      exportButton.disabled = true;
      message(
        "The photo worker stopped. Choose the photo again or try a smaller copy.",
      );
    };
    exportButton.addEventListener("click", () => {
      pointers.clear();
      editor.inert = true;
      editor.setAttribute("aria-busy", "true");
      body.querySelector("h2")!.focus();
      message("Preparing the crop.");
      if (!canKeepOriginal()) {
        retain.checked = false;
        retain.parentElement!.hidden = true;
      }
      session.postMessage({
        crop: frame,
        turns,
        keepOriginal: retain.checked,
      } satisfies PhotoRequest);
    });
    session.onmessage = ({ data }: MessageEvent<PhotoResponse>) => {
      if (!current() || worker !== session) return;
      editor.inert = false;
      editor.removeAttribute("aria-busy");
      if ("error" in data) {
        message(data.error);
        exportButton.focus();
      } else if ("jpeg" in data) {
        master = data.jpeg;
        uncropped = data.uncropped;
        url = URL.createObjectURL(master);
        result.querySelector("img")!.src = url;
        intro.hidden = true;
        editor.hidden = true;
        result.hidden = false;
        phaseStatus(result);
        showSizes();
        void checkSpace();
        message("");
        result.querySelector("h2")!.focus();
      }
    };
    body.querySelector(".photo-back")!.addEventListener("click", () => {
      if (url) URL.revokeObjectURL(url);
      url = undefined;
      result.querySelector("img")!.removeAttribute("src");
      result.hidden = true;
      panel.insertBefore(status, body);
      intro.hidden = false;
      editor.hidden = false;
      exportButton.focus();
    });
    render();
    message("");
    body.querySelector("h2")!.focus();
  }

  let updateList: (() => void) | undefined;
  const photosChanged = () => updateList?.();
  panel.addEventListener(photoChangeKey, photosChanged);
  const permissionsChanged = () => invalidatePicker?.();
  playSettings.addEventListener("message", permissionsChanged);
  choose();
  return () => {
    playSettings.removeEventListener("message", permissionsChanged);
    panel.removeEventListener(photoChangeKey, photosChanged);
    disposed = true;
    clear();
  };
}

export function renderPhotoLists(
  panel: HTMLElement,
  play: (id: string, fromKeyboard: boolean) => void,
  player?: string | null,
  owner?: () => PlayOwner,
  message?: (text: string) => void,
) {
  const active = document.activeElement as HTMLElement | null;
  const focused =
    active && panel.contains(active) ? active.dataset.photoControl : undefined;
  panel.replaceChildren();
  const records = photoPuzzles();
  panel.hidden = !records.length;
  for (const [visibility, title] of [
    ["personal", "Personal photos"],
    ["family", "Family photos"],
  ] as const) {
    const pictures = records.filter(
      ({ photo }) => photo.visibility === visibility,
    );
    if (!pictures.length) continue;
    const group = document.createElement("section");
    group.innerHTML = `<h2>${title}</h2><div class="photo-saved-list"></div>`;
    const list = group.querySelector(".photo-saved-list")!;
    for (const { photo, artwork } of pictures) {
      const item = document.createElement("div");
      const button = document.createElement("button");
      button.className = "secondary";
      button.type = "button";
      button.dataset.photoControl = photo.id;
      const thumb = new Image();
      thumb.src = artwork.thumb;
      thumb.alt = "";
      button.append(
        thumb,
        `${artwork.title} · ${countLabel(findGrid(photo.grid)!.count)} pieces`,
      );
      button.addEventListener("click", (event) =>
        play(photo.id, event.detail === 0),
      );
      item.append(button);
      if (owner && message && player !== undefined && photo.owner === player) {
        const manage = document.createElement("button");
        manage.className = "secondary manage-photo";
        manage.type = "button";
        manage.dataset.photoControl = `${photo.id}-manage`;
        manage.textContent = "Manage photo";
        manage.setAttribute("aria-label", `Manage photo: ${artwork.title}`);
        manage.addEventListener("click", () =>
          managePhoto(player, owner, photo, artwork.title, message),
        );
        item.append(manage);
      }
      list.append(item);
    }
    panel.append(group);
  }
  if (focused)
    (
      panel.querySelector<HTMLButtonElement>(
        `[data-photo-control="${CSS.escape(focused)}"]`,
      ) ??
      panel.querySelector("button") ??
      panel.parentElement?.querySelector<HTMLElement>("button, h1")
    )?.focus();
}

function managePhoto(
  player: string | null,
  owner: () => PlayOwner,
  photo: Pick<ListedPhoto, "id" | "visibility" | "hasOriginal">,
  title: string,
  message: (text: string) => void,
) {
  if (document.querySelector("dialog[open]")) return;
  const dialog = document.createElement("dialog");
  dialog.className = "player-dialog photo-manage-dialog";
  dialog.setAttribute("aria-labelledby", "manage-photo-title");
  const profile = owner();
  const share =
    profile.kind === "named" && profile.permissions?.photoSharing !== "off";
  let pending = false;
  const buttons = (content: string) => {
    dialog.innerHTML = `<h2 id="manage-photo-title"></h2>
      ${content}<p role="status"></p>
      <div class="player-actions"><button class="secondary photo-dialog-cancel" type="button">Cancel</button></div>`;
    dialog
      .querySelector(".photo-dialog-cancel")!
      .addEventListener("click", () => dialog.close());
  };
  buttons(`
    <p>${photo.visibility === "family" ? "Family photos appear for every player profile. Each player has their own attempts." : "Personal photos appear only in your profile. Photos on this device are stored without encryption."}</p>
    ${photo.visibility !== "family" && share ? '<button class="secondary share-photo" type="button">Share with the family</button>' : ""}
    ${photo.hasOriginal ? '<button class="secondary remove-original" type="button">Remove uncropped photo</button>' : ""}
    <button class="secondary delete-photo" type="button">Delete photo puzzle</button>`);
  dialog.querySelector("h2")!.textContent = title;

  function confirm(
    action: Parameters<typeof changePhotoPuzzle>[2],
    label: string,
    detail: string,
    success: string,
  ) {
    buttons(`<p>${detail}</p>`);
    dialog.querySelector("h2")!.textContent = `${label}?`;
    const commit = document.createElement("button");
    commit.className = "primary";
    commit.type = "button";
    commit.textContent = label;
    dialog.querySelector(".player-actions")!.append(commit);
    dialog.querySelector<HTMLButtonElement>(".photo-dialog-cancel")!.focus();
    commit.addEventListener("click", async () => {
      if (pending) return;
      pending = true;
      commit.disabled = true;
      const cancel = dialog.querySelector<HTMLButtonElement>(
        ".photo-dialog-cancel",
      )!;
      cancel.disabled = true;
      try {
        const latest = owner();
        let pin: number | undefined;
        if (
          action !== "share" ||
          (latest.kind === "named" &&
            latest.permissions?.photoSharing !== "anyone")
        ) {
          pin = await grownUpGate(
            action === "share" ? "share-photo" : "delete-photo",
          );
          if (pin === undefined) return;
        }
        await changePhotoPuzzle(player, photo.id, action, pin);
        dialog.close();
        message(success);
      } catch (error) {
        dialog.querySelector('[role="status"]')!.textContent =
          error instanceof Error
            ? error.message
            : "Could not save this change. Try again.";
      } finally {
        pending = false;
        cancel.disabled = commit.disabled = false;
        if (dialog.open) cancel.focus();
      }
    });
  }

  dialog
    .querySelector(".share-photo")
    ?.addEventListener("click", () =>
      confirm(
        "share",
        "Share with the family",
        "Every player profile will be able to see and play this photo. Each player keeps separate progress. Share only with permission from the people in the photo.",
        "Photo shared with the family.",
      ),
    );
  dialog
    .querySelector(".remove-original")
    ?.addEventListener("click", () =>
      confirm(
        "remove-original",
        "Remove uncropped photo",
        "This permanently removes the uncropped copy. The puzzle crop and saved progress stay.",
        "Uncropped photo removed.",
      ),
    );
  dialog
    .querySelector(".delete-photo")!
    .addEventListener("click", () =>
      confirm(
        "delete",
        "Delete photo puzzle",
        "This permanently removes this photo, its uncropped copy and its saved puzzles from every player profile. Finished puzzles keep a text-only entry.",
        "Photo puzzle deleted.",
      ),
    );
  dialog.addEventListener("cancel", (event) => {
    if (pending) event.preventDefault();
  });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  dialog.querySelector<HTMLButtonElement>(".photo-dialog-cancel")!.focus();
}
