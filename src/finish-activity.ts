import {
  activeCalendarDays,
  activeMilliseconds,
  activeTimeLabel,
} from "./active-play";
import { completionComparison } from "./completion-comparisons";
import type { Completion } from "./completions";
import { findGrid } from "./puzzle-grids";
import { gridLabel } from "./puzzle-setup";

const paceLabel = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
const recordDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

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
    ["Picture record", "This picture", comparison?.pictureRecord],
    ["Comparable record", "Any picture", comparison?.comparableRecord],
  ] as const;
  const grid = findGrid(finish.grid)!;
  const rules = `${finish.pieces.toLocaleString("en")} pieces · ${gridLabel(grid)} · Turning ${finish.rules.turning ? "on" : "off"} · ${activity?.highestHelp}`;
  return `<dl class="finish-activity">
    ${details.map(([label, value]) => (value ? `<div><dt>${label}</dt><dd>${value}</dd></div>` : "")).join("")}
    ${records
      .map(([label, scope, result]) => {
        if (!result) return "";
        const { improvementMs, priorFinishedAt } = result;
        const prior =
          priorFinishedAt === undefined ? undefined : new Date(priorFinishedAt);
        const date =
          prior && Number.isFinite(prior.getTime())
            ? ` than ${recordDate.format(prior)}`
            : "";
        const improvement =
          improvementMs === undefined
            ? "First record"
            : `${improvementMs < 1000 ? "Less than 1 s" : activeTimeLabel(improvementMs)} faster${date}`;
        return `<div class="finish-record"><dt>${label}</dt><dd>
          ${improvement}<small>${scope} · ${rules}</small>
        </dd></div>`;
      })
      .join("")}
  </dl>`;
}
