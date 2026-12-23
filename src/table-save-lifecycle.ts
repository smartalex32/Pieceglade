import type { AchievementEvidence } from "./achievements";
import type { PlayActivity } from "./active-play";
import type { HistoryDirection } from "./history-controls";
import {
  CompletionError,
  completionHistory,
  isFinished,
  type Completion,
} from "./completions";
import type {
  writeTable,
  resumeTable,
  stepTable,
  loadActiveTable,
  SavedAttempt,
  TableAttempt,
} from "./guest-save";
import {
  ArchiveError,
  PlayRuleError,
  TableConflict,
} from "./table-save-errors";
import { ProfileError } from "./player-roster";
import { PinChanged } from "./household-pin";

export type SavedTableState = Awaited<
  ReturnType<typeof loadActiveTable>
>["state"];

type SaveRequest = {
  next: TableAttempt | null;
  pinRevision?: number;
  resumeId?: string;
  history?: { id: string; direction: HistoryDirection };
  recover?: boolean;
};

type SaveResult = Awaited<ReturnType<typeof writeTable | typeof stepTable>>;

type SaveHooks = {
  prepare(next: TableAttempt | null): {
    next: TableAttempt | null;
    historyActivity?: PlayActivity;
    acceptActivity?: (saved: TableAttempt | null) => void;
    trackingRevision?: number;
    activityWrite?: Promise<boolean>;
  };
  begin(message: string): void;
  saved(result: SaveResult): void;
  failed(): void;
  end(): void;
};

function saveError(error: unknown) {
  if (error instanceof TableConflict) return { kind: "conflict", error };
  if (error instanceof ArchiveError) return { kind: "archive", error };
  if (error instanceof CompletionError) return { kind: "completion", error };
  if (error instanceof PinChanged || error instanceof ProfileError)
    return { kind: "player", error };
  if (error instanceof PlayRuleError) return { kind: "rule", error };
}

export class TableSave {
  currentAttempt: TableAttempt | null = null;
  earlierAttempt: TableAttempt | null = null;
  touched: number | undefined = undefined;
  created: number | undefined = undefined;
  archived: SavedAttempt[] = [];
  archiveDamaged = false;
  completions: Completion[] = [];
  rewardHistory: Completion[] = [];
  achievementEvidence: AchievementEvidence | undefined = undefined;
  completionDamaged = false;
  revision: number | undefined = undefined;
  saving = false;
  historyMoves = { undo: false, redo: false };
  sealedAttemptIds = new Set<string>();
  notice = "";
  hasUnsavedChanges = false;
  private readonly quotaMoves: TableAttempt[] = [];
  private quotaRetry: ReturnType<typeof setTimeout> | undefined;
  needsClear = false;

  constructor(
    private readonly playerId: () => string | null,
    private readonly retry: () => void,
    private readonly storage: {
      stepTable: typeof stepTable;
      resumeTable: typeof resumeTable;
      writeTable: typeof writeTable;
    },
  ) {}

  keepMove(attempt: TableAttempt, saved: false | SaveResult) {
    this.recordMoveResult(saved);
    this.currentAttempt = attempt;
  }

  recordMoveResult(saved: false | SaveResult) {
    this.hasUnsavedChanges = !saved;
  }

  get pendingMove() {
    return this.quotaMoves.at(-1);
  }

  private get label() {
    return this.playerId() !== null ? "puzzle" : "Guest table";
  }

  markActivityConflict() {
    this.revision = undefined;
    this.notice = `The ${this.label} changed in another tab. Reload to reopen the saved table.`;
  }

  newAttemptPolicy() {
    const hadSave = Boolean(
      this.currentAttempt || this.archived.length || this.archiveDamaged,
    );
    const writable = this.revision !== undefined;
    return {
      validateLocalStart: !writable && !hadSave,
      canStart: (saved: false | SaveResult) =>
        Boolean(saved) ||
        !(
          (this.playerId() !== null && writable) ||
          hadSave ||
          this.archiveDamaged ||
          (writable && this.revision === undefined)
        ),
    };
  }

