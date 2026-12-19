# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo's issue tracker.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.

Edit the "Label in our tracker" column to match whatever vocabulary you actually use.

## Workflow status

For issues you take on, keep one of these workflow labels current alongside any relevant topic labels.

| Label | Apply when |
| --- | --- |
| `in-progress` | The issue is claimed and implementation or required fixes are underway. |
| `in-review` | The implementation is in a PR awaiting review or CI. |
| `waiting-for-validation` | The remaining acceptance work requires physical devices, participants, or other external validation. |
| `blocked` | An open prerequisite or decision prevents further work on this issue. |
| `done` | Acceptance has passed and the issue has closed as completed. |

When claiming a ready issue, assign it and replace `ready-for-agent` with `in-progress` in the same update. Replace the workflow label when the state changes. Keep `ready-for-human` on issues requiring a human and preserve topic labels. Remove `ready-for-agent` from closed issues. Native GitHub dependencies remain the source of truth for prerequisite relationships.
