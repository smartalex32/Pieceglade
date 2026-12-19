import { validSortingAreas, type SortingArea } from "./sorting-areas";
import { defaultSnap, emptyLayout, validAttemptLayout } from "./attempt-layout";
import type { TableAttempt } from "./guest-save";
import {
  applyGroupDelta,
  groupDelta,
  type GroupDelta,
  type Side,
  type Sides,
} from "./history-groups";
import type { GroupRotation, PieceGroup } from "./piece-groups";
import { findGrid, type GridPreset } from "./puzzle-grids";
import {
  createCut,
  hashText,
  pieceBounds,
  seededEngineVersion,
} from "./seeded-cut";

export const attemptHistoryLimit = 200;

type IndexedPiece = readonly [index: number, piece: number];
type TurnDelta = readonly [
  piece: number,
  before: GroupRotation | null,
  after: GroupRotation | null,
];
type AreaChange = readonly [
  index: number,
  before: SortingArea | boolean | null,
  after: SortingArea | boolean | null,
];
type Move = readonly [
  heads: Sides<number>,
  placed: Sides<readonly IndexedPiece[]>,
  groups: GroupDelta,
  turns: readonly TurnDelta[],
  areas?: readonly AreaChange[],
];

export type AttemptHistory = Readonly<{
  version: 1;
  cursor: number;
  moves: readonly Move[];
  digest: number;
}>;

type HistoryBoard = {
  areas?: readonly SortingArea[];
  groups: readonly PieceGroup[];
  turns: readonly (readonly [number, GroupRotation])[];
};

function rules(attempt: TableAttempt) {
  return [
    attempt.id,
    attempt.artwork,
    attempt.engineVersion,
    attempt.grid,
    attempt.engineVersion === seededEngineVersion
      ? [attempt.artworkVersion, attempt.seed]
      : null,
    attempt.layout?.turning ?? false,
  ];
}

export function sameAttemptRules(
  stored: TableAttempt,
  candidate: TableAttempt,
) {
  return JSON.stringify(rules(stored)) === JSON.stringify(rules(candidate));
}

function board(attempt: TableAttempt, grid: GridPreset): HistoryBoard {
  if (attempt.layout)
    return {
      groups: attempt.layout.groups,
      turns: attempt.layout.shelfTurns,
      areas: attempt.layout.areas,
    };
  if (attempt.engineVersion !== seededEngineVersion || !attempt.placed.length)
    return { groups: [], turns: [] };
  const cut = createCut(grid, attempt);
  // Legacy seeded boards have one solved singleton for each placed piece.
  const groups = [...attempt.placed]
    .sort((a, b) => a - b)
    .map((piece): PieceGroup => {
      const { left, top, right, bottom } = pieceBounds(cut, piece);
      return {
        members: [piece],
        position: [
          Math.floor((left + right) / 2),
          Math.floor((top + bottom) / 2),
        ],
        rotation: 0,
        status: "placed",
      };
    });
  return { groups, turns: [] };
}

function fingerprint(value: unknown) {
  return hashText(JSON.stringify(value));
}

function head(
  placed: readonly number[],
  { groups, turns, areas }: HistoryBoard,
) {
  return fingerprint([
    placed,
    groups.map(({ members, position, rotation, status }) => [
      members,
      position,
      rotation,
      status,
    ]),
    turns,
    ...(areas?.length ? [areas] : []),
  ]);
}

function seal(
  attempt: TableAttempt,
  moves: readonly Move[],
  cursor: number,
  current: number,
): AttemptHistory {
  return {
    version: 1,
    moves,
    cursor,
    digest: fingerprint([1, rules(attempt), current, cursor, moves]),
  };
}

function integer(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= max
  );
}

function tuple(value: unknown, length: number): value is unknown[] {
  return Array.isArray(value) && value.length === length;
}

function sortedEntries(
  value: unknown,
  length: number,
  count: number,
  valid: (entry: unknown[]) => boolean,
): boolean {
  if (!Array.isArray(value) || value.length > count) return false;
  let last = -1;
  for (const entry of value) {
    if (
      !tuple(entry, length) ||
      !integer(entry[0], last + 1, count - 1) ||
      !valid(entry)
    )
      return false;
    last = entry[0];
  }
  return true;
}

