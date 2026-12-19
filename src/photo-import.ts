import "./photo-import.css";
import { readPhotoPermission } from "./guest-save";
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
import PhotoWorker from "./photo-import-worker?worker";

const sources = [
  { label: "Choose a photo", accept: "image/*" },
  { label: "Take a photo", accept: "image/*", capture: "environment" },
  { label: "From files", accept: "" },
];

export function mountPhotoImport(
  panel: HTMLElement,
  player: string | null,
  playSettings: BroadcastChannel,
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

  function denied() {
    choose(
      "Photo puzzles are off for this player. A grown-up can change this in Play permissions.",
    );
  }

  function choose(text = "", focus = false) {
    clear();
    body.innerHTML = `
      <h2>Choose a source</h2>
      <p>Choose a still JPEG, PNG or WebP. Photos stay on this device.</p>
      <div class="photo-sources">${sources
        .map(
          ({ label }, index) =>
            `<button class="secondary" type="button" data-photo-source="${index}">${label}</button>`,
        )
        .join("")}</div>
      <input type="file" hidden>
      <div class="photo-permission-actions" hidden>
        <button class="primary photo-open" type="button">Open picker</button>
        <button class="secondary photo-cancel" type="button">Cancel</button>
      </div>`;
    message(text);
    const input = body.querySelector("input")!;
    const buttons = [
      ...body.querySelectorAll<HTMLButtonElement>("[data-photo-source]"),
    ];
    const actions = body.querySelector<HTMLElement>(
      ".photo-permission-actions",
    )!;
    const open = actions.querySelector<HTMLButtonElement>(".photo-open")!;
    let pending = false;
    let revision: number | undefined;
    let awaitingFile = false;
    let version: string | undefined;
    let source = 0;
    const changed = "Photo permission changed. Choose a source again.";
    const playerChanged =
      "The active player changed. Use the player menu to choose who is making the puzzle.";

    invalidatePicker = () => {
      if (!actions.hidden) choose(changed, true);
    };

    async function request(index: number) {
      if (pending || !current()) return;
      source = index;
      awaitingFile = false;
      revision = undefined;
      version = undefined;
      actions.hidden = true;
      pending = true;
      message("Checking photo permission.");
      try {
        let permission = await readPhotoPermission(player);
        if (!current() || !input.isConnected) return;
        if (permission.decision === "ask") {
          revision = await grownUpGate("photo");
          if (!current() || !input.isConnected) return;
          if (revision === undefined) {
            message("Photo access was cancelled.");
            buttons[source].focus();
            return;
          }
          permission = await readPhotoPermission(player, revision);
        }
        if (!current() || !input.isConnected) return;
        if (permission.decision === "off") {
          denied();
          return;
        }
        if (permission.decision !== "open") {
          choose(
            permission.decision === "player-changed" ? playerChanged : changed,
            true,
          );
          return;
        }
        version = permission.version;
        const { accept, capture } = sources[source];
        input.accept = accept;
        if (capture) input.setAttribute("capture", capture);
        else input.removeAttribute("capture");
        actions.hidden = false;
        message("Ready to open the picker.");
        open.focus();
      } catch {
        if (current() && input.isConnected)
          choose("Photo permission could not be checked. Try again.", true);
      } finally {
        pending = false;
      }
    }

    buttons.forEach((button, index) =>
      button.addEventListener("click", () => void request(index)),
    );
    open.addEventListener("click", () => {
      if (!current() || actions.hidden) return;
      try {
        if (!version || photoPermissionVersion() !== version) {
          choose(changed, true);
          return;
        }
      } catch {
        choose("Photo permission could not be checked. Try again.", true);
        return;
      }
      actions.hidden = true;
      awaitingFile = true;
      message("");
      buttons[source].focus();
      // WebKit needs the native file input activated during this tap.
      input.click();
    });
    actions
      .querySelector(".photo-cancel")!
      .addEventListener("click", () => choose("", true));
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
      revision = undefined;
      let permission;
      try {
        permission = await readPhotoPermission(player, approval);
      } catch {
        if (current())
          choose("Photo permission could not be checked. Try again.", true);
        return;
      }
      if (!current() || !input.isConnected) return;
      if (permission.decision === "open" && permission.version === version)
        decode(file);
      else if (permission.decision === "off") denied();
      else
        choose(
          permission.decision === "player-changed" ? playerChanged : changed,
          true,
        );
    });
    if (focus) buttons[0].focus();
  }

  function decode(file: File) {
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
          edit(data, data.suggestion, data.preview, session);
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
  ) {
    body.innerHTML = `
      <h2 tabindex="-1">Crop your photo</h2>
      <p>Location and camera details are removed from the crop. It stays on this device.</p>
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
          <button class="primary photo-export" type="button">Preview crop</button>
          <button class="secondary photo-replace" type="button">Choose another photo</button>
        </div>
      </div>
      <section class="photo-result" aria-labelledby="photo-result-title" hidden>
        <h3 id="photo-result-title" tabindex="-1">Cropped photo</h3>
        <img alt="Your cropped photo">
        <button class="secondary photo-back" type="button">Back to crop</button>
      </section>`;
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
    exportButton.addEventListener("click", () => {
      pointers.clear();
      editor.inert = true;
      editor.setAttribute("aria-busy", "true");
      body.querySelector("h2")!.focus();
      message("Preparing the crop.");
      session.postMessage({ crop: frame, turns } satisfies PhotoRequest);
    });
    session.onmessage = ({ data }: MessageEvent<PhotoResponse>) => {
      if (!current() || worker !== session) return;
      editor.inert = false;
      editor.removeAttribute("aria-busy");
      if ("error" in data) {
        message(data.error);
        exportButton.focus();
      } else if ("jpeg" in data) {
        url = URL.createObjectURL(data.jpeg);
        result.querySelector("img")!.src = url;
        editor.hidden = true;
        result.hidden = false;
        message("");
        result.querySelector("h3")!.focus();
      }
    };
    body.querySelector(".photo-back")!.addEventListener("click", () => {
      if (url) URL.revokeObjectURL(url);
      url = undefined;
      result.querySelector("img")!.removeAttribute("src");
      result.hidden = true;
      editor.hidden = false;
      exportButton.focus();
    });
    render();
    message("");
    body.querySelector("h2")!.focus();
  }

  const permissionsChanged = () => invalidatePicker?.();
  playSettings.addEventListener("message", permissionsChanged);
  choose();
  return () => {
    playSettings.removeEventListener("message", permissionsChanged);
    disposed = true;
    clear();
  };
}
