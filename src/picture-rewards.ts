import type { Appearance } from "./appearance";
import {
  collections,
  findArtwork,
  pictureImage,
  type Artwork,
} from "./catalogue";
import type { Completion } from "./completions";

const rings = [
  { name: "Bronze", pieces: 24 },
  { name: "Silver", pieces: 300 },
  { name: "Gold", pieces: 1000 },
  { name: "Glade", pieces: 4000 },
] as const;

const highestFirst = [...rings].reverse();

type Ring = (typeof rings)[number];
type PictureReward = {
  sticker: Completion;
  largest: number;
  ring?: Ring & { finish: Completion };
};

export function pictureRewards(history: readonly Completion[]) {
  // Undated boards predate finish logging. Their relative order is unknown.
  const legacy = history
    .filter(({ finishedAt }) => finishedAt === null)
    .sort((a, b) => a.attemptId.localeCompare(b.attemptId));
  const rewards = new Map<string, PictureReward>();
  for (const finish of [
    ...legacy,
    ...history
      .filter((row) => row.finishedAt !== null)
      .sort((a, b) => a.finishedAt! - b.finishedAt!),
  ]) {
    let reward = rewards.get(finish.artwork);
    if (!reward) {
      reward = { sticker: finish, largest: 0 };
      rewards.set(finish.artwork, reward);
    }
    reward.largest = Math.max(reward.largest, finish.pieces);
    const ring = highestFirst.find(({ pieces }) => finish.pieces >= pieces);
    if (ring && ring.pieces > (reward.ring?.pieces ?? 0)) {
      reward.ring = { ...ring, finish };
    }
  }
  return rewards;
}

function ringProgress(reward: PictureReward) {
  const next = rings.find(({ pieces }) => pieces > reward.largest);
  return next
    ? `Next: ${next.name} at ${next.pieces.toLocaleString()} pieces`
    : "Highest ring earned";
}

function medal(art: Artwork, reward: PictureReward) {
  return `<span class="picture-medal" data-ring="${reward.ring?.name ?? ""}">${pictureImage(art, "medal-image", true, "")}</span>`;
}

export function finishReward(
  art: Artwork,
  reward: PictureReward,
  appearance: Appearance,
  label: string,
  newFinish?: Completion,
) {
  const newSticker = newFinish?.attemptId === reward.sticker.attemptId;
  const newRing =
    reward.ring && newFinish?.attemptId === reward.ring.finish.attemptId;
  const ringLabel = reward.ring
    ? `${newRing ? "New " : ""}${reward.ring.name} ring`
    : "";
  return `<div class="reward-stamp">
    ${appearance === "classic" ? "" : medal(art, reward)}
    <div><strong${newSticker ? " data-new-reward" : ""}>${newSticker ? `New ${label}` : `${label[0].toUpperCase()}${label.slice(1)} earned`}</strong>
    ${ringLabel ? `<span${newRing ? " data-new-reward" : ""}>${ringLabel}</span>` : ""}
    <span>${ringProgress(reward)}</span>
    <button type="button" class="secondary view-picture-rewards">${appearance === "playful" ? "Sticker book" : appearance === "adventure" ? "View badges" : "View picture rewards"}</button></div>
  </div>`;
}

function displayDate(finish: Completion) {
  const date = finish.finishedAt === null ? null : new Date(finish.finishedAt);
  return date && Number.isFinite(date.getTime())
    ? date.toLocaleDateString()
    : "Date unknown";
}

function rewardDetails(reward: PictureReward) {
  return `<span class="reward-date">Earned: ${displayDate(reward.sticker)}</span>
    ${reward.ring ? `<span>${reward.ring.name} ring<span class="reward-date"> · ${displayDate(reward.ring.finish)}</span></span>` : ""}
    <span>${ringProgress(reward)}</span>`;
}

const slotsPerPage = 6;

