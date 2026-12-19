import { activeMilliseconds } from "./active-play";
import type { Completion } from "./completions";

export function comparableTime(finish: Completion) {
  const activity = finish.activity;
  if (
    finish.finishedAt === null ||
    !activity?.fullyTimed ||
    !activity.highestHelp
  )
    return;
  const time = activeMilliseconds(activity);
  return time && time > 0 ? time : undefined;
}

type PriorRecord = { time: number; finishedAt: number };

function recordResult(time: number, prior: PriorRecord | undefined) {
  if (!prior) return { improvementMs: undefined, priorFinishedAt: undefined };
  if (time < prior.time)
    return {
      improvementMs: prior.time - time,
      priorFinishedAt: prior.finishedAt,
    };
}

// Pass only the current player's completion history. Results describe the finish
// against earlier finishes and can be recalculated after history changes.
export function completionComparison(
  finish: Completion,
  history: readonly Completion[],
  enabled: boolean,
) {
  if (!enabled || finish.finishedAt === null) return;
  const activeMs = comparableTime(finish);
  if (activeMs === undefined) return;
  const position = history.findIndex(
    ({ attemptId }) => attemptId === finish.attemptId,
  );
  if (position === -1) return;
  let pictureBest: PriorRecord | undefined;
  let comparableBest: PriorRecord | undefined;
  // The completion store preserves commit order even when the device clock moves.
  for (const prior of history.slice(0, position)) {
    if (
      prior.grid !== finish.grid ||
      prior.rules.turning !== finish.rules.turning ||
      prior.activity?.highestHelp !== finish.activity?.highestHelp
    )
      continue;
    const time = comparableTime(prior);
    if (time === undefined || prior.finishedAt === null) continue;
    const record = { time, finishedAt: prior.finishedAt };
    if (!comparableBest || time < comparableBest.time) comparableBest = record;
    if (
      prior.artwork === finish.artwork &&
      (!pictureBest || time < pictureBest.time)
    )
      pictureBest = record;
  }
  return {
    pace: (finish.pieces * 60_000) / activeMs,
    pictureRecord: recordResult(activeMs, pictureBest),
    comparableRecord: recordResult(activeMs, comparableBest),
  };
}
