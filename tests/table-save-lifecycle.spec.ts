import { expect, test } from "@playwright/test";
import { CompletionError } from "../src/completions";
import {
  type Snapshot,
  type TableAttempt,
  type writeTable,
} from "../src/guest-save";
import { ArchiveError, TableConflict } from "../src/table-save-errors";
import { engineVersion } from "../src/puzzle";
import {
  changePlayer,
  TableSave,
  type SavedTableState,
} from "../src/table-save-lifecycle";

test.beforeEach(({}, info) => {
  test.skip(info.project.name !== "desktop", "Pure Node save transitions");
});

const board: Snapshot = {
  checksum: "fixture",
  id: "dino",
  artwork: "dino-valley-1",
  engineVersion,
  grid: "2x2",
  order: [2, 0, 3, 1],
  placed: [],
};

function loaded(attempt: Snapshot = board): SavedTableState {
  return {
    attempt,
    earlier: null,
    revision: 1,
    touched: undefined,
    created: undefined,
    damaged: false,
    archived: [],
    archiveDamaged: false,
    completions: [],
    rewardHistory: [],
    achievements: undefined,
    completionDamaged: false,
    undo: false,
    redo: false,
  };
}

function fixture(write: typeof writeTable) {
  const notices: string[] = [];
  let historyApplied = true;
  const state = new TableSave(
    () => null,
    () => {},
    {
      writeTable: write,
      async resumeTable() {
        throw new Error("Unexpected resume");
      },
      async stepTable() {
        return {
          ...loaded(),
          revision: 2,
          redo: true,
          archived: undefined,
          completions: undefined,
          newFinish: undefined,
          newAchievementIds: undefined,
          historyApplied,
        };
      },
    },
  );
  state.load(loaded());
  const hooks = {
    prepare: (next: TableAttempt | null) => ({ next }),
    begin: (message: string) => {
      notices.push(message);
      expect(state.saving).toBe(true);
    },
    saved() {},
    failed() {},
    end() {
      expect(state.saving).toBe(false);
    },
  };
  return {
    state,
    hooks,
    notices,
    skipHistory: () => (historyApplied = false),
  };
}

test("a conflicting write retains the move and invalidates the save revision", async () => {
  let writes = 0;
  const { state, hooks } = fixture(async () => {
    ++writes;
    throw new TableConflict();
  });
  const move = { ...board, placed: [0] };
  const result = await state.persist({ next: move }, hooks);
  state.keepMove(move, result);
  expect(result).toBe(false);
  expect(state.currentAttempt).toBe(move);
  expect(state.hasUnsavedChanges).toBe(true);
  expect(state.revision).toBeUndefined();
  expect(state.notice).toBe(
    "The Guest table changed in another tab. Reload to reopen the saved table.",
  );
  await expect(state.persist({ next: move }, hooks)).resolves.toBe(false);
  expect(writes).toBe(1);
  await expect(
    changePlayer(async () => {
      throw new TableConflict();
    }),
  ).rejects.toThrow("Reload before keeping it.");
});

test("archive and finish damage retain the last saved progress", async () => {
  for (const error of [new ArchiveError(), new CompletionError()]) {
    const { state, hooks, notices } = fixture(async () => {
      throw error;
    });
    const finish = { ...board, placed: [0, 1, 2, 3] };
    state.keepMove(finish, await state.persist({ next: finish }, hooks));
    expect(notices).toEqual(["Saving finish…"]);
    expect(state.notice).toBe(error.message);
    expect(state.archiveDamaged).toBe(error instanceof ArchiveError);
    expect(state.completionDamaged).toBe(error instanceof CompletionError);
    expect(state.hasUnsavedChanges).toBe(true);
    expect(state.revision).toBe(1);
    await expect(
      changePlayer(async () => {
        throw error;
      }),
    ).rejects.toBe(error);
  }
});

