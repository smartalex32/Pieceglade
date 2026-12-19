import { achievementProgress } from "./achievements";
import { findArtwork } from "./catalogue";
import type { Completion } from "./completions";

type Family = ReturnType<typeof achievementProgress>["families"][number];
const numerals = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

function tierLabel(family: Family, index: number) {
  return `${family.name} ${numerals[index - 1] ?? index}`;
}

export function finishAchievements(
  families: Family[],
  ids: string[],
  limit: number,
) {
  const earned = new Set(ids);
  const results = families
    .flatMap((family) =>
      [...family.tiers]
        .reverse()
        .filter((tier) =>
          earned.has(`${family.id}:${tier.metric}:${tier.target}`),
        )
        .map(({ index }) => ({ index, label: tierLabel(family, index) })),
    )
    .sort((a, b) => b.index - a.index);
  if (!results.length) return "";
  const more = results.length - limit;
  return `<div class="finish-achievements">
    <ul>${results
      .slice(0, limit)
      .map(({ label }) => `<li data-new-reward>${label}</li>`)
      .join("")}</ul>
    <a class="view-achievements" href="#achievements">${more > 0 ? `+${more} more achievement${more === 1 ? "" : "s"}` : "View achievements"}</a>
  </div>`;
}

export function mountAchievements(
  section: HTMLElement,
  {
    families,
    newCollectionPictures,
    modeFinishes,
  }: ReturnType<typeof achievementProgress>,
  finishes: Completion[],
) {
  const attemptNumbers = new Map<string, number>();
  const attemptsByPicture = new Map<string, number>();
  for (const { artwork, attemptId } of finishes) {
    const position = (attemptsByPicture.get(artwork) ?? 0) + 1;
    attemptsByPicture.set(artwork, position);
    attemptNumbers.set(attemptId, position);
  }

  section.innerHTML = `<h2 id="achievements" tabindex="-1">Achievements</h2>
    <div class="achievement-families">${families
      .map((family) => {
        const next = family.tiers.find(({ earned }) => !earned);
        const progress = next
          ? `Next: ${next.requirement} · ${next.progress.toLocaleString()} of ${next.target.toLocaleString()}`
          : "All tiers earned";
        const extra =
          family.id === "versatility"
            ? modeFinishes.join(" · ")
            : family.id === "explorer" && newCollectionPictures
              ? `${newCollectionPictures} new to explore in finished collections`
              : "";
        return `<details class="achievement-family">
        <summary><strong>${family.name}</strong><span>${progress}</span>${extra ? `<span>${extra}</span>` : ""}</summary>
        <ol>${family.tiers
          .map(
            ({ index, requirement, earned }) =>
              `<li><strong>${tierLabel(family, index)}</strong><span>${requirement}</span>
          <span data-evidence>${earned ? "" : `${family.tiers[index - 1].progress.toLocaleString()} of ${family.tiers[index - 1].target.toLocaleString()}`}</span></li>`,
          )
          .join("")}</ol>
      </details>`;
      })
      .join("")}</div>`;
  const nodes = section.querySelectorAll("[data-evidence]");
  families
    .flatMap(({ tiers }) => tiers)
    .forEach(({ earned, metric }, index) => {
      if (!earned) return;
      const date = earned.date === null ? null : new Date(earned.date);
      const dateLabel =
        date && Number.isFinite(date.getTime())
          ? date.toLocaleDateString()
          : "Date unknown";
      const title =
        findArtwork(earned.artwork)?.title ??
        (earned.artwork === "photo-deleted"
          ? "Photo puzzle (deleted)"
          : earned.artwork.startsWith("photo-")
            ? "Photo puzzle"
            : "Unavailable picture");
      const position = attemptNumbers.get(earned.id);
      const source =
        metric === "made"
          ? "Created"
          : position
            ? `Attempt ${position}`
            : "Saved finish";
      nodes[index].textContent = `Earned · ${dateLabel} · ${title} · ${source}`;
    });
}
