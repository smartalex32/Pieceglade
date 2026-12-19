import type { LiveHelp } from "./play-rules";

const minute = 60_000;
const tiers = ["Unassisted", "Light", "Assisted"] as const;

const aids = [
  "Outlines",
  "Faint ghost",
  "Clear ghost",
  "Gentle snap",
  "Hint",
] as const;
export type Aid = (typeof aids)[number];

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
  aids?: Aid[];
};

function helpTier(help: Pick<LiveHelp, "snap" | "ghost" | "outlines">) {
  if (help.snap === "Gentle" || help.ghost === "Clear") return 2;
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

export function activeMilliseconds(activity: PlayActivity | undefined) {
  return activity?.sessions.length
    ? activity.sessions.reduce((sum, session) => sum + session.activeMs, 0)
    : undefined;
}

export function activeTimeLabel(duration: number) {
  const seconds = Math.floor(duration / 1000);
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} m`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} m`;
}

export function activeCalendarDays(activity: PlayActivity) {
  const days = activity.sessions
    .flatMap(({ days, startedAt }) => {
      const recorded = Object.keys(days);
      if (recorded.length) return recorded;
      const date = new Date(startedAt);
      if (!Number.isFinite(date.getTime())) return [];
      return [
        `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
      ];
    })
    .sort();
  if (!days.length) return;
  const elapsed = Date.parse(days.at(-1)!) - Date.parse(days[0]);
  return Math.round(elapsed / 86_400_000) + 1;
}

export function readPlayActivity(value: unknown): PlayActivity | undefined {
  if (!value || typeof value !== "object") return;
  const activity = value as PlayActivity;
  if (
    typeof activity.fullyTimed !== "boolean" ||
    (activity.highestHelp !== undefined &&
      !tiers.includes(activity.highestHelp)) ||
    (activity.aids !== undefined &&
      (!Array.isArray(activity.aids) ||
        activity.aids.some((aid) => !aids.includes(aid)))) ||
    !Array.isArray(activity.sessions)
  )
    return;
  for (const session of activity.sessions) {
    if (
      !session ||
      !Number.isSafeInteger(session.startedAt) ||
      session.startedAt < 0 ||
      !Number.isSafeInteger(session.activeMs) ||
      session.activeMs < 0 ||
      !session.days ||
      Object.getPrototypeOf(session.days) !== Object.prototype
    )
      return;
    let total = 0;
    for (const [key, duration] of Object.entries(session.days)) {
      if (
        !/^\d{4,}-\d{2}-\d{2}$/.test(key) ||
        !Number.isSafeInteger(duration) ||
        duration <= 0
      )
        return;
      total += duration;
    }
    if (total !== session.activeMs) return;
  }
  return activity;
}

export function activePlay(
  tracking: boolean,
  prior?: PlayActivity,
  legacy = false,
) {
  const sessions = prior?.sessions.slice() ?? [];
  let session: Session | undefined;
  let highest = prior?.highestHelp ? tiers.indexOf(prior.highestHelp) : -1;
  const usedAids = new Set(prior?.aids);
  let lastInput: number | undefined;
  let backgroundSince: number | undefined;
  let available = true;
  let fullyTimed = prior?.fullyTimed ?? !legacy;
  let breakMs = 0;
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
    if (available && end > countedThrough) {
      breakMs += end - countedThrough;
      if (tracking && session) recordInterval(session, countedThrough, end);
    }
    countedThrough = at;
    if (
      (lastInput !== undefined && at - lastInput >= 30 * minute) ||
      (backgroundSince !== undefined && at - backgroundSince > 15 * minute)
    )
      closeSession();
    return at;
  }

  function showAid(help: Pick<LiveHelp, "ghost" | "outlines">) {
    highest = Math.max(highest, helpTier({ ...help, snap: "Normal" }));
    if (help.outlines) usedAids.add("Outlines");
    if (help.ghost === "Faint") usedAids.add("Faint ghost");
    if (help.ghost === "Clear") usedAids.add("Clear ghost");
  }

  return {
    showAid,
    input(
      at: number,
      help: Pick<LiveHelp, "snap" | "ghost" | "outlines"> | undefined,
      options: { studyingReference?: boolean; hint?: boolean } = {},
    ) {
      at = advance(at);
      if (!available) return;
      lastInput = at;
      highest = Math.max(highest, options.hint ? 2 : help ? helpTier(help) : 0);
      if (help) showAid(help);
      if (help?.snap === "Gentle") usedAids.add("Gentle snap");
      if (options.hint) usedAids.add("Hint");
      if (!tracking) fullyTimed = false;
      if (tracking && !session) {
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
    reconcileTiming(
      at: number,
      saved: PlayActivity | undefined,
      enabled: boolean,
    ) {
      advance(at);
      if (
        sessions.length !== (saved?.sessions.length ?? 0) ||
        sessions.some(
          (value, index) => value.activeMs !== saved?.sessions[index]?.activeMs,
        )
      )
        fullyTimed = false;
      if (saved?.fullyTimed === false) fullyTimed = false;
      sessions.splice(0, sessions.length, ...(saved?.sessions ?? []));
      tracking = enabled;
      closeSession();
    },
    end(at: number) {
      advance(at);
      closeSession();
    },
    shiftClock(offset: number) {
      countedThrough += offset;
      activeUntil += offset;
      if (lastInput !== undefined) lastInput += offset;
      if (backgroundSince !== undefined) backgroundSince += offset;
    },
    minutesUntilBreak(at: number, minutes: number) {
      advance(at);
      return minutes - breakMs / minute;
    },
    resetBreak() {
      breakMs = 0;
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
        ...(usedAids.size && { aids: aids.filter((aid) => usedAids.has(aid)) }),
      };
    },
  };
}
