import { findArtwork, pictureCredit, pictureImage } from "./catalogue";
import { paintBoard } from "./cut-canvas";
import { pieceCount, type SavedAttempt, type TableAttempt } from "./guest-save";
import { progressText } from "./library";
import { isDownloaded } from "./offline-collections";
import { boardHeight, boardWidth, piecePath, pieces } from "./puzzle";
import { findGrid } from "./puzzle-grids";
import { createCut, seededEngineVersion } from "./seeded-cut";

const pauseAge = 90 * 24 * 60 * 60 * 1000;

export function isPaused({ touched }: SavedAttempt, now = Date.now()) {
  return (
    touched !== undefined &&
    Number.isSafeInteger(touched) &&
    touched >= 0 &&
    now - touched >= pauseAge
  );
}

export function isFinished(attempt: TableAttempt) {
  return attempt.placed.length === pieceCount(attempt);
}

export function boardPreview(
  attempt: TableAttempt,
  index: number,
  thumbnail = false,
) {
  const art = findArtwork(attempt.artwork)!;
  if (!navigator.onLine && !isDownloaded(art)) {
    return '<div class="attempt-preview offline-art">Picture unavailable offline</div>';
  }
  const image = pictureImage(art, "picture", thumbnail);
  if (isFinished(attempt)) return `<div class="attempt-preview">${image}</div>`;
  if (attempt.engineVersion === seededEngineVersion) {
    return `<div class="attempt-preview">${image}<canvas data-board-preview="${index}" width="${thumbnail ? 400 : 800}" height="${thumbnail ? 300 : 600}" aria-hidden="true"></canvas></div>`;
  }

  const layer = `<image href="${thumbnail ? art.thumb : art.src}" width="${boardWidth}" height="${boardHeight}" />`;
  return `<div class="attempt-preview"><svg viewBox="0 0 ${boardWidth} ${boardHeight}" role="img" aria-label="${art.title}">
    <g opacity=".32">${layer}</g>
    ${pieces
      .map((_, piece) => {
        const path = piecePath(piece);
        const clip = `preview-${index}-${piece}`;
        return `${attempt.placed.includes(piece) ? `<clipPath id="${clip}"><path d="${path}"/></clipPath><g clip-path="url(#${clip})">${layer}</g>` : ""}
        <path d="${path}" fill="none" stroke="#405460" stroke-width="3"/>`;
      })
      .join("")}
  </svg></div>`;
}

export function paintPreviews(root: HTMLElement, attempts: SavedAttempt[]) {
  for (const canvas of root.querySelectorAll<HTMLCanvasElement>(
    "[data-board-preview]",
  )) {
    const { attempt } = attempts[Number(canvas.dataset.boardPreview)];
    const image = canvas.previousElementSibling as HTMLImageElement;
    if (attempt.engineVersion !== seededEngineVersion) continue;
    void image
      .decode()
      .then(() => {
        if (!canvas.isConnected) return;
        canvas
          .getContext("2d")
          ?.scale(canvas.width / boardWidth, canvas.height / boardHeight);
        paintBoard(
          canvas,
          createCut(findGrid(attempt.grid)!, attempt),
          image,
          new Set(attempt.placed),
          3,
        );
        canvas.classList.add("painted");
      })
      .catch(() => {});
  }
}

export function attemptCards(
  rows: SavedAttempt[],
  all: SavedAttempt[],
  exception: (attempt: TableAttempt) => string = () => "",
) {
  return `<ul class="attempt-cards">${rows
    .map(({ attempt }) => {
      const art = findArtwork(attempt.artwork)!;
      const index = all.findIndex((entry) => entry.attempt.id === attempt.id);
      return `<li><button type="button" data-resume-index="${index}">
      ${boardPreview(attempt, index, true)}
      <span><strong>${art.title}</strong><small>${progressText(attempt)} ${exception(attempt)}</small>
      <progress aria-hidden="true" value="${attempt.placed.length}" max="${pieceCount(attempt)}"></progress>
      <span class="attempt-action">${isFinished(attempt) ? "View" : "Resume"}</span></span>
    </button>${pictureCredit(art)}</li>`;
    })
    .join("")}</ul>`;
}

export function attemptHistory(
  art: NonNullable<ReturnType<typeof findArtwork>>,
  rows: SavedAttempt[],
  exception: (attempt: TableAttempt) => string = () => "",
) {
  return `<dialog class="attempt-history" aria-labelledby="attempt-history-title">
    <div class="attempt-history-layout">
      <div class="attempt-history-art">
        <form method="dialog"><button type="submit" class="secondary">Back</button></form>
        <div class="attempt-history-picture">${pictureImage(art, "picture", true, "")}${pictureCredit(art)}</div>
        <h2 id="attempt-history-title" tabindex="-1">${art.title}</h2>
      </div>
      <section aria-label="Attempts">
        <h3>Attempts</h3>
        <ul class="attempt-history-list">${rows
          .map((row, index) => {
            const { attempt } = row;
            const grid = findGrid(attempt.grid)!;
            return `<li>
            <div><strong>Attempt ${index + 1}</strong>
              <small>${progressText(attempt)} · ${grid.columns} × ${grid.rows} · ${attempt.boardHelp?.mode ?? grid.mode}${!isFinished(attempt) && isPaused(row) ? " · Paused" : ""} ${exception(attempt)}</small>
            </div>
            <button class="${isFinished(attempt) ? "secondary" : "primary"}" type="button" data-attempt-choice="${index}" aria-label="${isFinished(attempt) ? "View" : "Resume"} attempt ${index + 1}">${isFinished(attempt) ? "View" : "Resume"}</button>
          </li>`;
          })
          .join("")}</ul>
        <div class="attempt-history-actions">
          <button class="secondary" type="button" data-attempt-choice="shuffle">New shuffle</button>
          <button class="secondary" type="button" data-attempt-choice="size">Change size</button>
        </div>
      </section>
    </div>
  </dialog>`;
}
