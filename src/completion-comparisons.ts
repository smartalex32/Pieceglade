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

function recordResult(time: number, priorTime: number) {
  if (time < priorTime)
    return {
      improvementMs: Number.isFinite(priorTime) ? priorTime - time : undefined,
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
  let pictureBest = Infinity;
  let comparableBest = Infinity;
  // The completion store preserves commit order even when the device clock moves.
  for (const prior of history.slice(0, position)) {
    if (
      prior.grid !== finish.grid ||
      prior.rules.turning !== finish.rules.turning ||
      prior.activity?.highestHelp !== finish.activity?.highestHelp
    )
      continue;
    const time = comparableTime(prior);
    if (time === undefined) continue;
    comparableBest = Math.min(comparableBest, time);
    if (prior.artwork === finish.artwork)
      pictureBest = Math.min(pictureBest, time);
  }
  return {
    pace: (finish.pieces * 60_000) / activeMs,
    pictureRecord: recordResult(activeMs, pictureBest),
    comparableRecord: recordResult(activeMs, comparableBest),
  };
}