function validMove(move: unknown, count: number): move is Move {
  if (!tuple(move, 4) && !tuple(move, 5)) return false;
  const [heads, placed, groups, turns, areas] = move;
  if (
    move.length === 5 &&
    !sortedEntries(areas, 3, count, ([, before, after]) =>
      typeof before === "boolean" || typeof after === "boolean"
        ? typeof before === "boolean" &&
          typeof after === "boolean" &&
          before !== after
        : (before !== null || after !== null) &&
          (before === null || validSortingAreas([before], count)) &&
          (after === null || validSortingAreas([after], count)),
    )
  )
    return false;
  const piece = (value: unknown) => integer(value, 0, count - 1);
  const rotation = (value: unknown) => value === null || integer(value, 0, 3);
  if (
    !tuple(heads, 2) ||
    !integer(heads[0], 0, 0xffffffff) ||
    !integer(heads[1], 0, 0xffffffff) ||
    heads[0] === heads[1] ||
    !tuple(placed, 2) ||
    !sortedEntries(placed[0], 2, count, ([, id]) => piece(id)) ||
    !sortedEntries(placed[1], 2, count, ([, id]) => piece(id)) ||
    !tuple(groups, 2) ||
    !sortedEntries(
      turns,
      3,
      count,
      ([, from, to]) => rotation(from) && rotation(to) && from !== to,
    )
  )
    return false;
  const [shapes, members] = groups;
  if (!Array.isArray(shapes) || shapes.length > count * 2) return false;
  function validShape(shape: unknown) {
    if (shape === null) return true;
    if (!tuple(shape, 4)) return false;
    const [id, position, turn, status] = shape;
    return (
      piece(id) &&
      tuple(position, 2) &&
      Number.isSafeInteger(position[0]) &&
      Number.isSafeInteger(position[1]) &&
      integer(turn, 0, 3) &&
      (status === "unplaced" ||
        status === "placed" ||
        status === "locked" ||
        status === "tray")
    );
  }
  const anchors = [new Set<unknown>(), new Set<unknown>()];
  for (const shape of shapes) {
    if (!tuple(shape, 2) || shape.every((side) => side === null)) return false;
    for (const [index, side] of shape.entries()) {
      if (!validShape(side)) return false;
      if (Array.isArray(side)) {
        if (anchors[index].has(side[0])) return false;
        anchors[index].add(side[0]);
      }
    }
  }
  return sortedEntries(
    members,
    3,
    count,
    ([, from, to]) =>
      integer(from, -1, shapes.length - 1) &&
      integer(to, -1, shapes.length - 1) &&
      from !== to &&
      (from === -1 || shapes[from][0] !== null) &&
      (to === -1 || shapes[to][1] !== null),
  );
}

function decode(
  attempt: TableAttempt,
  value: unknown,
  grid: GridPreset,
  current: number,
) {
  if (!value || typeof value !== "object" || Object.keys(value).length !== 4)
    return null;
  const { version, cursor, moves, digest } = value as AttemptHistory;
  if (
    version !== 1 ||
    !Array.isArray(moves) ||
    moves.length < 1 ||
    moves.length > attemptHistoryLimit ||
    !integer(cursor, 0, moves.length)
  )
    return null;
  let previous: number | undefined;
  for (const move of moves) {
    if (
      !validMove(move, grid.count) ||
      (previous !== undefined && move[0][0] !== previous)
    )
      return null;
    previous = move[0][1];
  }
  const atCursor = cursor === 0 ? moves[0][0][0] : moves[cursor - 1][0][1];
  if (
    atCursor !== current ||
    seal(attempt, moves, cursor, current).digest !== digest
  )
    return null;
  return value as AttemptHistory;
}

function validBoard(attempt: TableAttempt, grid: GridPreset) {
  for (const piece of attempt.placed) {
    if (!integer(piece, 0, grid.count - 1)) return false;
  }
  return (
    attempt.placed.length <= grid.count &&
    new Set(attempt.placed).size === attempt.placed.length &&
    (attempt.layout === undefined ||
      (attempt.engineVersion === seededEngineVersion &&
        validAttemptLayout(
          attempt.layout,
          attempt,
          grid,
          attempt.placed,
          attempt.boardHelp?.mode,
        )))
  );
}

/** Inspect optional history after the ordinary snapshot has been validated. */
export function readAttemptHistory(attempt: TableAttempt, value: unknown) {
  if (value === undefined) return null;
  const grid = findGrid(attempt.grid);
  if (!grid || attempt.placed.length >= grid.count) return null;
  return decode(
    attempt,
    value,
    grid,
    head(attempt.placed, board(attempt, grid)),
  );
}

