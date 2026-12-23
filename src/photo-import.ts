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
import type { PhotoRequest, PhotoResponse } from "./photo-import-worker";
import type { PlayOwner } from "./play-rules";
import {
  photoPuzzle,
  photoPuzzles,
  setPhotoPuzzles,
  type ListedPhoto,
  type PhotoPuzzle,
} from "./photo-puzzles";
import PhotoWorker from "./photo-import-worker?worker";

import { makeChoices, sources } from "./make-view";

const cropIcon = (path: string) =>
  `<svg class="make-icon" aria-hidden="true" viewBox="0 0 24 24">${path}</svg>`;

export function mountPhotoImport(
  panel: HTMLElement,
  player: string | null,
  playerName: string,
  classic: boolean,
  playSettings: BroadcastChannel,
  owner: () => PlayOwner,
  play: (id: string, fromKeyboard: boolean) => void,
) {
  const status = panel.querySelector<HTMLElement>(".photo-status")!;
  const body = panel.querySelector<HTMLElement>(".photo-body")!;
  let worker: Worker | undefined;
  let preview: ImageBitmap | undefined;
  let url: string | undefined;
  let invalidatePicker: (() => void) | undefined;
  let disposed = false;

  function clear() {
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
      <div class="photo-editor">
        <figure class="photo-frame">
          <div class="photo-stage"><canvas class="photo-canvas" tabindex="0" role="application" aria-label="Crop area" aria-describedby="photo-crop-help photo-crop-keys"></canvas></div>
        </figure>
        <div class="photo-controls">
          <h2 tabindex="-1">Crop your photo</h2>
          <p id="photo-crop-help">Drag the picture to move the crop. Drag a corner or pinch to resize it.</p>
          <p class="visually-hidden" id="photo-crop-keys">Arrow keys move the crop. Plus and minus zoom.</p>
          <p class="visually-hidden photo-crop-moved" aria-live="polite"></p>
          <div class="photo-tools">
            <button class="secondary photo-turn" type="button" aria-label="Turn photo 90 degrees clockwise">${cropIcon('<path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 3.5V9h-5.5"/>')}Turn</button>
            <button class="secondary photo-reset" type="button" aria-label="Reset to suggested crop">${cropIcon('<path d="M4 12a8 8 0 1 0 2.6-5.9"/><path d="M4 3.5V9h5.5"/><path d="M12 8v4l3 2"/>')}Reset</button>
            <button class="secondary photo-thirds" type="button" aria-label="Thirds overlay" aria-pressed="false">${cropIcon('<path d="M3 4h18v16H3zM9 4v16M15 4v16M3 9.3h18M3 14.7h18"/>')}Thirds</button>
          </div>
          <p class="photo-privacy">Location and camera details are removed. Photos stay on this device.</p>
          <div class="photo-actions">
            <button class="primary photo-create" type="button">Create puzzle</button>
            <button class="secondary photo-replace" type="button">Choose another photo</button>
          </div>
        </div>
      </div>
      <section class="photo-ready photo-result-layout" aria-labelledby="photo-ready-title" hidden>
        <img class="photo-output-picture" alt="Your saved photo puzzle">
        <div class="photo-controls">
          <h2 id="photo-ready-title" tabindex="-1">Your puzzle is ready</h2>
          <p class="photo-ready-name"></p>
          <p>Saved on this device. Find it in Puzzles under Custom, and choose a piece count when you play.</p>
          <div class="photo-tools">
            <button class="primary photo-play" type="button">Play now</button>
            <button class="secondary photo-later" type="button">Later</button>
          </div>
        </div>
      </section>`;
    const editor = body.querySelector<HTMLElement>(".photo-editor")!;
    const canvas = body.querySelector("canvas")!;
    const moved = body.querySelector(".photo-crop-moved")!;
    const button = (name: string) =>
      body.querySelector<HTMLButtonElement>(`.photo-${name}`)!;
    const thirdsButton = button("thirds");
    const create = button("create");
    const replace = button("replace");
    const tools = [
      body.querySelector<HTMLElement>(".photo-frame")!,
      body.querySelector<HTMLElement>(".photo-controls .photo-tools")!,
    ];
    editor.querySelector(".photo-actions")!.before(status);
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

    function render() {
      size = turnedSize(original, turns);
      frame = cropFrame(size, center, zoom);
      center = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 };
      scale = Math.min(1200 / size.width, 900 / size.height);
      canvas.width = Math.max(1, Math.round(size.width * scale));
      canvas.height = Math.max(1, Math.round(size.height * scale));
      // The crop in source pixels, for tests; nothing shows it on screen.
      canvas.dataset.crop = [frame.x, frame.y, frame.width, frame.height]
        .map((value) => Math.round(value))
        .join(" ");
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
      // Corner handles, about 14 CSS pixels wide however the canvas is scaled.
      const handle = (14 * canvas.width) / (canvas.clientWidth || canvas.width);
      ctx.fillStyle = "white";
      for (const cornerX of [x * scale, (x + width) * scale - handle])
        for (const cornerY of [y * scale, (y + height) * scale - handle])
          ctx.fillRect(cornerX, cornerY, handle, handle);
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

    // The corner being dragged resizes about the opposite, fixed corner.
    let corner: { x: number; y: number; anchor: Point } | undefined;
    function sourcePoint(event: PointerEvent) {
      const box = canvas.getBoundingClientRect();
      const unit = box.width / size.width;
      return {
        x: (event.clientX - box.left) / unit,
        y: (event.clientY - box.top) / unit,
      };
    }
    function cornerAt(event: PointerEvent) {
      const point = sourcePoint(event);
      const unit = canvas.clientWidth / size.width;
      const reach = Math.min(44, (frame.width * unit) / 4) / unit;
      for (const x of [-1, 1])
        for (const y of [-1, 1])
          if (
            Math.hypot(
              point.x - (center.x + (x * frame.width) / 2),
              point.y - (center.y + (y * frame.height) / 2),
            ) <= reach
          )
            return {
              x,
              y,
              anchor: {
                x: center.x - (x * frame.width) / 2,
                y: center.y - (y * frame.height) / 2,
              },
            };
    }
    function resize(event: PointerEvent) {
      const { x, y, anchor } = corner!;
      const point = sourcePoint(event);
      const widest = cropFrame(size, center, 1).width;
      const wanted = Math.max(
        1,
        (point.x - anchor.x) * x,
        ((point.y - anchor.y) * y * 4) / 3,
      );
      zoom = Math.max(1, Math.min(maxZoom, widest / wanted));
      const width = widest / zoom;
      center = {
        x: anchor.x + (x * width) / 2,
        y: anchor.y + (y * width * 3) / 8,
      };
      render();
    }
    canvas.addEventListener(
      "wheel",
      (event) => {
        if (creating) return;
        event.preventDefault();
        setZoom(zoom * Math.exp(-event.deltaY * 0.002));
      },
      { passive: false },
    );
    canvas.addEventListener("keydown", (event) => {
      if (creating || event.altKey || event.ctrlKey || event.metaKey) return;
      const step = {
        ArrowLeft: [-1, 0, "left"],
        ArrowRight: [1, 0, "right"],
        ArrowUp: [0, -1, "up"],
        ArrowDown: [0, 1, "down"],
      }[event.key] as [number, number, string] | undefined;
      const zoomStep = { "+": 1.1, "=": 1.1, "-": 1 / 1.1 }[event.key];
      if (!step && !zoomStep) return;
      event.preventDefault();
      const before = frame;
      if (step) {
        center = {
          x: center.x + (step[0] * frame.width) / 12,
          y: center.y + (step[1] * frame.height) / 12,
        };
        render();
      } else setZoom(zoom * zoomStep!);
      const still =
        before.x === frame.x &&
        before.y === frame.y &&
        before.width === frame.width;
      const text = step
        ? still
          ? `Crop is at the ${{ left: "left", right: "right", up: "top", down: "bottom" }[step[2]]} edge.`
          : `Crop moved ${step[2]}.`
        : still
          ? "Zoom is at its limit."
          : `Zoomed ${zoomStep! > 1 ? "in" : "out"}.`;
      // A repeated message is only announced again if the text changes.
      moved.textContent = moved.textContent === text ? `${text}\u00a0` : text;
    });
    canvas.addEventListener("pointerdown", (event) => {
      if (creating || event.button !== 0 || pointers.size >= 2) return;
      corner = pointers.size ? undefined : cornerAt(event);
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener("pointermove", (event) => {
      const previous = pointers.get(event.pointerId);
      if (!previous) {
        const over = !creating && cornerAt(event);
        canvas.style.cursor = over
          ? over.x === over.y
            ? "nwse-resize"
            : "nesw-resize"
          : "";
        return;
      }
      const next = { x: event.clientX, y: event.clientY };
      const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
      pointers.set(event.pointerId, next);
      const pixelsPerUnit = canvas.clientWidth / size.width;
      if (other) {
        const before = Math.hypot(previous.x - other.x, previous.y - other.y);
        const after = Math.hypot(next.x - other.x, next.y - other.y);
        if (before > 0) setZoom((zoom * after) / before);
      } else if (corner) resize(event);
      else {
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

    button("turn").addEventListener("click", () => {
      center = { x: size.height - center.y, y: center.x };
      turns = (turns + 1) % 4;
      render();
    });
    button("reset").addEventListener("click", () => {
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

    // The crop being created; a late worker reply for a cancelled one is ignored.
    let creating = 0;
    let request = 0;
    function setCreating(id: number) {
      creating = id;
      pointers.clear();
      for (const part of tools) part.inert = Boolean(id);
      create.disabled = Boolean(id);
      replace.disabled = false;
      replace.textContent = id ? "Cancel" : "Choose another photo";
      editor.toggleAttribute("aria-busy", Boolean(id));
    }
    function failed(text: string) {
      setCreating(0);
      message(text);
      create.focus();
    }
    replace.addEventListener("click", () => {
      if (!creating) return choose("", true);
      failed("Cancelled. Your crop is still here.");
    });
    create.addEventListener("click", () => {
      if (creating) return;
      setCreating(++request);
      replace.focus();
      message("Creating your puzzle.");
      session.postMessage({
        crop: frame,
        turns,
        id: creating,
      } satisfies PhotoRequest);
    });

    async function save(master: Blob, thumbnails: [Blob, Blob]) {
      const id = creating;
      try {
        const report = await navigator.storage
          ?.estimate?.()
          .catch(() => undefined);
        if (!current() || creating !== id) return;
        if (
          report?.quota !== undefined &&
          report.usage !== undefined &&
          report.quota - report.usage <
            master.size + thumbnails[0].size + thumbnails[1].size
        )
          throw new DOMException("Insufficient space", "QuotaExceededError");
        replace.disabled = true;
        message("Saving your puzzle.");
        const saved: PhotoPuzzle = {
          id: `photo-${newId()}`,
          crop: frame,
          source: original,
          turns,
          master,
          thumbnails,
        };
        const records = await savePhotoPuzzle(player, version, saved);
        if (!current()) return;
        setPhotoPuzzles(records);
        setCreating(0);
        worker?.terminate();
        worker = undefined;
        preview?.close();
        preview = undefined;
        url = URL.createObjectURL(master);
        panel.dataset.makePhase = "saved";
        const ready = body.querySelector<HTMLElement>(".photo-ready")!;
        editor.hidden = true;
        ready.hidden = false;
        ready
          .querySelector(".photo-controls")!
          .lastElementChild!.before(status);
        ready.querySelector("img")!.src = url;
        ready.querySelector(".photo-ready-name")!.textContent = photoPuzzle(
          saved.id,
        )!.artwork.title;
        button("play").onclick = (event) => play(saved.id, event.detail === 0);
        message("Photo puzzle saved.");
        ready.querySelector("h2")!.focus();
      } catch (error) {
        if (!current()) return;
        if (error instanceof PhotoPermissionChanged) {
          choose(error.message, true);
          return;
        }
        failed(
          error instanceof DOMException && error.name === "QuotaExceededError"
            ? "There is not enough storage. Free some space and try again. Your crop is still here."
            : error instanceof Error
              ? error.message
              : "Could not save the puzzle. Try again.",
        );
      }
    }
    button("later").addEventListener("click", () =>
      choose("Photo puzzle saved. Find it in Puzzles under Custom.", true),
    );
    session.onerror = () => {
      if (!current() || worker !== session) return;
      setCreating(0);
      create.disabled = true;
      message(
        "The photo worker stopped. Choose the photo again or try a smaller copy.",
      );
    };
    session.onmessage = ({ data }: MessageEvent<PhotoResponse>) => {
      if (!current() || worker !== session || !creating) return;
      if ("error" in data) failed(data.error);
      else if ("jpeg" in data && data.id === creating)
        void save(data.jpeg, data.thumbnails);
    };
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
      button.append(thumb, artwork.title);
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

/** The delete step of Manage photo, for use over an open puzzle dialog. */
export function deletePhotoPuzzle(
  ...args: Parameters<typeof managePhoto> extends [...infer Rest, unknown?]
    ? Rest
    : never
) {
  managePhoto(...args, true);
}

function managePhoto(
  player: string | null,
  owner: () => PlayOwner,
  photo: Pick<ListedPhoto, "id" | "visibility" | "hasOriginal">,
  title: string,
  message: (text: string) => void,
  deleteOnly = false,
) {
  if (
    document.querySelector(deleteOnly ? ".photo-manage-dialog" : "dialog[open]")
  )
    return;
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
  const confirmDelete = () =>
    confirm(
      "delete",
      "Delete photo puzzle",
      `This permanently removes this photo${photo.hasOriginal ? ", its uncropped copy" : ""} and its saved puzzles from every player profile. Finished puzzles keep a text-only entry.`,
      "Photo puzzle deleted.",
    );
  dialog
    .querySelector(".delete-photo")!
    .addEventListener("click", confirmDelete);
  dialog.addEventListener("cancel", (event) => {
    if (pending) event.preventDefault();
  });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  if (deleteOnly) confirmDelete();
  dialog.querySelector<HTMLButtonElement>(".photo-dialog-cancel")!.focus();
}