  async beforePlayerSwitch(
    keepingGuest: boolean,
    flushActivity: () => Promise<boolean>,
    write: (attempt: TableAttempt | null) => Promise<false | SaveResult>,
  ) {
    if (!this.hasUnsavedChanges) {
      await flushActivity();
      if (keepingGuest && this.revision === undefined)
        throw new Error(
          "Reload to open the saved Guest table before keeping it.",
        );
      return "ready";
    }
    if (await write(this.pendingMove ?? this.currentAttempt)) return "ready";
    if (this.revision === undefined && !keepingGuest) return "confirm-discard";
    throw new Error(`Save this ${this.label} before switching. ${this.notice}`);
  }

  load(loaded: SavedTableState) {
    this.currentAttempt = loaded.attempt;
    this.touched = loaded.touched;
    this.created = loaded.created;
    this.archived = loaded.archived;
    this.archiveDamaged = loaded.archiveDamaged;
    this.completions = loaded.completions;
    this.rewardHistory = loaded.rewardHistory;
    this.achievementEvidence = loaded.achievements;
    this.completionDamaged = loaded.completionDamaged;
    this.historyMoves = { undo: loaded.undo, redo: loaded.redo };
    this.sealedAttemptIds = new Set(
      loaded.completions.map((row) => row.attemptId),
    );
    this.earlierAttempt = loaded.earlier;
    this.revision = loaded.revision;
    this.needsClear =
      loaded.revision !== undefined && loaded.damaged && !loaded.attempt;
    this.hasUnsavedChanges = false;
    this.resetQuotaRetry();

    this.notice = "";
    if (loaded.damaged) {
      this.notice =
        loaded.revision === undefined
          ? `Pieceglade could not open the saved ${this.label}. You can play in this tab, but changes may not be saved.`
          : loaded.attempt
            ? "The latest save could not be read. The earlier copy has no undo history. Your last move may be missing."
            : `The ${this.playerId() !== null ? "puzzle" : "Guest"} save could not be read. Clear the table before starting a new saved puzzle.`;
    }
  }

  private resetQuotaRetry() {
    this.quotaMoves.length = 0;
    clearTimeout(this.quotaRetry);
    this.quotaRetry = undefined;
  }

  scheduleQuotaRetry() {
    clearTimeout(this.quotaRetry);
    this.quotaRetry = setTimeout(() => {
      this.quotaRetry = undefined;
      this.retry();
    }, 60_000);
  }

  private queueQuotaMove(next: TableAttempt) {
    if (this.quotaMoves.at(-1) !== next) this.quotaMoves.push(next);
    this.notice = `This device is out of space. ${this.quotaMoves.length} unsaved ${this.quotaMoves.length === 1 ? "move" : "moves"} only in this tab. Keep playing. Pieceglade retries every minute.`;
    if (this.quotaRetry === undefined) this.scheduleQuotaRetry();
  }

