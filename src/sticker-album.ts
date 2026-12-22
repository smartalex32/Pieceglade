import type { achievementProgress } from "./achievements";
import { achievementPreview } from "./achievement-view";
import {
  collections,
  findArtwork,
  pictureImage,
  starter,
  type Artwork,
} from "./catalogue";
import type { Completion } from "./completions";
import {
  displayDate,
  pictureRewards,
  rewardDetails,
  ringProgress,
  rings,
  type PictureReward,
} from "./picture-rewards";
import { isPhotoId } from "./photo-puzzles";
import { emblem } from "./sticker-emblems";

// Bundle the approved catalogue illustrations in the offline app shell.
const art = import.meta.glob<string>("./stickers/*.svg", {
  eager: true,
  import: "default",
  query: "?url",
});

const catalogue = collections.flatMap(({ pictures }) => pictures);
const collectionTint = ({
  tint,
}: Pick<(typeof collections)[number], "tint">) =>
  tint === "peach" ? "blush" : tint;

function sticker(picture: Artwork, reward: PictureReward) {
  const url = art[`./stickers/${picture.id}.svg`];
  return `<span class="album-sticker" data-ring="${reward.ring?.name ?? ""}" aria-hidden="true">${
    url
      ? `<img src="${url}" width="100" height="100" alt="" draggable="false">`
      : pictureImage(picture, "album-sticker-fallback", true, "")
  }</span>`;
}

function hiding(collection: string, size: "slot" | "mini" | "hero") {
  return `<span class="album-hiding album-hiding-${size}" aria-hidden="true">${emblem(collection, { mini: 16, slot: 30, hero: 40 }[size])}</span>`;
}

type AlbumActions = {
  browse: (collection?: string) => void;
  play: (picture: Artwork, fromKeyboard: boolean, replay: boolean) => void;
  see: (picture: Artwork, fromKeyboard: boolean) => void;
};

