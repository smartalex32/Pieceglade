import type { LiveHelp } from "./play-rules";

const minute = 60_000;
const tiers = ["Unassisted", "Light", "Assisted"] as const;

export type HelpTier = (typeof tiers)[number];

type Session = {
  startedAt: number;
  activeMs: number;
  days: Record<string, number>;
};

export type PlayActivity = {
  sessions: Session[];
  fullyTimed: boolean;
  highestHelp?: HelpTier;
};

function helpTier(
  help: Pick<LiveHelp, "snap" | "ghost" | "outlines">,
  hint: boolean,
) {
  if (hint || help.snap === "Gentle" || help.ghost === "Clear") return 2;
  return help.outlines || help.ghost === "Faint" ? 1 : 0;
}

function recordInterval(session: Session, start: number, end: number) {
  session.activeMs += end - start;
  while (start < end) {
    const date = new Date(start);
    const year = date.getFullYear();
    const month = date.getMonth();
    const day = date.getDate();
    const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const next = Math.min(end, new Date(year, month, day + 1).getTime());
    session.days[key] = (session.days[key] ?? 0) + next - start;
    start = next;
  }
}

export function activePlay(tracking: boolean) {
  const sessions: Session[] = [];
  let session: Session | undefined;
  let highest = -1;
  let lastInput: number | undefined;
  let backgroundSince: number | undefined;
  let available = true;
  let fullyTimed = true;
  let countedThrough = -Infinity;
  let activeUntil = -Infinity;

  function closeSession() {
    session = undefined;
    lastInput = undefined;
    activeUntil = -Infinity;
  }

  function advance(at: number) {
    at = Math.max(at, countedThrough);
    const end = Math.min(at, activeUntil);
    if (available && tracking && session && end > countedThrough)
      recordInterval(session, countedThrough, end);
    countedThrough = at;
    if (
      (lastInput !== undefined && at - lastInput >= 30 * minute) ||
      (backgroundSince !== undefined && at - backgroundSince > 15 * minute)
    )
      closeSession();
    return at;
  }

  return {
    input(
      at: number,
      help: Pick<LiveHelp, "snap" | "ghost" | "outlines">,
      options: { studyingReference?: boolean; hint?: boolean } = {},
    ) {
      at = advance(at);
      if (!available) return;
      lastInput = at;
      highest = Math.max(highest, helpTier(help, options.hint === true));
      if (!tracking) {
        fullyTimed = false;
        return;
      }
      if (!session) {
        session = { startedAt: at, activeMs: 0, days: {} };
        sessions.push(session);
      }
      activeUntil = at + (options.studyingReference ? 3 * minute : minute);
    },
    pause(at: number, background = false) {
      at = advance(at);
      available = false;
      activeUntil = -Infinity;
      if (background) backgroundSince ??= at;
    },
    resume(at: number) {
      advance(at);
      backgroundSince = undefined;
      available = true;
    },
    setTracking(at: number, enabled: boolean) {
      advance(at);
      if (tracking === enabled) return;
      if (!enabled && lastInput !== undefined) fullyTimed = false;
      tracking = enabled;
      activeUntil = -Infinity;
    },
    end(at: number) {
      advance(at);
      closeSession();
    },
    snapshot(at: number): PlayActivity {
      advance(at);
      return {
        sessions: sessions.map((value) => ({
          ...value,
          days: { ...value.days },
        })),
        fullyTimed,
        highestHelp: tiers[highest],
      };
    },
  };
}