  async persist(
    { next, pinRevision, resumeId, history, recover = false }: SaveRequest,
    hooks: SaveHooks,
  ) {
    if (this.saving || this.revision === undefined) return false;
    const requested = next;
    const pending = this.quotaMoves.at(-1);
    if (pending) {
      if (recover || resumeId || history || requested?.id !== pending.id)
        return false;
      if (requested !== pending) {
        this.queueQuotaMove(requested);
        return false;
      }
    }
    this.saving = true;

    const prepared = hooks.prepare(next);
    next = prepared.next;
    const { historyActivity, trackingRevision, activityWrite, acceptActivity } =
      prepared;
    if (activityWrite) await activityWrite;
    if (this.revision === undefined) {
      this.saving = false;
      return false;
    }
    const savingFinish = next && !resumeId && isFinished(next);
    const pendingMessage = history
      ? history.direction === "undo"
        ? "Undoing move…"
        : "Redoing move…"
      : savingFinish
        ? "Saving finish…"
        : next || resumeId
          ? // Routine Guest autosave is quiet; named players and recovery speak.
            this.playerId() !== null || recover
            ? `Saving ${this.label}…`
            : ""
          : `Clearing ${this.label}…`;

    hooks.begin(pendingMessage);
    try {
      const saved = history
        ? await this.storage.stepTable(
            this.playerId(),
            this.revision,
            history.id,
            history.direction,
            historyActivity,
            trackingRevision,
          )
        : resumeId
          ? await this.storage.resumeTable(
              this.playerId(),
              this.revision,
              resumeId,
              recover,
            )
          : await this.storage.writeTable(
              this.playerId(),
              this.revision,
              next,
              pinRevision,
              recover,
              trackingRevision,
              this.quotaMoves.slice(0, -1),
            );

      this.revision = saved.revision;
      acceptActivity?.(saved.attempt);
      this.historyMoves = { undo: saved.undo, redo: saved.redo };
      if (history && saved.historyApplied && saved.attempt)
        this.currentAttempt = saved.attempt;
      this.earlierAttempt = saved.earlier;
      this.touched = saved.touched;
      this.created = saved.created;
      if (saved.archived) {
        this.archived = saved.archived;
        this.archiveDamaged = false;
      }
      if (saved.completions) {
        const attempts = this.archived.map(({ attempt }) => attempt);
        if (saved.attempt) attempts.push(saved.attempt);
        if (saved.earlier) attempts.push(saved.earlier);
        this.rewardHistory = completionHistory(
          saved.completions,
          attempts,
          true,
        );
        this.completions = this.rewardHistory.filter((row) => !row.awardOnly);
        this.achievementEvidence =
          saved.achievements ?? this.achievementEvidence;
        this.sealedAttemptIds = new Set(
          this.completions.map((row) => row.attemptId),
        );
        this.completionDamaged = false;
      }
      this.notice =
        history && !saved.historyApplied
          ? "This move is no longer available."
          : "";
      this.hasUnsavedChanges = false;
      this.resetQuotaRetry();
      this.needsClear = false;

      hooks.saved(saved);
      return history && !saved.historyApplied ? false : saved;
    } catch (error) {
      hooks.failed();
      const classified = saveError(error);
      if (
        error instanceof DOMException &&
        error.name === "QuotaExceededError" &&
        requested &&
        requested.id === this.currentAttempt?.id &&
        !recover &&
        !resumeId
      ) {
        this.queueQuotaMove(requested);
      } else if (classified?.kind === "conflict") {
        this.resetQuotaRetry();
        this.markActivityConflict();
      } else if (classified?.kind === "archive") {
        this.resetQuotaRetry();
        this.archiveDamaged = true;
        this.notice = classified.error.message;
      } else if (classified?.kind === "completion") {
        this.completionDamaged = true;
        this.notice = classified.error.message;
      } else if (classified?.kind === "player" || classified?.kind === "rule") {
        this.notice = classified.error.message;
      } else {
        this.notice = history
          ? "Couldn’t save the history change. Your saved table is still available."
          : savingFinish
            ? "Pieceglade couldn’t save the finish. Your previous saved progress is still available."
            : next
              ? `The latest ${this.label} changes are only in this tab. Keep it open to continue.`
              : `The ${this.label} could not be cleared. Your saved progress is still available.`;
      }
      if (this.quotaMoves.length && this.quotaRetry === undefined)
        this.scheduleQuotaRetry();
      return false;
    } finally {
      this.saving = false;
      hooks.end();
    }
  }
}

export async function changePlayer<T>(action: () => Promise<T>) {
  try {
    return await action();
  } catch (error) {
    const classified = saveError(error);
    if (
      classified?.kind === "player" ||
      classified?.kind === "archive" ||
      classified?.kind === "completion"
    )
      throw error;
    if (classified?.kind === "conflict")
      throw new Error(
        "The Guest table changed in another tab. Reload before keeping it.",
      );
    throw new Error("Pieceglade couldn’t save the player change. Try again.");
  }
}