export function mountRewardBook(
  book: HTMLElement,
  history: readonly Completion[],
  appearance: Appearance,
  label: string,
  lastPage: number,
  rememberPage: (page: number) => void,
  finish?: { artwork: string; earned: string },
) {
  const rewards = pictureRewards(history);
  const pages: { title: string; slots: { id: string; art?: Artwork }[] }[] =
    collections.flatMap(({ title, pictures }) =>
      Array.from(
        { length: Math.max(1, Math.ceil(pictures.length / slotsPerPage)) },
        (_, index) => ({
          title:
            pictures.length > slotsPerPage ? `${title} · ${index + 1}` : title,
          slots: pictures
            .slice(index * slotsPerPage, (index + 1) * slotsPerPage)
            .map((art) => ({ id: art.id, art })),
        }),
      ),
    );
  const remaining = collections.reduce(
    (total, { pictures }) =>
      total + pictures.filter(({ id }) => !rewards.has(id)).length,
    0,
  );
  const removed = [...rewards.keys()].filter(
    (id) => !findArtwork(id) && !rewards.get(id)?.sticker.photoDeleted,
  );
  if (removed.length)
    pages.push({
      title: "Unavailable pictures",
      slots: removed.map((id) => ({ id, art: undefined })),
    });

  const finishPage = finish
    ? pages.findIndex(({ slots }) =>
        slots.some(({ id }) => id === finish.artwork),
      )
    : -1;
  let current =
    finishPage >= 0 ? finishPage : Math.min(lastPage, pages.length - 1);
  const earnedCount = (page: (typeof pages)[number]) =>
    page.slots.filter(({ id }) => rewards.has(id)).length;
  book.innerHTML = `
    <header class="reward-pager">
      <button type="button" aria-label="Previous page">‹</button>
      <div class="reward-page-heading">
        <h2></h2>
        <p class="reward-page-count"></p>
      </div>
      <button type="button" aria-label="Next page">›</button>
      <label class="reward-jump">Go to page
        <select>${pages.map((page, index) => `<option value="${index}">${page.title} · ${earnedCount(page)}/${page.slots.length}</option>`).join("")}</select>
      </label>
    </header>
    <div class="reward-page-status visually-hidden" role="status"></div>
    <div class="reward-sheet"></div>
    <p class="reward-total">${rewards.size} earned · ${remaining} remaining in the library</p>`;

  const [previous, next] = book.querySelectorAll("button");
  const jump = book.querySelector("select")!;
  const title = book.querySelector("h2")!;
  const details = book.querySelector(".reward-page-count")!;
  const sheet = book.querySelector<HTMLElement>(".reward-sheet")!;
  const status = book.querySelector(".reward-page-status")!;
  const classic = appearance === "classic";

  function renderPage(announce: boolean) {
    rememberPage(current);
    const page = pages[current];
    const progress = `${earnedCount(page)} of ${page.slots.length} earned · Page ${current + 1} of ${pages.length}`;
    title.textContent = page.title;
    details.textContent = progress;
    jump.value = String(current);
    previous.setAttribute("aria-disabled", String(current === 0));
    next.setAttribute("aria-disabled", String(current === pages.length - 1));
    const empty = page.slots.every(({ id }) => !rewards.has(id));
    sheet.innerHTML = `<ul class="reward-cards" role="list">${page.slots
      .map(({ id, art }) => {
        const reward = rewards.get(id);
        const earned = finish?.artwork === id ? finish.earned : "";
        return `<li class="reward-card"${earned ? " data-earned-now" : ""}>
          ${classic || !art ? "" : reward ? pictureImage(art, "sticker-art", true, "") : '<span class="sticker-art sticker-hidden" aria-hidden="true">☆</span>'}
          <strong>${art?.title ?? "Unavailable picture"}</strong>
          ${earned ? `<span class="reward-new">${earned}</span>` : ""}
          ${reward ? rewardDetails(reward) : classic ? `<span>Finish to earn a ${label}</span><span>Bronze at 24 pieces</span>` : "<span>Still hiding</span>"}
        </li>`;
      })
      .join("")}</ul>
      ${empty && !classic ? `<p class="reward-prompt">Finish a picture from this collection to earn a ${label}.</p>` : ""}`;
    if (announce) status.textContent = `${page.title}. ${progress}.`;
  }

  function goTo(page: number) {
    if (page < 0 || page >= pages.length || page === current) return;
    current = page;
    renderPage(true);
  }
  previous.addEventListener("click", () => {
    previous.focus({ preventScroll: true });
    goTo(current - 1);
  });
  next.addEventListener("click", () => {
    next.focus({ preventScroll: true });
    goTo(current + 1);
  });
  jump.addEventListener("change", () => goTo(Number(jump.value)));
  renderPage(false);
}