export function mountStickerAlbum(
  book: HTMLElement,
  total: HTMLElement,
  label: string,
  history: readonly Completion[],
  finishes: readonly Completion[],
  progress: ReturnType<typeof achievementProgress>,
  actions: AlbumActions,
  finish?: { artwork: string; earned: string },
) {
  const rewards = pictureRewards(history);
  const earned = catalogue.filter(({ id }) => rewards.has(id));
  total.textContent = `★ ${earned.length} of ${catalogue.length} found`;
  const retired = [...rewards].filter(
    ([id, reward]) =>
      !findArtwork(id) && !isPhotoId(id) && !reward.sticker.photoDeleted,
  );
  const tabs = collections.map(({ id, title, pictures, ...collection }) => {
    const count = pictures.filter(({ id }) => rewards.has(id)).length;
    const full = pictures.length;
    const tint = collectionTint(collection);
    const complete = count === full;
    const slots = pictures.map((picture) => {
      const reward = rewards.get(picture.id);
      if (!reward)
        return `<div class="album-slot album-locked"><span class="album-pic">${hiding(id, "slot")}</span><strong>${picture.title}</strong><small>Still hiding</small></div>`;
      const ring = reward.ring?.name;
      const recent = finish?.artwork === picture.id && finish.earned;
      return `<button type="button" class="album-slot" data-sticker="${picture.id}" aria-label="${picture.title} ${label}, ${ring ? ring + " ring" : "found"}"${recent ? ' data-earned-now aria-describedby="album-awards"' : ""}>
        <span class="album-pic">${sticker(picture, reward)}</span>
        ${recent ? '<span class="album-new">New!</span>' : ""}
        <strong>${picture.title}</strong><small>${ring ? `<i class="album-rim" data-ring="${ring}"></i>${ring} ring` : "Found"}</small>
        ${recent ? '<span class="visually-hidden" id="album-awards"></span>' : ""}
      </button>`;
    });
    return {
      chip: `<a class="album-chip" data-tint="${tint}" href="#album-${id}">${emblem(id, 20)}${title}<b>${count}/${full}</b>${complete ? '<span class="album-done" aria-label="Complete">✓</span>' : ""}</a>`,
      band: `<section class="album-band${complete ? " album-complete" : count === 0 ? " album-empty" : ""}" data-tint="${tint}" id="album-${id}" aria-labelledby="album-title-${id}">
        <div class="album-identity"><span class="album-badge">${emblem(id, 28)}</span><h2 id="album-title-${id}" tabindex="-1">${title}</h2>
          <div class="album-progress"><span aria-hidden="true">${"★".repeat(count)}${"☆".repeat(full - count)}</span> ${count} of ${full} found</div>
          ${complete ? '<span class="album-ribbon">✓ Page complete!</span>' : ""}</div>
        ${
          count
            ? `<div class="album-row">${slots.join("")}</div>`
            : `<div class="album-minis">${pictures.map(() => hiding(id, "mini")).join("")}<span>${full} to find</span></div>
            <button type="button" class="album-find" data-browse="${id}" aria-label="Find one in ${title}">Find one ›</button>`
        }
      </section>`,
    };
  });
  if (retired.length)
    tabs.push({
      chip: '<a class="album-chip" href="#album-unavailable">Unavailable pictures</a>',
      band: `<section class="album-band" id="album-unavailable" aria-labelledby="album-title-unavailable">
      <h2 id="album-title-unavailable" tabindex="-1">Unavailable pictures</h2>
      <ul class="reward-cards">${retired.map(([, reward]) => `<li class="reward-card"><strong>Unavailable picture</strong>${rewardDetails(reward)}</li>`).join("")}</ul></section>`,
    });

  book.innerHTML = `
    ${
      earned.length
        ? ""
        : `<section class="album-hero" data-tint="mint">
      ${hiding("dinosaurs", "hero")}
      <div><h2>Your ${label} album is ready!</h2><p>Every picture hides its own ${label}. Finish a picture to find it here. Start with Dino Valley.</p>
      <div class="album-actions"><button type="button" class="album-play" data-starter><span aria-hidden="true">▶</span> Play Dino Valley</button>
      <button type="button" class="album-link" data-browse="">Choose a picture ›</button></div></div>
    </section>`
    }
    <div class="album-jump">
      <nav class="album-chips" aria-label="Jump to collection">${tabs.map(({ chip }) => chip).join("")}
        <a class="album-chip" href="#album-achievements"><span aria-hidden="true">🏆</span> Achievements</a>
      </nav>
      <button type="button" class="album-chip-next" aria-label="Show more collection chips">›</button>
    </div>
    <div class="album-collections">${tabs.map(({ band }) => band).join("")}</div>
    ${achievementPreview(progress.families)}
    <dialog class="album-dialog" aria-labelledby="album-detail-title">
      <div class="album-sheet">
        <button type="button" class="album-close" aria-label="Close" autofocus>✕</button>
        <div class="album-sheet-content"></div>
        <div class="album-sheet-arrows">
          <button type="button" data-sticker-step="-1" aria-label="Previous ${label}">‹</button>
          <button type="button" data-sticker-step="1" aria-label="Next ${label}">›</button>
        </div>
      </div>
    </dialog>`;

  const start = book.querySelector<HTMLButtonElement>("[data-starter]");
  start?.addEventListener("click", (event) =>
    actions.play(starter, event.detail === 0, false),
  );
  for (const button of book.querySelectorAll<HTMLButtonElement>(
    "[data-browse]",
  )) {
    button.addEventListener("click", () =>
      actions.browse(button.dataset.browse || undefined),
    );
  }
  const recent = book.querySelector("#album-awards");
  if (recent && finish) recent.textContent = finish.earned;

  const jump = book.querySelector<HTMLElement>(".album-jump")!;
  const chips = book.querySelector<HTMLElement>(".album-chips")!;
  const more = book.querySelector<HTMLButtonElement>(".album-chip-next")!;
  const links = [...chips.querySelectorAll("a")];
  const sections = links.map(({ hash }) =>
    book.querySelector<HTMLElement>(hash)!,
  );
  let current = -1;
  let jumpAt: { index: number; y: number } | undefined;
  function handleScroll() {
    const stickyEdge = jump.getBoundingClientRect().bottom + 2;
    const below = sections.findIndex(
      (section) => section.getBoundingClientRect().top > stickyEdge,
    );
    if (jumpAt && Math.abs(jumpAt.y - window.scrollY) > 1) jumpAt = undefined;
    const bottom =
      window.scrollY + window.innerHeight >=
      document.documentElement.scrollHeight - 1;
    const index =
      jumpAt?.index ??
      (below < 0 || bottom ? sections.length - 1 : Math.max(0, below - 1));
    if (current === index) return;
    links[current]?.removeAttribute("aria-current");
    current = index;
    const link = links[index];
    link.setAttribute("aria-current", "location");
    const { left, right } = link.getBoundingClientRect();
    const visible = chips.getBoundingClientRect();
    if (left < visible.left || right > visible.right)
      chips.scrollLeft += left - visible.left - 8;
  }
  function updateMore() {
    more.hidden = chips.scrollWidth - chips.clientWidth - chips.scrollLeft < 2;
  }
  links.forEach((link, index) =>
    link.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
        return;
      event.preventDefault();
      const section = sections[index];
      section.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
      section.scrollIntoView({ block: "start", behavior: "instant" });
      jumpAt = { index, y: window.scrollY };
      handleScroll();
    }),
  );
  more.addEventListener("click", () => {
    const { left, right } = chips.getBoundingClientRect();
    const next = links.find(
      (link) => link.getBoundingClientRect().right > right,
    );
    if (!next) return;
    chips.scrollLeft += next.getBoundingClientRect().left - left - 8;
    next.focus({ preventScroll: true });
  });
  chips.addEventListener("scroll", updateMore, { passive: true });
  chips.addEventListener("focusin", (event) => {
    const link = event.target;
    if (!(link instanceof HTMLAnchorElement)) return;
    const chip = link.getBoundingClientRect();
    const bar = chips.getBoundingClientRect();
    if (chip.right > bar.right) chips.scrollLeft += chip.right - bar.right + 8;
    else if (chip.left < bar.left) chips.scrollLeft += chip.left - bar.left - 8;
  });
  const listeners = new AbortController();
  window.addEventListener("scroll", handleScroll, {
    passive: true,
    signal: listeners.signal,
  });
  const resize = new ResizeObserver(() => {
    updateMore();
    handleScroll();
  });
  resize.observe(chips);
  updateMore();
  handleScroll();

  const dialog = book.querySelector("dialog")!;
  const sheet = dialog.querySelector(".album-sheet-content")!;
  const close = dialog.querySelector<HTMLButtonElement>(".album-close")!;
  const triggers = [
    ...book.querySelectorAll<HTMLButtonElement>("[data-sticker]"),
  ];
  let trigger: HTMLButtonElement | undefined;
  let index = 0;
  const counts = new Map<string, number>();
  for (const { artwork } of finishes)
    counts.set(artwork, (counts.get(artwork) ?? 0) + 1);

  function renderDetail() {
    const picture = earned[index];
    const reward = rewards.get(picture.id)!;
    const collection = collections.find(({ pictures }) =>
      pictures.includes(picture),
    )!;
    const position = collection.pictures.indexOf(picture) + 1;
    const count = counts.get(picture.id);
    const dateOptions = { day: "numeric", month: "short" } as const;
    const next = rings.find(({ pieces }) => pieces > reward.largest);
    sheet.innerHTML = `
      <div class="album-detail-art">
        ${sticker(picture, reward)}
        <span class="album-count" data-tint="${collectionTint(collection)}">${emblem(collection.id, 18)} ${collection.title} · ${position} of ${collection.pictures.length}</span>
      </div>
      <div class="album-detail-copy">
        <h2 id="album-detail-title" tabindex="-1">${picture.title}</h2>
        <p>Found ${displayDate(reward.sticker, dateOptions)}${count ? ` · finished ${count} ${count === 1 ? "time" : "times"}` : ""}</p>
        <ol class="album-ladder" aria-label="Ring progress">${rings
          .map((ring) => {
            const got = reward.largest >= ring.pieces;
            return `<li class="album-step${got ? " album-got" : ring === next ? " album-next" : ""}"><i class="album-rim" data-ring="${got ? ring.name : ""}" aria-hidden="true"></i><strong>${ring.name}</strong><span>${got ? '<span aria-label="Earned">✓</span> ' : ""}${ring.pieces.toLocaleString()} pieces</span></li>`;
          })
          .join("")}</ol>
        ${reward.ring ? `<strong>${reward.ring.name} ring · ${reward.ring.finish.pieces.toLocaleString()} pieces on ${displayDate(reward.ring.finish, dateOptions)}</strong>` : ""}
        <p>${ringProgress(reward)}. Playing again never adds a second ${label}.</p>
        <div class="album-actions"><button type="button" class="album-play"><span aria-hidden="true">▶</span> Play again</button>
        <button type="button" class="album-see">See picture</button></div>
      </div>`;
    for (const button of sheet.querySelectorAll("button"))
      button.addEventListener("click", (event) => {
        dialog.close();
        if (button.classList.contains("album-play"))
          actions.play(picture, event.detail === 0, true);
        else actions.see(picture, event.detail === 0);
      });
  }

  triggers.forEach((button, position) =>
    button.addEventListener("click", () => {
      index = position;
      trigger = button;
      button.focus({ preventScroll: true });
      renderDetail();
      dialog.showModal();
      close.focus();
    }),
  );
  for (const arrow of dialog.querySelectorAll<HTMLButtonElement>(
    "[data-sticker-step]",
  )) {
    arrow.hidden = earned.length < 2;
    arrow.addEventListener("click", () => {
      index =
        (index + Number(arrow.dataset.stickerStep) + earned.length) %
        earned.length;
      renderDetail();

      sheet.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true });
    });
  }
  close.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () =>
    trigger?.focus({ preventScroll: true }),
  );
  return () => {
    listeners.abort();
    resize.disconnect();
  };
}
