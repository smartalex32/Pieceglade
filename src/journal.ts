import type { AchievementEvidence, achievementProgress } from "./achievements";
import { mountAchievements } from "./achievement-view";
import { activeMilliseconds, activeTimeLabel } from "./active-play";
import {
  collections,
  findArtwork,
  pictureCredit,
  pictureImage,
} from "./catalogue";
import { completionComparison } from "./completion-comparisons";
import { completionTotals, type Completion } from "./completions";
import { finishActivity } from "./finish-activity";
import type { TableAttempt } from "./guest-save";
import {
  isOmittedPhotoId,
  isPhotoId,
  photoPuzzle,
  photoPuzzles,
} from "./photo-puzzles";
import { pictureRewards } from "./picture-rewards";
import { permittedGrids, type PlayOwner } from "./play-rules";
import {
  findGrid,
  gridPresets,
  recordedPieceCounts,
  type GridPreset,
} from "./puzzle-grids";
import { countLabel } from "./puzzle-setup";
import { mountJournalPrivacy, type JournalPrivacy } from "./journal-privacy";
import "./journal.css";

const collectionByPicture = new Map<string, (typeof collections)[number]>(
  collections.flatMap((collection) =>
    collection.pictures.map(({ id }) => [id, collection] as const),
  ),
);
const dateLabel = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium" });
const finishCount = (count: number) =>
  `${countLabel(count)} ${count === 1 ? "finish" : "finishes"}`;

function finishDate({ finishedAt }: Completion) {
  const date = new Date(finishedAt ?? NaN);
  return Number.isFinite(date.getTime())
    ? dateLabel.format(date)
    : "Date unknown";
}

function finishTiming(finish: Completion) {
  const active = activeMilliseconds(finish.activity);
  const timing = active === undefined ? "" : activeTimeLabel(active);
  return finish.activity?.fullyTimed === false
    ? [timing, "Not fully timed"].filter(Boolean).join(" · ")
    : timing;
}

function journalFinish(
  finish: Completion,
  history: readonly Completion[],
  analytics: boolean,
) {
  const photo = isPhotoId(finish.artwork) || isOmittedPhotoId(finish.artwork);
  const art = finish.photoDeleted ? undefined : findArtwork(finish.artwork);
  const collection = collectionByPicture.get(finish.artwork);
  const title =
    art?.title ??
    (photo
      ? finish.photoDeleted
        ? "Photo puzzle (deleted)"
        : "Photo puzzle (unavailable)"
      : "Picture unavailable");
  const family =
    photo && art && photoPuzzle(art.id)?.photo.visibility === "family";
  const comparison = art && completionComparison(finish, history, analytics);
  return {
    finish,
    art,
    title,
    photo,
    collection,
    category: photo
      ? family
        ? "Photos · family"
        : "Photos"
      : collection?.title,
    records: [
      comparison?.pictureRecord && "Picture record",
      comparison?.comparableRecord && "Comparable record",
    ]
      .filter(Boolean)
      .join(" · "),
  };
}

type JournalFinish = ReturnType<typeof journalFinish> & { index: number };

function journalTotals(
  history: readonly Completion[],
  attempts: readonly TableAttempt[],
  savedPhotos: number,
  createdPhotos: number,
) {
  const finishes = new Map(history.map((finish) => [finish.attemptId, finish]));
  const finishedPictures = new Set(history.map(({ artwork }) => artwork));
  const tracked = new Map(
    attempts
      .filter(({ journalErased }) => !journalErased)
      .map(({ id, activity }) => [id, activity]),
  );
  for (const [id, { activity }] of finishes) tracked.set(id, activity);
  const times = [...tracked.values()].flatMap((activity) => {
    const ms = activeMilliseconds(activity);
    return ms === undefined ? [] : [ms];
  });
  let largest = 0;
  let sum = 0;
  for (const { pieces } of finishes.values()) {
    largest = Math.max(largest, pieces);
    sum += pieces;
  }
  return {
    ...completionTotals(history, attempts),
    activeMs: times.length
      ? times.reduce((total, ms) => total + ms, 0)
      : undefined,
    largest: largest || undefined,
    mean: finishes.size ? Math.round(sum / finishes.size) : undefined,
    collections: collections.filter(({ pictures }) =>
      pictures.every(({ id }) => finishedPictures.has(id)),
    ).length,
    photosCreated: createdPhotos,
    savedPhotos,
    finishedPhotos: [...finishedPictures].filter(isPhotoId).length,
  };
}

