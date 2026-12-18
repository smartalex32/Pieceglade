import { stride } from "./cut.js";

const photo = document.querySelector("#photo");
const limited = document.querySelector("#limited");
const pause = document.querySelector("#pause");
const start = document.querySelector("#start");
const cancel = document.querySelector("#cancel");
const resume = document.querySelector("#resume");
const fallback = document.querySelector("#fallback");
const status = document.querySelector("#status");
const progress = document.querySelector("#progress");
const elapsed = document.querySelector("#elapsed");
const result = document.querySelector("#result");
const stats = document.querySelector("#stats");
const preview = document.querySelector("#preview");
const measurements = document.querySelector("#measurements");
const mib = 1024 * 1024;

let active;
let generated;

function showElapsed(ms) {
  elapsed.value = `${Math.round(ms)} ms`;
}

function resetResult() {
  generated = undefined;
  result.hidden = true;
  preview.getContext("2d").clearRect(0, 0, preview.width, preview.height);
}

photo.onchange = () => {
  resetResult();
  start.disabled = !photo.files.length;
  start.textContent = "Generate";
  fallback.hidden = true;
  progress.value = 0;
  showElapsed(0);
  measurements.textContent = "";
  status.textContent = photo.files.length
    ? "Ready to generate."
    : "Choose a photo to begin.";
};

function finish(run, message, details = {}) {
  const wallMs = Math.round(performance.now() - run.started);
  run.worker?.terminate();
  clearInterval(run.timer);
  cancelAnimationFrame(run.frame);
  active = undefined;
  cancel.hidden = true;
  resume.hidden = true;
  photo.disabled = limited.disabled = pause.disabled = start.disabled = false;
  start.textContent = "Retry";
  showElapsed(wallMs);
  status.textContent = message;
  measurements.textContent = JSON.stringify(
    {
      outcome: message,
      wallMs,
      frameSamples: run.frameSamples,
      maxFrameGapMs: run.frameSamples ? Math.round(run.maxFrameGap) : null,
      lowerResolution: run.lowerResolution,
      crop:
        details.width && details.height
          ? { width: details.width, height: details.height }
          : undefined,
      lastProgress: progress.value,
      sourceBytes: photo.files[0].size,
      estimatedBytes: details.estimatedBytes,
      budget: details.budget,
      source: details.source,
      timings: details.timings ?? run.timings,
    },
    null,
    2,
  );
}

function generate(lowerResolution) {
  const file = photo.files[0];
  if (!file || active) return;

  resetResult();
  progress.value = 0;
  showElapsed(0);
  measurements.textContent = "";
  status.textContent = "Starting worker…";
  photo.disabled = limited.disabled = pause.disabled = start.disabled = true;
  fallback.hidden = true;
  cancel.hidden = false;

  const run = {
    started: performance.now(),
    frameSamples: 0,
    maxFrameGap: 0,
    lowerResolution,
  };
  active = run;
  try {
    run.worker = new Worker("./photo-worker.js", { type: "module" });
  } catch {
    finish(run, "The worker could not start. Retry in a current browser.");
    return;
  }
  run.timer = setInterval(
    () => showElapsed(performance.now() - run.started),
    50,
  );
  let lastFrame;
  function sampleFrame(timestamp) {
    if (lastFrame !== undefined) {
      run.frameSamples++;
      run.maxFrameGap = Math.max(run.maxFrameGap, timestamp - lastFrame);
    }
    lastFrame = timestamp;
    run.frame = requestAnimationFrame(sampleFrame);
  }
  run.frame = requestAnimationFrame(sampleFrame);
  function stoppedUnexpectedly() {
    if (active !== run) return;
    finish(
      run,
      "The worker stopped. Retry at lower resolution or choose a smaller photo.",
    );
    fallback.hidden = lowerResolution;
  }
  run.worker.onerror = stoppedUnexpectedly;
  run.worker.onmessageerror = stoppedUnexpectedly;
  run.worker.onmessage = ({ data }) => {
    if (active !== run) {
      data.preview?.close();
      return;
    }
    switch (data.type) {
      case "progress":
        run.timings = data.timings;
        progress.value = data.percent;
        status.textContent = data.stage;
        resume.hidden = !(pause.checked && data.percent === 25);
        break;
      case "budget":
        finish(
          run,
          `The estimated buffers need ${(data.estimatedBytes / mib).toFixed(1)} MiB. The selected budget is ${data.budget / mib} MiB. Retry at lower resolution or turn off the simulated budget.`,
          data,
        );
        fallback.hidden = lowerResolution;
        break;
      case "error":
        finish(run, data.message, data);
        fallback.hidden = lowerResolution;
        break;
      case "complete":
        generated = { pieces: data.pieces, crop: data.jpeg };
        preview.getContext("2d").drawImage(data.preview, 0, 0);
        data.preview.close();
        progress.value = 100;
        stats.textContent = `${data.source.width} × ${data.source.height} source · ${data.width} × ${data.height} crop · ${generated.pieces.length / stride} pieces · ${generated.crop.size.toLocaleString()} JPEG bytes`;
        result.hidden = false;
        finish(run, "Generation complete.", data);
        break;
    }
  };
  run.worker.postMessage({
    file,
    budget: limited.checked ? 72 * mib : null,
    lowerResolution,
    pause: pause.checked,
  });
}

start.onclick = () => generate(false);
cancel.onclick = () => {
  const { lowerResolution } = active;
  finish(active, "Cancelled. The photo and settings are ready to retry.");
  fallback.hidden = lowerResolution;
  start.focus();
};
resume.onclick = () => {
  resume.hidden = true;
  active.worker.postMessage("continue");
  cancel.focus();
};
fallback.onclick = () => generate(true);