function placedDelta(
  before: readonly number[],
  after: readonly number[],
): Move[1] | null {
  const oldPieces = new Set(before);
  const newPieces = new Set(after);
  const removed: IndexedPiece[] = [];
  const added: IndexedPiece[] = [];
  before.forEach((piece, index) => {
    if (!newPieces.has(piece)) removed.push([index, piece]);
  });
  let offset = 0;
  for (const [index, piece] of after.entries()) {
    if (!oldPieces.has(piece)) {
      added.push([index, piece]);
      continue;
    }
    while (offset < before.length && !newPieces.has(before[offset])) offset++;
    if (before[offset++] !== piece) return null;
  }
  return [removed, added];
}

function turnDelta(before: HistoryBoard, after: HistoryBoard): Move[3] {
  const oldTurns = new Map(before.turns);
  const newTurns = new Map(after.turns);
  const pieces = new Set([...oldTurns.keys(), ...newTurns.keys()]);
  const changes: TurnDelta[] = [];
  for (const piece of Array.from(pieces).sort((a, b) => a - b)) {
    const from = oldTurns.get(piece) ?? null;
    const to = newTurns.get(piece) ?? null;
    if (from !== to) changes.push([piece, from, to]);
  }
  return changes;
}

type RecordResult =
  | { kind: "recorded"; history: AttemptHistory }
  | { kind: "unchanged"; history: AttemptHistory | null }
  | { kind: "sealed" }
  | { kind: "invalid" };

/** Call with the stored board and the successful action's candidate inside the save transaction. */
export function recordAttemptMove(
  stored: TableAttempt,
  candidate: TableAttempt,
  value?: unknown,
): RecordResult {
  const grid = findGrid(stored.grid);
  if (
    !grid ||
    !sameAttemptRules(stored, candidate) ||
    stored.placed.length >= grid.count ||
    (!!stored.layout && !candidate.layout) ||
    !validBoard(stored, grid) ||
    !validBoard(candidate, grid)
  )
    return { kind: "invalid" };

  const placed = placedDelta(stored.placed, candidate.placed);
  if (!placed) return { kind: "invalid" };
  if (candidate.placed.length === grid.count) return { kind: "sealed" };
  const before = board(stored, grid);
  const oldHead = head(stored.placed, before);
  const existing =
    value === undefined ? null : decode(stored, value, grid, oldHead);
  const after = board(candidate, grid);
  const newHead = head(candidate.placed, after);
  const groups = groupDelta(before.groups, after.groups, grid.count);
  const turns = turnDelta(before, after);
  const oldAreas = before.areas ?? [];
  const newAreas = after.areas ?? [];
  const areas: AreaChange[] = [];
  if (oldAreas !== newAreas) {
    for (
      let index = 0;
      index < Math.max(oldAreas.length, newAreas.length);
      index++
    ) {
      const from = oldAreas[index] ?? null;
      const to = newAreas[index] ?? null;
      if (from === to) continue;
      if (
        from &&
        to &&
        JSON.stringify(from.bounds) === JSON.stringify(to.bounds) &&
        from.anchors.length === to.anchors.length &&
        from.anchors.every((anchor, offset) => anchor === to.anchors[offset]) &&
        from.name === to.name &&
        from.band === to.band &&
        from.collapsed !== to.collapsed
      ) {
        areas.push([index, from.collapsed, to.collapsed]);
      } else if (JSON.stringify(from) !== JSON.stringify(to)) {
        areas.push([index, from, to]);
      }
    }
  }
  if (![...placed, ...groups, turns, areas].some((changes) => changes.length))
    return { kind: "unchanged", history: existing };
  if (oldHead === newHead) return { kind: "invalid" };

  const move: Move = areas.length
    ? [[oldHead, newHead], placed, groups, turns, areas]
    : [[oldHead, newHead], placed, groups, turns];
  const moves = existing
    ? existing.moves.slice(
        Math.max(0, existing.cursor - attemptHistoryLimit + 1),
        existing.cursor,
      )
    : [];
  moves.push(move);
  return {
    kind: "recorded",
    history: seal(candidate, moves, moves.length, newHead),
  };
}

