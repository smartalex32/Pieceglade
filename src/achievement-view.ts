import { achievementProgress } from "./achievements";
import { findArtwork } from "./catalogue";
import type { Completion } from "./completions";

type Family = ReturnType<typeof achievementProgress>["families"][number];
const numerals = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

function tierLabel(family: Family, index: number) {
  return `${family.name} ${numerals[index - 1] ?? index}`;
}

const icons: Record<string, [string, string]> = {
  mastery: ["◎", "lilac"],
  lifetime: ["∑", "mint"],
  collector: ["🧩", "butter"],
  explorer: ["🗺", "sky"],
  rotation: ["↻", "blush"],
  traditional: ["✋", "butter"],
  photo: ["📷", "sky"],
  art: ["🎨", "lilac"],
  travel: ["🌍", "mint"],
  persistence: ["☀", "blush"],
  versatility: ["⇄", "sky"],
  best: ["🏆", "butter"],
};

export function mountAchievements(
  section: HTMLElement,
  {
    families,
    newCollectionPictures,
    modeFinishes,
  }: ReturnType<typeof achievementProgress>,
  finishes: readonly Completion[],
) {
  const attemptNumbers = new Map<string, number>();
  const attemptsByPicture = new Map<string, number>();
  for (const { artwork, attemptId } of finishes) {
    const position = (attemptsByPicture.get(artwork) ?? 0) + 1;
    attemptsByPicture.set(artwork, position);
    attemptNumbers.set(attemptId, position);
  }

  const recent = families
    .flatMap((family) =>
      family.tiers.flatMap((tier) =>
        tier.earned ? [{ family, tier, date: tier.earned.date ?? 0 }] : [],
      ),
    )
    .sort((a, b) => b.date - a.date)
    .slice(0, 4);
  const square = (id: string, size = "") =>
    `<span class="achievement-square${size}" data-tint="${icons[id]?.[1] ?? "butter"}" aria-hidden="true">${icons[id]?.[0] ?? "★"}</span>`;

  section.innerHTML = `<section class="achievement-recent" aria-labelledby="achievement-recent">
      <h2 id="achievement-recent">Recently earned</h2>
      ${
        recent.length
          ? `<ul>${recent
              .map(
                ({ family, tier }) =>
                  `<li>${square(family.id)}<strong>${tierLabel(family, tier.index)}</strong><span>${tier.requirement}</span></li>`,
              )
              .join("")}</ul>`
          : "<p>Finish a puzzle to earn your first achievement.</p>"
      }
    </section>
    <h2 id="achievements">All achievements</h2>
    <p>Big goals that grow over time. Separate from stickers. They never go away.</p>
    <div class="achievement-families">${families
      .map((family) => {
        const next = family.tiers.find(({ earned }) => !earned);
        const got = family.tiers.filter(({ earned }) => earned).length;
        const progress = next
          ? `Next: ${next.requirement} · ${next.progress.toLocaleString()} of ${next.target.toLocaleString()}`
          : "All tiers earned";
        const extra =
          family.id === "versatility"
            ? modeFinishes.join(" · ")
            : family.id === "explorer" && newCollectionPictures
              ? `${newCollectionPictures} new to explore in finished collections`
              : "";
        return `<details class="achievement-family${got ? " achievement-earned" : ""}">
        <summary>${square(family.id)}<strong>${family.name}</strong>
          <span class="achievement-pips" role="img" aria-label="${got} of ${family.tiers.length} tiers earned">${family.tiers.map(({ earned }) => `<i${earned ? ' class="got"' : ""}></i>`).join("")}</span>
          <progress aria-hidden="true" value="${next ? next.progress : 1}" max="${next ? next.target : 1}"></progress>
          <span>${progress}</span>${extra ? `<span>${extra}</span>` : ""}</summary>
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
