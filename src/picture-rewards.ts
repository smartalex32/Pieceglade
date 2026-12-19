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
    ...history.filter((row) => row.finishedAt !== null),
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
  return `<span>Earned: ${displayDate(reward.sticker)}</span>
    ${reward.ring ? `<span>${reward.ring.name} ring · ${displayDate(reward.ring.finish)}</span>` : ""}
    <span>${ringProgress(reward)}</span>`;
}

export function rewardBook(
  history: readonly Completion[],
  appearance: Appearance,
  label: string,
) {
  const rewards = pictureRewards(history);
  const removed = [...rewards].filter(([id]) => !findArtwork(id));
  const remaining = collections.reduce(
    (total, { pictures }) =>
      total + pictures.filter(({ id }) => !rewards.has(id)).length,
    0,
  );
  return `<section class="reward-book">
    <h2>${appearance === "playful" ? "Sticker book" : "Picture rewards"}</h2>
    <p>${rewards.size} earned · ${remaining} remaining in the library</p>
    ${collections
      .map(({ title, pictures }) => {
        const earned = pictures.filter(({ id }) => rewards.has(id)).length;
        return `<details class="reward-collection" ${earned ? "open" : ""}>
        <summary>${title} <span>${earned} of ${pictures.length} earned</span></summary>
        <ul class="reward-cards" role="list">${pictures
          .map((art) => {
            const reward = rewards.get(art.id);
            return `<li class="reward-card">
            ${appearance === "classic" ? "" : reward ? medal(art, reward) : '<span class="picture-medal medal-empty" aria-hidden="true">☆</span>'}
            <strong>${art.title}</strong>
            ${reward ? rewardDetails(reward) : `<span>Finish to earn a ${label}</span><span>Bronze at 24 pieces</span>`}
          </li>`;
          })
          .join("")}</ul>
      </details>`;
      })
      .join("")}
    ${
      removed.length
        ? `<section class="reward-collection"><h3>Pictures no longer in the library</h3>
      <ul class="reward-cards" role="list">${removed.map(([, reward]) => `<li class="reward-card"><strong>Unavailable picture</strong>${rewardDetails(reward)}</li>`).join("")}</ul>
    </section>`
        : ""
    }
  </section>`;
}
