import type { achievementProgress } from "./achievements";
import type { Completion } from "./completions";
import { readStorageUsage } from "./guest-save";
import { sizeText } from "./offline-collections";

export type JournalPrivacy = {
  player: string | null;
  name: string;
  trackTime: boolean;
  analytics: boolean;
  /** Teen and Grown-up profiles, or a grown-up check already passed here. */
  unlocked: boolean;
  unlock: () => Promise<boolean>;
  save: (
    key: "trackTime" | "performanceAnalytics",
    on: boolean,
  ) => Promise<void>;
};

/** What this player tracks, what is stored for them and how to delete it. */
export function mountJournalPrivacy(
  content: HTMLElement,
  privacy: JournalPrivacy,
  history: readonly Completion[],
  achievements: ReturnType<typeof achievementProgress> | undefined,
) {
  const toggle = (name: string, label: string, help: string, on: boolean) =>
    `<label class="privacy-row puzzle-setting-switch"><span><strong>${label}</strong><small>${help}</small></span><input type="checkbox" role="switch" name="${name}" ${on ? "checked" : ""}></label>`;
  content.innerHTML = `<div class="journal-privacy">
    <section class="journal-surface">
      <div class="privacy-row"><span><strong>Completion history · always on</strong><small>Picture, size, date and help for every finish, kept even when a saved board is cleared.</small></span></div>
      ${toggle("trackTime", "Time tracking", "Active playtime only. Breaks and background time never count.", privacy.trackTime)}
      ${toggle("performanceAnalytics", "Performance analytics", "Records, pace and comparisons between puzzles of the same size, turning and help.", privacy.analytics)}
      <p class="visually-hidden" role="status"></p>
    </section>
      <section class="journal-surface">
        <h2 data-own="Stored for "></h2>
        <p>On this device</p>
        <dl class="privacy-stored"><div><dt>Reading saved data…</dt><dd></dd></div></dl>
      </section>
      <section class="journal-surface">
        <h2>Delete</h2>
        <p>This player only. A grown-up confirms first.</p>
        <button type="button" class="secondary" data-open-storage data-erase="timing">Delete time and activity</button>
        <p>Active times, sessions and pace. Finishes, stickers, achievements, photos and puzzles in progress stay.</p>
        <button type="button" class="secondary" data-open-storage data-erase="journal">Delete Journal…</button>
        <p>Finishes, records, stickers and achievements. Puzzles in progress, photos and settings stay.</p>
      </section>
    <div class="privacy-notes">
      <p class="privacy-note"><strong data-own="’s own statistics, not telemetry."></strong> Everything here is calculated and stored on this device. Pieceglade has no analytics service, crash reporting or account, and no request ever carries activity, photos or profile details.</p>
      <p class="privacy-note"><strong>Profiles aren’t locked.</strong> Anyone using this device can open any profile and its other Journal tabs. This Privacy tab needs a grown-up for Guest, players under Teen and players with no age. Deleting always needs one.</p>
    </div>
  </div>`;
  content.querySelector<HTMLElement>('[data-own^="’s"]')!.textContent =
    `${privacy.name}’s own statistics, not telemetry.`;
  content.querySelector<HTMLElement>('[data-own="Stored for "]')!.textContent =
    `Stored for ${privacy.name}`;

  const status = content.querySelector('[role="status"]')!;
  for (const input of content.querySelectorAll<HTMLInputElement>(
    '[role="switch"]',
  ))
    input.addEventListener("change", async () => {
      input.disabled = true;
      try {
        await privacy.save(
          input.name as "trackTime" | "performanceAnalytics",
          input.checked,
        );
      } catch {
        input.checked = !input.checked;
        input.disabled = false;
        status.classList.remove("visually-hidden");
        status.textContent = "That change couldn’t be saved. Try again.";
      }
    });

  const stored = content.querySelector(".privacy-stored")!;
  void readStorageUsage().then(
    (owners) => {
      const owner = owners.find(({ id }) => id === privacy.player);
      if (!owner || !stored.isConnected) return;
      const sessions = history.reduce(
        (sum, finish) => sum + (finish.activity?.sessions.length ?? 0),
        0,
      );
      const tiers = achievements?.families
        .flatMap((family) => family.tiers)
        .filter(({ earned }) => earned).length;
      const rows: [string, string][] = [
        [
          "Finishes and awards",
          `${history.length} · ${sizeText(owner.journalBytes)}`,
        ],
        ["Finished sessions", `${sessions}`],
        ["Time and activity", sizeText(owner.timingBytes)],
        ...(tiers === undefined
          ? []
          : [["Achievement tiers", `${tiers}`] as [string, string]]),
        [
          "Photo puzzles",
          `${owner.photos.length} · ${sizeText(owner.photos.reduce((sum, photo) => sum + photo.bytes, 0))}`,
        ],
      ];
      stored.innerHTML = rows
        .map(
          ([label, value]) => `<div><dt>${label}</dt><dd>${value}</dd></div>`,
        )
        .join("");
    },
    () => {
      stored.innerHTML =
        "<div><dt>Saved data couldn’t be read.</dt><dd></dd></div>";
    },
  );
}