function applyPlaced(
  placed: number[],
  removed: readonly IndexedPiece[],
  added: readonly IndexedPiece[],
) {
  if (!removed.length && !added.length) return placed;
  if (removed.some(([index, piece]) => placed[index] !== piece)) return null;
  const omit = new Set(removed.map(([index]) => index));
  const length = placed.length - removed.length + added.length;
  if (added.some(([index]) => index >= length)) return null;
  const result: number[] = [];
  let source = 0;
  let insert = 0;
  for (let index = 0; index < length; index++) {
    if (added[insert]?.[0] === index) result.push(added[insert++][1]);
    else {
      while (omit.has(source)) source++;
      result.push(placed[source++]);
    }
  }
  return result;
}

type SteppedAttempt<T extends TableAttempt> = T extends TableAttempt
  ? Omit<T, "placed" | "layout"> & Pick<TableAttempt, "placed" | "layout">
  : never;

type StepResult<T extends TableAttempt> =
  | { kind: "applied"; attempt: SteppedAttempt<T>; history: AttemptHistory }
  | { kind: "unavailable" }
  | { kind: "invalid" };

/** Apply a step to the current stored board. The caller must also gate on durable completion records. */
export function stepAttemptHistory<T extends TableAttempt>(
  stored: T,
  value: unknown,
  direction: "undo" | "redo",
): StepResult<T>;
export function stepAttemptHistory(
  stored: TableAttempt,
  value: unknown,
  direction: "undo" | "redo",
): StepResult<TableAttempt> {
  const grid = findGrid(stored.grid);
  if (!grid || stored.placed.length >= grid.count || value === undefined)
    return { kind: "unavailable" };
  if (!validBoard(stored, grid)) return { kind: "invalid" };
  const current = board(stored, grid);
  const history = decode(stored, value, grid, head(stored.placed, current));
  if (!history) return { kind: "invalid" };

  const undo = direction === "undo";
  const source: Side = undo ? 1 : 0;
  const target: Side = undo ? 0 : 1;
  const move = history.moves[history.cursor - (undo ? 1 : 0)];
  if (!move) return { kind: "unavailable" };
  const [heads, placement, groupChanges, turns, areaChanges] = move;
  const placed = applyPlaced(
    stored.placed,
    placement[source],
    placement[target],
  );
  const groups = applyGroupDelta(current.groups, groupChanges, source);
  if (!placed || !groups || placed.length >= grid.count)
    return { kind: "invalid" };

  const shelf = new Map(current.turns);
  for (const [piece, before, after] of turns) {
    const from = undo ? after : before;
    const to = undo ? before : after;
    if ((shelf.get(piece) ?? null) !== from) return { kind: "invalid" };
    if (to === null) shelf.delete(piece);
    else shelf.set(piece, to);
  }
  const shelfTurns = turns.length
    ? Array.from(shelf).sort(([a], [b]) => a - b)
    : current.turns;
  const next = { ...stored, placed };
  let areas = current.areas;
  if (areaChanges) {
    const nextAreas: (SortingArea | null)[] = [...(areas ?? [])];
    for (const [index, before, after] of areaChanges) {
      const from = undo ? after : before;
      const to = undo ? before : after;
      if (typeof from === "boolean" && typeof to === "boolean") {
        const area = nextAreas[index];
        if (!area || area.collapsed !== from) return { kind: "invalid" };
        nextAreas[index] = { ...area, collapsed: to };
        continue;
      }
      if (
        typeof to === "boolean" ||
        JSON.stringify(nextAreas[index] ?? null) !== JSON.stringify(from) ||
        index > nextAreas.length
      )
        return { kind: "invalid" };
      nextAreas[index] = to;
    }
    while (nextAreas.at(-1) === null) nextAreas.pop();
    if (nextAreas.some((area) => !area)) return { kind: "invalid" };
    areas = nextAreas.filter((area) => area !== null);
  }
  if (stored.layout) {
    const { areas: _, ...layout } = stored.layout;
    next.layout = {
      ...layout,
      groups,
      shelfTurns,
      ...(areas?.length ? { areas } : {}),
    };
  }
  // Legacy boards stay legacy until the first materialization. Every later
  // step retains that layout and its current snap, including undo across it.
  const nextBoard = stored.layout
    ? { groups, turns: shelfTurns, areas }
    : board(next, grid);
  if (
    head(placed, { groups, turns: shelfTurns, areas }) !== heads[target] ||
    (!stored.layout &&
      (shelfTurns.length || head(placed, nextBoard) !== heads[target])) ||
    !validBoard(next, grid)
  )
    return { kind: "invalid" };

  return {
    kind: "applied",
    attempt: next,
    history: seal(
      next,
      history.moves,
      history.cursor + (undo ? -1 : 1),
      heads[target],
    ),
  };
}
