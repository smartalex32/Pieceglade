export class ArchiveError extends Error {
  constructor() {
    super(
      "The saved attempt archive could not be read. Its data is still on this device.",
    );
  }
}

export class TableConflict extends Error {}

export class PlayRuleError extends Error {
  constructor(reasons: readonly string[]) {
    super(
      `Choose new puzzle settings. ${[
        reasons.includes("piece-limit") &&
          "This size is above the current piece limit.",
        reasons.includes("turning-forbidden") &&
          "Turning is off for new puzzles.",
        reasons.includes("unknown-grid") && "This puzzle size is unavailable.",
      ]
        .filter(Boolean)
        .join(" ")}`,
    );
  }
}
