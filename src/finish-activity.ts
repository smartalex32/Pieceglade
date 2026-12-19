import {
  activeCalendarDays,
  activeMilliseconds,
  activeTimeLabel,
} from "./active-play";
import { completionComparison } from "./completion-comparisons";
import type { Completion } from "./completions";

const paceLabel = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const minutesLabel = new Intl.NumberFormat("en", { maximumFractionDigits: 2 });

export function finishActivity(
  finish: Completion,
  history: readonly Completion[],
  analytics: boolean,
  attemptNumber: number | undefined,
) {
  const activity = finish.activity;
  const duration = activeMilliseconds(activity);
  const days = activity && activeCalendarDays(activity);
  const timing =
    activity?.fullyTimed === false
      ? duration === undefined
        ? "Not fully timed"
        : `${activeTimeLabel(duration)} · not fully timed`
      : duration === undefined
        ? ""
        : activeTimeLabel(duration);
  const comparison = completionComparison(finish, history, analytics);
  const details = [
    ["Active time", timing],
    [
      activity?.fullyTimed ? "Elapsed" : "Recorded elapsed",
      days ? `${days} calendar ${days === 1 ? "day" : "days"}` : "",
    ],
    [
      activity?.fullyTimed ? "Sessions" : "Recorded sessions",
      activity?.sessions.length.toString(),
    ],
    ["Pace", comparison && `${paceLabel.format(comparison.pace)} pieces / min`],
    ["Turning", finish.rules.turning ? "On" : "Off"],
    [
      "Help",
      activity?.highestHelp &&
        [activity.highestHelp, ...(activity.aids ?? [])].join(" · "),
    ],
    ["Attempt", attemptNumber?.toString()],
  ];
  const records = [
    ["Picture record", comparison?.pictureRecord],
    ["Comparable record", comparison?.comparableRecord],
  ] as const;
  return `<dl class="finish-activity">
    ${details.map(([label, value]) => (value ? `<div><dt>${label}</dt><dd>${value}</dd></div>` : "")).join("")}
    ${records
      .map(([label, result]) => {
        if (!result) return "";
        const minutes =
          result.improvementMs === undefined
            ? undefined
            : result.improvementMs / 60_000;
        const improvement =
          minutes === undefined
            ? "First record"
            : minutes < 0.01
              ? "Less than 0.01 min faster"
              : `${minutesLabel.format(minutes)} min faster`;
        return `<div><dt>${label}</dt><dd>${improvement}</dd></div>`;
      })
      .join("")}
  </dl>`;
}
