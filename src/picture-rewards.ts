import type { Appearance } from "./appearance";
import { pictureImage, type Artwork } from "./catalogue";
import type { Completion } from "./completions";

export const rings = [
  { name: "Bronze", pieces: 24 },
  { name: "Silver", pieces: 300 },
  { name: "Gold", pieces: 1000 },
  { name: "Glade", pieces: 4000 },
] as const;

const highestFirst = [...rings].reverse();

type Ring = (typeof rings)[number];
export type PictureReward = {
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

export function ringProgress(reward: PictureReward) {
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
    <span>${ringProgress(reward)}</span></div>
    <button type="button" class="secondary view-picture-rewards">${appearance === "playful" ? "Sticker book" : appearance === "adventure" ? "View badges" : "View picture rewards"}</button>
  </div>`;
}

export function displayDate(
  finish: Completion,
  options?: Intl.DateTimeFormatOptions,
) {
  const date = finish.finishedAt === null ? null : new Date(finish.finishedAt);
  return date && Number.isFinite(date.getTime())
    ? date.toLocaleDateString(undefined, options)
    : "Date unknown";
}

export function rewardDetails(reward: PictureReward) {
  return `<span class="reward-date">Earned: ${displayDate(reward.sticker)}</span>
    ${reward.ring ? `<span>${reward.ring.name} ring<span class="reward-date"> · ${displayDate(reward.ring.finish)}</span></span>` : ""}
    <span>${ringProgress(reward)}</span>`;
}
