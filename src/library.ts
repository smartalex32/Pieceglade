import {
  collections,
  pictureImage,
  pictureCredit,
  starter,
  type Artwork,
  type Collection,
} from "./catalogue";
import type { TableAttempt } from "./guest-save";
import { pieces } from "./puzzle";

export function progressText(attempt: TableAttempt) {
  return attempt.placed.length === pieces.length
    ? "Done · 4 of 4 pieces"
    : `${attempt.placed.length} of 4 pieces placed`;
}

export function collectionButton(collection: Collection, selected?: boolean) {
  const cover = collection.pictures[0];
  const showCover = navigator.onLine || cover.id === starter.id;
  return `<div class="collection-tile"><button type="button" class="collection-choice" data-collection="${collection.id}" data-tint="${collection.tint}" ${selected === undefined ? "" : `aria-pressed="${selected}"`}>
    ${showCover ? pictureImage(cover, "collection-cover", true, "") : '<span class="collection-cover" aria-hidden="true"></span>'}
    <span><strong>${collection.title}</strong><small>${collection.pictures.length} pictures</small></span>
  </button>
  ${showCover ? pictureCredit(cover) : ""}</div>`;
}

export function availablePictures(collection: Collection) {
  return navigator.onLine
    ? collection.pictures
    : collection.pictures.filter(({ id }) => id === starter.id);
}

export function library(
  collection: Collection,
  attempt: TableAttempt | null,
  needsClear: boolean,
) {
  const available = availablePictures(collection);
  const current = available.find(({ id }) => id === attempt?.artwork);
  return `<div class="library" data-online="${navigator.onLine}">
    <nav class="collection-picker" aria-label="Collections">
      ${collections.map((world) => collectionButton(world, world === collection)).join("")}
    </nav>
    <section class="collection-content" aria-labelledby="collection-title">
      <header class="collection-heading" data-tint="${collection.tint}">
        <h2 id="collection-title" tabindex="-1">${collection.title}</h2>
        <p>${collection.description}</p>
        ${current && attempt ? `<p>${attempt.placed.length === pieces.length ? "1 done" : "1 started"}</p>` : ""}
      </header>
      ${needsClear ? "<p>Open Home to clear the damaged table.</p>" : ""}
      ${!navigator.onLine && available.length ? "<p>Dino Valley is your offline starter. Go online for more pictures.</p>" : ""}
      <p class="picture-feedback" role="status"></p>
      ${
        available.length
          ? `<div class="library-grid">
        ${available.map((picture) => card(picture, attempt, needsClear)).join("")}
        <button type="button" class="surprise" ${needsClear ? "disabled" : ""}>
          <svg aria-hidden="true" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h3c5 0 7 10 12 10h3m-4-3 4 3-4 3M3 17h3c2 0 3-1 4-3m4-4c1-2 2-3 4-3h3m-4-3 4 3-4 3"/></svg>Surprise me
        </button>
      </div>`
          : `<div class="destination-panel"><h3>No pictures available here offline</h3>
        <p>Go online for ${collection.title}, or pick the picture you can play offline.</p>
        <button type="button" class="secondary" data-collection="dinosaurs">Find Dino Valley</button>
      </div>`
      }
    </section>
  </div>`;
}

function card(art: Artwork, attempt: TableAttempt | null, disabled: boolean) {
  const progress = attempt?.artwork === art.id ? attempt : null;
  const done = progress?.placed.length === pieces.length;
  const label = done
    ? `See finished puzzle: ${art.title}`
    : `${progress ? "Continue" : "Play"} ${art.title}`;
  return `<div class="library-card">
    <button type="button" data-picture="${art.id}" aria-label="${label}" aria-describedby="picture-status-${art.id}" ${disabled ? "disabled" : ""}>
      <span class="card-art">${pictureImage(art, "library-image", true)}
        ${done ? '<span class="done-mark" aria-hidden="true">✓</span>' : ""}
      </span>
      <strong>${art.title}</strong>
      <span class="card-status" id="picture-status-${art.id}">${progress ? progressText(progress) : art.id === starter.id ? "4 pieces · Offline starter" : "Not started"}</span>
      ${progress ? `<progress aria-hidden="true" value="${progress.placed.length}" max="${pieces.length}"></progress>` : ""}
    </button>
    ${pictureCredit(art)}
  </div>`;
}

export function watchThumbnails(section: HTMLElement) {
  const thumbs = Array.from(
    section.querySelectorAll<HTMLImageElement>(".library-image"),
  );
  const feedback = section.querySelector<HTMLElement>(".picture-feedback")!;
  const timer = window.setTimeout(() => {
    if (
      section.isConnected &&
      thumbs.some((img) => !img.complete) &&
      !feedback.textContent
    )
      feedback.textContent =
        "Still loading pictures. You can choose another collection while you wait.";
  }, 400);
  void Promise.all(
    thumbs.map(async (img) => {
      try {
        await img.decode();
        img.classList.add("image-ready");
      } catch {
        img.parentElement!.classList.add("preview-unavailable");
      }
    }),
  ).then(() => {
    window.clearTimeout(timer);
    if (feedback.textContent.startsWith("Still loading pictures"))
      feedback.textContent = "";
  });
}