test("a later save replays queued quota moves before successfully finishing", async () => {
  const writes: (readonly TableAttempt[])[] = [];
  const move = { ...board, placed: [0] };
  const finish = { ...board, placed: [0, 1, 2, 3] };
  const { state, hooks, notices } = fixture(
    async (
      _player,
      _revision,
      next,
      _pin,
      _recover,
      _tracking,
      queued = [],
    ) => {
      writes.push(queued);
      if (writes.length === 1)
        throw new DOMException("Full", "QuotaExceededError");
      return {
        ...loaded({ ...next!, checksum: "fixture" }),
        clearedBoard: undefined,
        revision: 2,
        completions: new Map(),
        newFinish: undefined,
        newAchievementIds: [],
        historyApplied: false,
      };
    },
  );
  try {
    state.keepMove(move, await state.persist({ next: move }, hooks));
    state.keepMove(finish, await state.persist({ next: finish }, hooks));
    expect(state.pendingMove).toBe(finish);
    expect(state.hasUnsavedChanges).toBe(true);
    expect(state.notice).toContain("2 unsaved moves");
    const saved = await state.persist({ next: finish }, hooks);
    expect(saved).toMatchObject({ attempt: finish, revision: 2 });
    expect(writes).toEqual([[], [move]]);
    expect(notices).toEqual(["Saving Guest table…", "Saving finish…"]);
    expect(state.pendingMove).toBeUndefined();
    expect(state.hasUnsavedChanges).toBe(false);
    expect(state.notice).toBe("");
  } finally {
    state.load(loaded());
  }
});

test("undo adopts the stored board only when history was applied", async () => {
  const move = { ...board, placed: [0] };
  const { state, hooks, notices, skipHistory } = fixture(async () => {
    throw new Error("Unexpected write");
  });
  state.load(loaded(move));
  const request = {
    next: null,
    history: { id: board.id, direction: "undo" as const },
  };
  skipHistory();
  await expect(state.persist(request, hooks)).resolves.toBe(false);
  expect(state.currentAttempt).toBe(move);
  expect(state.notice).toBe("This move is no longer available.");
  const applied = fixture(async () => {
    throw new Error("Unexpected write");
  });
  applied.state.load(loaded(move));
  await expect(
    applied.state.persist(request, applied.hooks),
  ).resolves.toMatchObject({
    historyApplied: true,
  });
  expect(applied.state.currentAttempt).toBe(board);
  expect(applied.state.historyMoves).toEqual({ undo: false, redo: true });
  expect(notices).toEqual(["Undoing move…"]);
});

test("a save waits for the activity checkpoint and uses its revision", async () => {
  let resolve!: (saved: boolean) => void;
  const promise = new Promise<boolean>((done) => {
    resolve = done;
  });
  const revisions: number[] = [];
  const { state, hooks, notices } = fixture(async (_player, revision) => {
    revisions.push(revision);
    throw new Error("Unavailable");
  });
  const pending = state.persist(
    { next: board },
    {
      ...hooks,
      prepare: (next) => ({ next, activityWrite: promise }),
    },
  );
  expect(state.saving).toBe(true);
  expect(notices).toEqual([]);
  expect(revisions).toEqual([]);
  state.revision = 2;
  resolve(true);
  await expect(pending).resolves.toBe(false);
  expect(revisions).toEqual([2]);
});

test("a new local attempt cannot replace a saved table after a failed write", () => {
  const { state } = fixture(async () => {
    throw new Error("Unexpected write");
  });
  const existing = state.newAttemptPolicy();
  expect(existing.validateLocalStart).toBe(false);
  expect(existing.canStart(false)).toBe(false);

  state.load({ ...loaded(), attempt: null, revision: undefined });
  const empty = state.newAttemptPolicy();
  expect(empty.validateLocalStart).toBe(true);
  expect(empty.canStart(false)).toBe(true);
  state.archiveDamaged = true;
  expect(empty.canStart(false)).toBe(false);
});

test("switching waits for the current move and confirms discarding only after a conflict", async () => {
  const { state, hooks } = fixture(async () => {
    throw new TableConflict();
  });
  const move = { ...board, placed: [0] };
  state.keepMove(move, false);
  const flush = async () => {
    throw new Error("Unexpected activity checkpoint");
  };
  const write = (next: TableAttempt | null) => {
    expect(next).toBe(move);
    return state.persist({ next }, hooks);
  };
  await expect(state.beforePlayerSwitch(false, flush, write)).resolves.toBe(
    "confirm-discard",
  );
  await expect(state.beforePlayerSwitch(true, flush, write)).rejects.toThrow(
    "Save this Guest table before switching.",
  );
  expect(state.currentAttempt).toBe(move);
});