export function mountJournal(
  root: HTMLElement,
  history: readonly Completion[],
  attempts: readonly TableAttempt[],
  player: string | null,
  owner: PlayOwner,
  rewardHistory: readonly Completion[] | undefined,
  evidence: AchievementEvidence | undefined,
  achievements: ReturnType<typeof achievementProgress> | undefined,
  replay: (finish: Completion, grid: GridPreset, fromKeyboard: boolean) => void,
  privacy: JournalPrivacy,
) {
  const analytics = owner.preferences?.performanceAnalytics !== false;
  const rows = [...history]
    .reverse()
    .sort((a, b) => (b.finishedAt ?? -1) - (a.finishedAt ?? -1))
    .map((finish, index) => ({
      ...journalFinish(finish, history, analytics),
      index,
    }));
  const rewardsByPicture = rewardHistory && pictureRewards(rewardHistory);
  const ownPhotos = photoPuzzles().filter(
    ({ photo }) => photo.owner === player,
  );
  const excluded = new Set(evidence?.excludedPhotos);
  const totals = journalTotals(
    history,
    attempts,
    ownPhotos.length,
    ownPhotos.filter(({ photo }) => !excluded.has(photo.id)).length +
      (evidence?.removedPhotos ?? 0),
  );
  const tabs = ["Overview", "Finishes", "Achievements", "Privacy"];
  root.innerHTML = `
    <div class="journal-bar">
      <nav class="journal-tabs" aria-label="Journal sections">${tabs.map((tab) => `<button type="button" data-tab="${tab}">${tab}</button>`).join("")}</nav>
      <div class="journal-layout" role="group" aria-label="Finishes view" hidden>
        <button type="button" data-layout="table" aria-pressed="true">Table</button>
        <button type="button" data-layout="gallery" aria-pressed="false">Gallery</button>
      </div>
    </div>
    <div class="journal-content"></div>
    <dialog data-dismiss-outside class="journal-detail" aria-labelledby="journal-detail-title"></dialog>
    <dialog data-dismiss-outside class="journal-viewer" aria-label="Completed artwork"></dialog>
  `;
  const content = root.querySelector<HTMLElement>(".journal-content")!;
  const detail = root.querySelector<HTMLDialogElement>(".journal-detail")!;
  const viewer = root.querySelector<HTMLDialogElement>(".journal-viewer")!;
  const layout = root.querySelector<HTMLElement>(".journal-layout")!;
  let tab = "Overview";
  let gallery = false;
  let query = "";
  let collection = "";
  let size = "";
  let photos = false;
  let records = false;
  let galleryRows: JournalFinish[] = [];
  let viewIndex = 0;
  let detailsHidden = false;

  const pieces = ({ pieces }: Completion) => `${countLabel(pieces)} pieces`;
  const summary = (row: JournalFinish) =>
    `${pieces(row.finish)} · ${finishDate(row.finish)}`;
  const ring = ({ finish }: JournalFinish) =>
    rewardsByPicture?.get(finish.artwork)?.ring?.name;
  const ringText = (row: JournalFinish) => {
    const name = ring(row);
    return name
      ? `<span class="journal-ring" data-ring="${name}">${name} ring</span>`
      : "";
  };
  const title = (row: JournalFinish, withImage = true) =>
    row.art
      ? `<button type="button" class="journal-picture" data-detail="${row.index}">${withImage ? pictureImage(row.art, "", true, "") : ""}<span><strong>${row.title}</strong><small>${row.category ?? ""}</small></span></button>`
      : `<strong>${row.title}</strong>`;

  function overview() {
    const metrics = [
      ["Completed attempts", countLabel(totals.finishes)],
      ["Unique pictures", countLabel(totals.uniquePictures)],
      ["Pieces placed", countLabel(totals.piecesPlaced)],
      [
        "Active playtime",
        totals.activeMs === undefined ? "—" : activeTimeLabel(totals.activeMs),
      ],
      [
        "Largest completed",
        totals.largest === undefined ? "—" : countLabel(totals.largest),
      ],
      [
        "Average size",
        totals.mean === undefined ? "—" : countLabel(totals.mean),
      ],
      ["Collections done", `${totals.collections} of ${collections.length}`],
      ["Photo puzzles created", countLabel(totals.photosCreated)],
      ["Saved photo puzzles", countLabel(totals.savedPhotos)],
      ["Photo puzzles finished", countLabel(totals.finishedPhotos)],
    ];
    content.innerHTML = `<dl class="journal-metrics">${metrics.map(([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`).join("")}</dl>
      <section class="journal-surface"><div class="journal-recent-head"><h2>Recently finished</h2>
      ${rows.length ? `<button type="button" class="secondary" data-goto="all">All finishes</button>` : ""}
      ${rows.some((row) => row.records) ? `<button type="button" class="secondary" data-goto="records">Records</button>` : ""}</div>
      ${
        rows.length
          ? `<ul class="journal-recent">${rows
              .slice(0, 5)
              .map(
                (row) =>
                  `<li>${title(row)}<span>${summary(row)}${row.records ? ` · ${row.records}` : ""}</span></li>`,
              )
              .join("")}</ul>`
          : "<p>No finishes yet.</p>"
      }</section>`;
  }

  function renderResults() {
    const matching = rows.filter(
      (row) =>
        row.title
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase()) &&
        (!collection || row.collection?.id === collection) &&
        (!size || row.finish.pieces === Number(size)) &&
        (!photos || row.photo) &&
        (!records || row.records),
    );
    const results = content.querySelector<HTMLElement>(".journal-results")!;
    if (gallery) {
      const groups = new Map<string, JournalFinish[]>();
      for (const row of matching) {
        const key = row.finish.artwork;
        const group = groups.get(key);
        if (group) group.push(row);
        else groups.set(key, [row]);
      }
      galleryRows = [...groups.values()].flatMap((group) =>
        group[0].art ? [group[0]] : [],
      );
      results.innerHTML = `<ul class="journal-gallery">${galleryRows
        .map(
          (row, index) =>
            `<li><button type="button" data-view="${index}">${pictureImage(row.art!, "", true, "")}<strong>${row.title}</strong></button>
        <small>${summary(row)} · ${finishCount(groups.get(row.finish.artwork)!.length)}</small>${ringText(row)}</li>`,
        )
        .join("")}</ul>
      <ul class="journal-text-finishes">${matching
        .filter(({ art }) => !art)
        .map((row) => `<li>${row.title} · ${summary(row)}</li>`)
        .join("")}</ul>`;
    } else {
      results.innerHTML = matching.length
        ? `<div class="journal-table-wrap" tabindex="0" role="region" aria-label="Completion table">
        <table class="journal-table"><thead><tr>${["Picture", "Finished", "Pieces", "Active time", "Sessions", "Turning", "Help", ...(analytics ? ["Records"] : [])].map((label) => `<th scope="col">${label}</th>`).join("")}</tr></thead>
        <tbody>${matching
          .map((row) => {
            const { finish, art } = row;
            return `<tr><th scope="row">${title(row)}</th><td>${finishDate(finish)}</td><td>${countLabel(finish.pieces)}</td>
            ${
              art
                ? `<td>${finishTiming(finish) || "—"}</td>
            <td>${finish.activity?.sessions.length ?? "—"}</td><td>${finish.rules.turning ? "On" : "Off"}</td>
            <td>${finish.activity?.highestHelp ?? "—"}</td>${analytics ? `<td>${row.records || "—"}</td>` : ""}`
                : `<td colspan="${analytics ? 5 : 4}"></td>`
            }</tr>`;
          })
          .join("")}</tbody></table></div>`
        : "";
    }
    content.querySelector(".journal-result-count")!.textContent =
      matching.length
        ? `${gallery ? `${galleryRows.length} ${galleryRows.length === 1 ? "picture" : "pictures"} · ` : ""}${finishCount(matching.length)} · newest first`
        : "No matching finishes.";
  }

  function renderTab() {
    root.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((button) => {
      if (button.dataset.tab === tab)
        button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    });
    layout.hidden = tab !== "Finishes";
    if (tab === "Overview") {
      overview();
      return;
    }
    if (tab === "Privacy") {
      mountJournalPrivacy(content, privacy, history, achievements);
      return;
    }
    if (tab === "Achievements") {
      if (achievements) mountAchievements(content, achievements, history);
      else
        content.innerHTML =
          '<p role="status">Saved rewards could not be read. Their data is still on this device.</p>';
      return;
    }
    const pill = (name: string, label: string) =>
      `<label class="filter-pill"><input type="checkbox" name="${name}" /><span>${label}</span></label>`;
    content.innerHTML = `<div class="journal-filters">
      <input type="search" aria-label="Search titles" placeholder="Search titles" />
      <span class="journal-select"><select aria-label="Collection"><option value="">All collections</option>${collections.map(({ id, title }) => `<option value="${id}">${title}</option>`).join("")}</select></span>
      <span class="journal-select"><select aria-label="Size"><option value="">All sizes</option>${recordedPieceCounts.map((count) => `<option value="${count}">${countLabel(count)} pieces</option>`).join("")}</select></span>
      ${pill("photos", "Photos only")}
      ${analytics ? pill("records", "Records only") : ""}
    </div><div class="journal-results"></div><p class="journal-result-count" role="status"></p>`;
    const search = content.querySelector<HTMLInputElement>('[type="search"]')!;
    const [collectionSelect, sizeSelect] = content.querySelectorAll("select");
    const photosOnly =
      content.querySelector<HTMLInputElement>('[name="photos"]')!;
    const recordsOnly =
      content.querySelector<HTMLInputElement>('[name="records"]');
    search.value = query;
    collectionSelect.value = collection;
    sizeSelect.value = size;
    photosOnly.checked = photos;
    if (recordsOnly) recordsOnly.checked = records;
    content.querySelector(".journal-filters")!.addEventListener("input", () => {
      query = search.value;
      collection = collectionSelect.value;
      size = sizeSelect.value;
      photos = photosOnly.checked;
      if (recordsOnly) records = recordsOnly.checked;
      renderResults();
    });
    renderResults();
  }

  function pictureAttempts(row: JournalFinish) {
    const finishes = history.filter(
      ({ artwork }) => artwork === row.finish.artwork,
    );
    const finished = new Set(finishes.map(({ attemptId }) => attemptId));
    const ongoing = attempts.filter(
      ({ artwork, id }) => artwork === row.finish.artwork && !finished.has(id),
    );
    return { finishes, ongoing };
  }

  function openDetail(row: JournalFinish) {
    const { finishes, ongoing } = pictureAttempts(row);
    detail.innerHTML = `<header class="journal-detail-head">
        ${row.art ? pictureImage(row.art, "", true, "") : ""}
        <div><h2 id="journal-detail-title">${row.title}</h2>
        <p>${row.category ?? ""} · ${finishes.length} finished · ${ongoing.length} in progress</p>${ringText(row)}</div>
        <form method="dialog"><button class="secondary" autofocus>Close</button></form>
      </header>
      ${[...finishes]
        .reverse()
        .map(
          (
            finish,
          ) => `<details ${finish === row.finish ? "open" : ""}><summary>${pieces(finish)} · ${finishDate(finish)}</summary>
        ${finishActivity(finish, history, analytics, finishes.every(({ finishedAt }) => finishedAt !== null) ? finishes.indexOf(finish) + 1 : undefined)}
      </details>`,
        )
        .join("")}
      ${ongoing
        .map((attempt) => {
          const grid = findGrid(attempt.grid)!;
          return `<p>In progress · ${attempt.placed.length} of ${countLabel(grid.count)} pieces placed</p>`;
        })
        .join("")}`;
    detail.showModal();
  }

  function renderViewer() {
    const row = galleryRows[viewIndex];
    const art = row.art!;
    const grids = permittedGrids(owner).filter(
      ({ count }) => count >= row.finish.pieces,
    );
    const finishes = rows.filter(
      (entry) => entry.art && entry.finish.artwork === art.id,
    );
    viewer.innerHTML = `
      <header class="journal-viewer-controls">
        <form method="dialog"><button autofocus>Back to gallery</button></form>
        <span role="status">${viewIndex + 1} of ${galleryRows.length} · ${row.title}</span>
        <button type="button" data-toggle-details>${detailsHidden ? "Show details" : "Hide details"}</button>
      </header>
      <div class="journal-viewer-body">
        <div class="journal-viewer-art">
          ${pictureImage(art, "")}
          <button type="button" data-step="-1" aria-label="Previous picture" ${viewIndex === 0 ? "disabled" : ""}>‹</button>
          <button type="button" data-step="1" aria-label="Next picture" ${viewIndex === galleryRows.length - 1 ? "disabled" : ""}>›</button>
        </div>
        <section class="journal-viewer-details" ${detailsHidden ? "hidden" : ""}>
          <div class="journal-viewer-info">
          <small>${row.category ?? ""}</small><h2>${row.title}</h2>${ringText(row)}
          <button type="button" class="journal-viewer-record" data-detail="${row.index}">Attempt details</button>
          <ul>${finishes
            .map((entry) => {
              const activity = [
                finishTiming(entry.finish),
                entry.finish.activity?.highestHelp,
                entry.records,
              ]
                .filter(Boolean)
                .join(" · ");
              return `<li>${summary(entry)}${activity ? `<small class="journal-viewer-activity">${activity}</small>` : ""}</li>`;
            })
            .join("")}</ul>
          ${
            grids.length
              ? `<form class="journal-replay" id="journal-replay"><fieldset><legend>Replay at the same or a bigger size</legend>${grids.map((grid, index) => `<label class="journal-size"><input type="radio" name="grid" value="${grid.id}" aria-label="${countLabel(grid.count)} pieces" ${index ? "" : "checked"} /><span>${countLabel(grid.count)}</span></label>`).join("")}</fieldset>
            <p>Smaller sizes are in the Library. Replay starts a new attempt and keeps these finishes.</p></form>`
              : "<p>These replay sizes exceed this player’s piece limit.</p>"
          }
          ${pictureCredit(art)}
          </div>
          <div class="journal-viewer-actions">
          ${grids.length ? `<button type="submit" form="journal-replay" class="primary">Replay at ${countLabel(grids[0].count)}</button>` : ""}
          <a class="save-picture" href="${art.src}" download="${art.filename}">Save image</a>
          </div>
        </section>
      </div>`;
  }

  function step(by: number) {
    const next = viewIndex + by;
    if (next < 0 || next >= galleryRows.length) return;
    viewIndex = next;
    renderViewer();
    viewer.scrollTop = 0;
    const button = viewer.querySelector<HTMLButtonElement>(
      `[data-step="${by}"]:enabled`,
    );
    (button ?? viewer.querySelector("button"))?.focus({ preventScroll: true });
  }

  root.addEventListener("click", (event) => {
    if (!(event.target instanceof Element)) return;
    const button = event.target.closest("button");
    if (!button) return;
    const next = button.dataset.tab;
    if (next === "Privacy" && !privacy.unlocked) {
      // Nothing private is built until the grown-up check passes.
      button.focus();
      void privacy.unlock().then((allowed) => {
        if (!allowed || !root.isConnected) return;
        privacy.unlocked = true;
        tab = next;
        renderTab();
        button.focus();
      });
    } else if (next) {
      tab = next;
      renderTab();
    }
    if (button.dataset.goto) {
      records = button.dataset.goto === "records";
      query = collection = size = "";
      photos = false;
      tab = "Finishes";
      renderTab();
      root.querySelector<HTMLButtonElement>('[data-tab="Finishes"]')!.focus();
    }
    if (button.dataset.layout) {
      gallery = button.dataset.layout === "gallery";
      layout
        .querySelectorAll<HTMLButtonElement>("[data-layout]")
        .forEach((choice) => {
          choice.setAttribute("aria-pressed", String(choice === button));
        });
      renderResults();
    }
    if (button.dataset.detail !== undefined) {
      button.focus();
      openDetail(rows[Number(button.dataset.detail)]);
    }
    if (button.dataset.view !== undefined) {
      button.focus();
      viewIndex = Number(button.dataset.view);
      detailsHidden = false;
      renderViewer();
      viewer.showModal();
    }
    if (button.dataset.step) step(Number(button.dataset.step));
    if (button.hasAttribute("data-toggle-details")) {
      detailsHidden = !detailsHidden;
      viewer.querySelector<HTMLElement>(".journal-viewer-details")!.hidden =
        detailsHidden;
      button.textContent = detailsHidden ? "Show details" : "Hide details";
    }
  });
  viewer.addEventListener("change", (event) => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    const grid = gridPresets.find(({ id }) => id === input.value);
    const button = viewer.querySelector('button[form="journal-replay"]');
    if (grid && button)
      button.textContent = `Replay at ${countLabel(grid.count)}`;
  });
  viewer.addEventListener("submit", (event) => {
    if (
      !(event.target instanceof HTMLFormElement) ||
      !event.target.matches(".journal-replay")
    )
      return;
    event.preventDefault();
    const selected = new FormData(event.target).get("grid");
    const grid = gridPresets.find(({ id }) => id === selected);
    if (!grid) return;
    viewer.close();
    replay(
      galleryRows[viewIndex].finish,
      grid,
      (event as SubmitEvent).submitter?.matches(":focus-visible") ?? false,
    );
  });
  viewer.addEventListener("keydown", (event) => {
    if (
      event.target instanceof HTMLInputElement ||
      !["ArrowLeft", "ArrowRight"].includes(event.key)
    )
      return;
    event.preventDefault();
    step(event.key === "ArrowLeft" ? -1 : 1);
  });
  let swipe: { x: number; y: number } | undefined;
  viewer.addEventListener(
    "touchstart",
    (event) => {
      if (
        !(event.target instanceof HTMLImageElement) ||
        event.touches.length !== 1
      ) {
        swipe = undefined;
        return;
      }
      swipe = { x: event.touches[0].clientX, y: event.touches[0].clientY };
    },
    { passive: true },
  );
  viewer.addEventListener("touchend", (event) => {
    if (!swipe) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - swipe.x;
    const dy = touch.clientY - swipe.y;
    swipe = undefined;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5)
      step(dx < 0 ? 1 : -1);
  });
  renderTab();
}
