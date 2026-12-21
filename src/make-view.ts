import cameraArt from "./art/make/camera.svg";
import filesArt from "./art/make/files.svg";
import photosArt from "./art/make/photos.svg";
import restingArt from "./art/make/resting.svg";
import mark from "./art/make/mark.svg";
import { pictureIcon } from "./appearance-shell";

const icon = (path: string) =>
  `<svg class="make-icon" aria-hidden="true" viewBox="0 0 24 24">${path}</svg>`;
const picture = icon(pictureIcon);
const lock = icon(
  '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
);
const shield = icon(
  '<path d="M12 3.5l7 2.8v5.2c0 4.4-3 7.8-7 9-4-1.2-7-4.6-7-9V6.3z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
);
const check = icon('<path d="M5 12.5l4.5 4.5L19 7.5"/>');
const chevron = icon('<path d="M9.5 5.5L16 12l-6.5 6.5"/>');

export const makeMark = `<img class="make-mark" src="${mark}" alt="">`;

export function makeSteps() {
  return `<ol class="make-steps" aria-label="Puzzle making steps">
    <li aria-current="step"><span>1</span>Choose</li>
    <li><span>2</span>Crop</li>
    <li><span>3</span>Pieces</li>
  </ol><p class="make-step-line">Step 1 of 3 · Choose a picture</p>`;
}

export const sources = [
  {
    title: "Photos",
    subtitle: "Pick a picture you already have",
    art: photosArt,
    accept: "image/*",
  },
  {
    title: "Camera",
    subtitle: "Take a new photo",
    art: cameraArt,
    accept: "image/*",
    capture: "environment",
  },
  {
    title: "Files",
    subtitle: "Open a saved picture",
    art: filesArt,
    accept: "",
  },
];

export function makeChoices(classic: boolean) {
  return `
    <p class="make-lead">${classic ? "Choose where your photo comes from." : "Where is your picture? <strong>Tap one to start.</strong>"}</p>
    <div class="photo-sources" role="group" aria-label="Photo sources">${sources
      .map(
        ({ title, subtitle, art }, index) => `
      <button type="button" class="make-source" data-photo-source="${index}" aria-labelledby="make-source-${index}" aria-describedby="make-subtitle-${index}" disabled>
        <span class="make-art"><img src="${art}" alt=""></span>
        <span class="make-source-copy">
          <span class="make-source-title" id="make-source-${index}">${title}</span>
          <span class="make-source-subtitle" id="make-subtitle-${index}">${subtitle}</span>
          ${
            index === 0
              ? `${classic ? '<span class="make-formats">Opens your device’s photo picker. Still JPEG, PNG or WebP.</span>' : ""}
            <span class="make-go">${picture}Choose a photo</span>`
              : ""
          }
        </span>
        ${index === 0 ? `<span class="make-chip make-ask" hidden>${lock}Grown-up says yes</span>` : `<span class="make-chevron">${chevron}</span>`}
      </button>`,
      )
      .join("")}
    </div>
    <section class="make-resting" hidden>
      <span class="make-art"><img src="${restingArt}" alt=""></span>
      <div><h2 tabindex="-1">Photo puzzles are resting</h2>
        <p class="make-off-reason"></p>
        <p>Grown-ups can change this in Play rules.</p>
        <button type="button" class="make-outline make-settings">${lock}Grown-up settings</button>
      </div>
    </section>
    <input type="file" hidden>
    <dialog data-dismiss-outside class="photo-permission-actions" aria-labelledby="photo-picker-title">
      <span class="make-chip make-approved">${check}A grown-up said yes</span>
      <span class="make-art"><img alt=""></span>
      <h2 id="photo-picker-title"></h2>
      <p class="make-picker-note"></p>
      <div class="make-picker-buttons">
        <button class="make-go photo-open" type="button" autofocus>${picture}<span></span></button>
        <button class="make-outline photo-cancel" type="button">Not now</button>
      </div>
    </dialog>
    <div class="make-strip">
      <section class="make-summary" aria-labelledby="make-saved-title">
        <div class="make-thumbs" aria-hidden="true"></div>
        <div><h2 id="make-saved-title">Your photo puzzles</h2><p class="make-count">No photo puzzles saved yet</p></div>
        <button type="button" class="make-outline make-more" aria-controls="make-saved-list" aria-expanded="false" hidden>See all</button>
      </section>
      <section class="make-summary make-privacy">
        <span class="make-shield">${shield}</span>
        <div><h2>Your photo stays on this device</h2>
        <p>Pieceglade doesn’t upload your photos. Saved copies drop location and camera details. They aren’t encrypted, so someone with access to this device can open them.${classic ? " You can manage Personal or Family visibility after saving." : ""}</p></div>
      </section>
    </div>
    <section class="saved-photo-puzzles" id="make-saved-list" aria-labelledby="make-saved-title" hidden></section>`;
}
