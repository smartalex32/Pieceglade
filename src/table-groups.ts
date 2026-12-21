import { gatherWorkspace, navigatorWorkspace } from "./navigator-workspace";
import type { BoardRect } from "./navigator-state";
import {
  areaContains,
  enclosingArea,
  overlap,
  validAreaBounds,
  type SortingArea,
} from "./sorting-areas";
import {
  clampWorkspaceAnchor,
  defaultSnap,
  emptyLayout,
  openingRotation,
  validWorkspaceGroup,
} from "./attempt-layout";
import { isEdge } from "./studio-tools";
import type { TableAttempt } from "./guest-save";
import {
  createGroupOperations,
  isPlaced,
  type GroupPoint,
  type PieceGroup,
  type GroupRotation,
  type SnapStrength,
} from "./piece-groups";
import {
  boardHeight,
  boardWidth,
  units,
  pieceBounds,
  type SeededCut,
  type seededEngineVersion,
} from "./seeded-cut";

export type SeededAttempt = Extract<
  TableAttempt,
  { engineVersion: typeof seededEngineVersion }
>;

export function createTableGroups(
  cut: SeededCut,
  initial: SeededAttempt,
  effectiveSnap?: () => SnapStrength,
  advanced = false,
  returnStagedToTray = false,
  boardSurface = false,
) {
  let attempt = initial;
  const turning = attempt.layout?.turning ?? false;
  let members = new Map<number, PieceGroup>();
  let shelfTurns = new Map<number, GroupRotation>();
  let placed = new Set<number>();
  let areaOwners = new Map<number, SortingArea>();
  let operations: ReturnType<typeof createGroupOperations> | undefined;
  const ops = () => (operations ??= createGroupOperations(cut, turning));

  function touchesBoard(group: PieceGroup) {
    for (const [, [x, y]] of ops().memberPositions(group))
      if (
        x >= 0 &&
        x <= boardWidth * units &&
        y >= 0 &&
        y <= boardHeight * units
      )
        return true;
    return false;
  }

  function update(next: SeededAttempt) {
    const layout = next.layout;
    if (layout && (boardSurface || returnStagedToTray)) {
      const recovered = layout.groups.filter(
        (group) =>
          group.status === "unplaced" &&
          (returnStagedToTray || (boardSurface && !touchesBoard(group))),
      );
      const hadLocks =
        boardSurface &&
        layout.groups.some((group) => group.status === "locked");
      if (
        recovered.length ||
        hadLocks ||
        (boardSurface && layout.areas?.length)
      ) {
        const rank = Math.max(
          -1,
          ...layout.groups
            .filter((group) => group.status === "tray")
            .map((group) => group.position[0]),
        );
        const ranks = new Map(
          recovered.map((group, index) => [group, rank + index + 1]),
        );
        // Old work area groups stay together, even when restored to the tray.
        next = {
          ...next,
          layout: {
            ...layout,
            ...(layout.areas ? { areas: [] } : {}),
            groups: layout.groups.map((group) => {
              const rank = ranks.get(group);
              if (rank !== undefined)
                return { ...group, status: "tray", position: [rank, 0] };
              if (hadLocks && group.status === "locked")
                return { ...group, status: "placed" };
              return group;
            }),
          },
        };
      }
    }
    attempt = next;
    placed = new Set(next.placed);
    members = new Map();
    shelfTurns = new Map(next.layout?.shelfTurns);
    areaOwners = new Map(
      areas().flatMap((area) =>
        area.anchors.map((anchor) => [anchor, area] as const),
      ),
    );
    for (const group of next.layout?.groups ?? []) {
      for (const piece of group.members) members.set(piece, group);
    }
  }
  function areas() {
    return attempt.layout?.areas ?? [];
  }
  update(initial);

  const areaOf = (piece: number) =>
    areaOwners.get(members.get(piece)?.members[0] ?? piece);
  const areaAt = (point: GroupPoint) =>
    areas().find((area) => areaContains(area, point));

  function areaLayout(
    removed: ReadonlySet<number | undefined>,
    retained: ReadonlyMap<PieceGroup, readonly PieceGroup[]> = new Map(),
  ) {
    const current = areas();
    if (!current.length) return {};
    const replacements = new Map<number, readonly PieceGroup[]>();
    for (const [from, to] of retained) {
      const anchor = from.members[0];
      const area = areaOwners.get(anchor);
      if (area)
        replacements.set(
          anchor,
          to.filter((group) => group.status === "unplaced"),
        );
    }
    const touched = new Set(
      [...removed].flatMap((anchor) => {
        const area = anchor === undefined ? undefined : areaOwners.get(anchor);
        return area ? [area] : [];
      }),
    );
    const updated = touched.size
      ? current.map((area) => {
          if (!touched.has(area)) return area;
          const kept = area.anchors.flatMap(
            (anchor) => replacements.get(anchor) ?? [],
          );
          const bounds = navigatorWorkspace(
            cut,
            { positions, staged },
            kept,
          ).reduce(
            (rect, { bounds }) => enclosingArea(rect, bounds),
            area.bounds,
          );
          return {
            ...area,
            bounds,
            anchors: area.anchors.flatMap((anchor) =>
              removed.has(anchor)
                ? (replacements.get(anchor)?.map((group) => group.members[0]) ??
                  [])
                : [anchor],
            ),
          };
        })
      : current;
    if (
      updated.some(
        (area, index) =>
          area !== current[index] &&
          (!validAreaBounds(area.bounds) ||
            updated.some(
              (other) => other !== area && overlap(area.bounds, other.bounds),
            )),
      )
    )
      return null;
    return { areas: updated };
  }

  const onShelf = (piece: number) => {
    const group = members.get(piece);
    return !placed.has(piece) && (!group || group.status === "tray");
  };
  const tray = () =>
    (
      attempt.layout?.groups.filter((group) => group.status === "tray") ?? []
    ).sort((a, b) => a.position[0] - b.position[0]);
  const shelfOrder = () => [
    ...tray().map((group) => group.members[0]),
    ...attempt.order.filter(
      (piece) => !placed.has(piece) && !members.has(piece),
    ),
  ];
  const savedSnap = () =>
    attempt.layout?.snap ??
    defaultSnap({ mode: attempt.boardHelp?.mode ?? cut.grid.mode });
  const snap = effectiveSnap ?? savedSnap;
  const shelfRotation = (piece: number) =>
    turning
      ? (shelfTurns.get(piece) ?? openingRotation(attempt.seed, piece))
      : 0;
  const rotation = (piece: number) =>
    members.get(piece)?.rotation ?? shelfRotation(piece);

  function center(piece: number): GroupPoint {
    const { left, top, right, bottom } = pieceBounds(cut, piece);
    return [Math.floor((left + right) / 2), Math.floor((top + bottom) / 2)];
  }

  function extend() {
    if (attempt.layout) return attempt.layout;
    return {
      ...emptyLayout(turning, savedSnap()),
      groups: [...placed]
        .sort((a, b) => a - b)
        .map((piece) =>
          ops().placeAtCell(
            ops().singleton(piece, center(piece))!,
            piece,
            piece,
          )!,
        ),
    };
  }

  function changeGroup(
    group: PieceGroup,
    moving = members.get(group.members[0]),
    stationary?: PieceGroup,
    stayFiled = false,
  ) {
    const layout = extend();
    const removed = new Set([
      moving?.members[0],
      stationary?.members[0],
      group.members[0],
    ]);
    const groups = [
      ...layout.groups.filter((entry) => !removed.has(entry.members[0])),
      group,
    ].sort((a, b) => a.members[0] - b.members[0]);
    const nextPlaced = !isPlaced(group)
      ? moving && isPlaced(moving)
        ? attempt.placed.filter((piece) => !moving.members.includes(piece))
        : attempt.placed
      : placed.has(group.members[0])
        ? attempt.placed
        : [...attempt.placed, ...group.members];
    const areas = areaLayout(
      removed,
      moving && stayFiled ? new Map([[moving, [group]]]) : undefined,
    );
    if (!areas) return;
    return {
      ...attempt,
      placed: nextPlaced,
      layout: {
        ...layout,
        groups,
        ...areas,
        shelfTurns: layout.shelfTurns.filter(
          ([piece]) => !group.members.includes(piece),
        ),
      },
    };
  }

  // All input methods drop the chosen member at the supplied work position.
  function dropOnWorkArea(piece: number, point: GroupPoint) {
    const existing = placed.has(piece)
      ? placedGroup(piece)
      : members.get(piece);
    if (placed.has(piece) && !advanced) return;
    const source = existing ?? {
      ...ops().singleton(piece, point)!,
      rotation: shelfRotation(piece),
    };
    const moving = ops().move(source, piece, point);
    if (
      !moving ||
      !validWorkspaceGroup(moving) ||
      (boardSurface && !touchesBoard(moving))
    )
      return;
    for (const member of moving.members) {
      for (const neighbour of ops().neighbours(member)) {
        const stationary = members.get(neighbour);
        if (
          stationary?.status !== "unplaced" ||
          stationary === existing ||
          areaOf(neighbour)
        )
          continue;
        const joined = ops().join(
          moving,
          member,
          stationary,
          neighbour,
          snap(),
        );
        if (
          joined &&
          validWorkspaceGroup(joined) &&
          (!boardSurface || touchesBoard(joined))
        ) {
          const next = changeGroup(joined, existing, stationary);
          if (next) return { attempt: next, connected: joined.members.length };
        }
      }
    }
    const next = changeGroup(moving, existing);
    if (next) return { attempt: next, connected: 0 };
  }

  function relocate(moves: ReadonlyMap<PieceGroup, GroupPoint>) {
    if (!moves.size) return;
    const layout = extend();
    const groups = [];
    for (const group of layout.groups) {
      const point = moves.get(group);
      if (!point) groups.push(group);
      else {
        const moved = ops().move(group, group.members[0], point);
        if (!moved || !validWorkspaceGroup(moved)) return;
        groups.push(moved);
      }
    }
    return { ...attempt, layout: { ...layout, groups } };
  }

  function updateUnits(
    changes: ReadonlyMap<PieceGroup, readonly PieceGroup[]>,
    turns = shelfTurns,
    stayFiled: ReadonlyMap<PieceGroup, readonly PieceGroup[]> = new Map(),
  ) {
    if (!changes.size && turns === shelfTurns) return;
    const layout = extend();
    const removed = new Set(
      [...changes.keys()].map((group) => group.members[0]),
    );
    const added = [...changes.values()].flat();
    if (
      added.some(
        (group) => group.status === "unplaced" && !validWorkspaceGroup(group),
      )
    )
      return;
    const nextGroups = [
      ...layout.groups.filter((group) => !removed.has(group.members[0])),
      ...added,
    ].sort((a, b) => a.members[0] - b.members[0]);
    const lifted = new Set(
      added
        .filter((group) => !isPlaced(group))
        .flatMap((group) => group.members),
    );
    const staged = new Set(added.flatMap((group) => group.members));
    const areas = areaLayout(removed, stayFiled);
    if (!areas) return;
    return {
      ...attempt,
      placed: lifted.size
        ? attempt.placed.filter((piece) => !lifted.has(piece))
        : attempt.placed,
      layout: {
        ...layout,
        groups: nextGroups,
        ...areas,
        shelfTurns: [...turns]
          .filter(([piece]) => !staged.has(piece))
          .sort(([a], [b]) => a - b),
      },
    };
  }

  function unitsFor(selected: ReadonlySet<number>) {
    const picked: PieceGroup[] = [];
    const seen = new Set<number>();
    const order = [...shelfOrder(), ...attempt.order];
    for (const piece of order) {
      if (!selected.has(piece) || seen.has(piece)) continue;
      const group =
        members.get(piece) ??
        (placed.has(piece)
          ? placedGroup(piece)
          : {
              ...ops().singleton(piece, center(piece))!,
              rotation: shelfRotation(piece),
            });
      for (const member of group.members) seen.add(member);
      picked.push(group);
    }
    return picked;
  }

  function fileSelection(
    selected: ReadonlySet<number>,
    destination: SortingArea | Pick<SortingArea, "name" | "band">,
    camera: BoardRect,
  ) {
    const existing = "bounds" in destination ? destination : undefined;
    if (
      !existing &&
      (areas().length >= cut.grid.count ||
        areas().some(
          (area) => area.name.toLowerCase() === destination.name.toLowerCase(),
        ))
    )
      return;
    const incoming = unitsFor(selected).filter(
      (group) =>
        group.status !== "locked" &&
        (!existing || areaOf(group.members[0]) !== existing),
    );
    if (!incoming.length) return;
    const entries = navigatorWorkspace(cut, { positions, staged }, incoming);
    const anchors = new Set(incoming.map((group) => group.members[0]));
    const occupied = navigatorWorkspace(cut, { positions, staged }).filter(
      ({ group }) => {
        if (anchors.has(group.members[0])) return false;
        const owner = areaOf(group.members[0]);
        return !owner || owner === existing;
      },
    );
    const reserved = areas()
      .filter((area) => area !== existing)
      .map(({ bounds }) => bounds);
    const origins = existing
      ? [
          existing.bounds,
          { ...existing.bounds, y: existing.bounds.y + existing.bounds.height },
        ]
      : [
          camera,
          ...reserved.map(({ x, y, height }) => ({
            ...camera,
            x,
            y: y + height + 20,
          })),
        ];
    for (const origin of origins) {
      const packed = gatherWorkspace(
        cut,
        [...occupied, ...entries],
        {
          ...camera,
          x: origin.x,
          y: origin.y,
          width: Math.max(camera.width, existing?.bounds.width ?? 0),
        },
        new Set(incoming),
        reserved,
      );
      if (!packed.area || packed.remaining) continue;
      const bounds = packed.area;
      if (existing) {
        const prior = existing.bounds;
        const right = Math.max(prior.x + prior.width, bounds.x + bounds.width);
        const bottom = Math.max(
          prior.y + prior.height,
          bounds.y + bounds.height,
        );
        bounds.x = Math.min(bounds.x, prior.x);
        bounds.y = Math.min(bounds.y, prior.y);
        bounds.width = right - bounds.x;
        bounds.height = bottom - bounds.y;
      }
      if (
        reserved.some(
          (other) =>
            bounds.x < other.x + other.width &&
            bounds.x + bounds.width > other.x &&
            bounds.y < other.y + other.height &&
            bounds.y + bounds.height > other.y,
        )
      )
        continue;
      const changes = new Map(
        incoming.map((group) => [
          group,
          [
            {
              ...group,
              position: packed.moves.get(group)!,
              status: "unplaced" as const,
            },
          ],
        ]),
      );
      const next = updateUnits(changes);
      if (!next) continue;
      const area = {
        ...destination,
        bounds,
        collapsed: existing?.collapsed ?? false,
        anchors: [...(existing?.anchors ?? []), ...anchors],
      };
      const nextAreas = next.layout.areas ?? [];
      return {
        attempt: {
          ...next,
          layout: {
            ...next.layout,
            areas: existing
              ? nextAreas.map((entry, index) =>
                  areas()[index] === existing ? area : entry,
                )
              : [...nextAreas, area],
          },
        },
        area,
        count: incoming.reduce((sum, group) => sum + group.members.length, 0),
      };
    }
  }

  function toggleArea(area: SortingArea) {
    return {
      ...attempt,
      layout: {
        ...extend(),
        areas: areas().map((entry) =>
          entry === area ? { ...entry, collapsed: !entry.collapsed } : entry,
        ),
      },
    };
  }

  function sendToTray(selected: ReadonlySet<number>) {
    const items = unitsFor(selected).filter(
      (group) => group.status !== "locked",
    );
    if (!items.length) return;
    const anchors = new Set(items.map((group) => group.members[0]));
    const changes = new Map<PieceGroup, PieceGroup[]>();
    [
      ...items,
      ...tray().filter((group) => !anchors.has(group.members[0])),
    ].forEach((group, rank) => {
      changes.set(group, [{ ...group, status: "tray", position: [rank, 0] }]);
    });
    return updateUnits(changes);
  }

  function takeOut(piece: number, point?: GroupPoint) {
    const group = members.get(piece);
    if (!group || group.status === "locked" || group.members.length < 2) return;
    const extracted: PieceGroup = {
      members: [piece],
      rotation: group.rotation,
      status: point ? "unplaced" : "tray",
      position: point ?? [Math.min(0, tray()[0]?.position[0] ?? 0) - 1, 0],
    };
    const clusters = ops()
      .split(group, piece)
      .map((cluster) =>
        cluster.status === "unplaced" && !validWorkspaceGroup(cluster)
          ? { ...cluster, position: clampWorkspaceAnchor(cluster.position) }
          : cluster,
      );
    const area = areaOf(piece);
    const kept =
      area && point && areaContains(area, point)
        ? [...clusters, extracted]
        : clusters;
    const next = updateUnits(
      new Map([[group, [...clusters, extracted]]]),
      shelfTurns,
      new Map([[group, kept]]),
    );
    const target = point && areaAt(point);
    if (!next || !target || target === area) return next;
    const transferred = createTableGroups(
      cut,
      next,
      effectiveSnap,
      advanced,
      returnStagedToTray,
      boardSurface,
    );
    const destination = transferred.areas()[areas().indexOf(target)];
    return transferred.fileSelection(
      new Set([piece]),
      destination,
      target.bounds,
    )?.attempt;
  }

  function batchTurn(selected: ReadonlySet<number>, steps: -1 | 1 | 2) {
    if (!turning) return;
    const changes = new Map<PieceGroup, PieceGroup[]>();
    const turns = new Map(shelfTurns);
    for (const group of unitsFor(selected)) {
      const piece = group.members[0];
      const turned = ops().turnAroundCentre(group, steps);
      if (!turned) continue;
      if (members.has(piece)) {
        if (turned.status === "tray" || validWorkspaceGroup(turned))
          changes.set(group, [turned]);
      } else if (turned.rotation === openingRotation(attempt.seed, piece))
        turns.delete(piece);
      else turns.set(piece, turned.rotation);
    }
    return updateUnits(changes, turns, changes);
  }

  function lockSelection(selected: ReadonlySet<number>) {
    const items = unitsFor(selected);
    const locking = items.some((group) => group.status === "placed");
    const changes = new Map<PieceGroup, PieceGroup[]>();
    for (const group of items) {
      if (group.status === (locking ? "placed" : "locked"))
        changes.set(group, [ops().setLocked(group, locking)!]);
    }
    return updateUnits(changes);
  }

  function translated(
    selected: ReadonlySet<number>,
    source: number,
    destination: GroupPoint,
    trayPoints: ReadonlyMap<number, GroupPoint>,
  ) {
    const items = unitsFor(selected);
    const shelf = items.filter((group) => onShelf(group.members[0]));
    const columns = Math.max(1, Math.ceil(Math.sqrt(shelf.length)));
    const onePage = shelf.every((group) => trayPoints.has(group.members[0]));
    const trayPositions = new Map(
      shelf.map((group, index) => [
        group.members[0],
        onePage
          ? trayPoints.get(group.members[0])!
          : ([
              Math.round(
                ((index % columns) * boardWidth * units * 1.6) /
                  cut.grid.columns,
              ),
              Math.round(
                (Math.floor(index / columns) * boardHeight * units * 1.6) /
                  cut.grid.rows,
              ),
            ] as const),
      ]),
    );
    const anchor = items.find((group) => group.members.includes(source));
    if (!anchor) return;
    const start =
      trayPositions.get(anchor.members[0]) ??
      ops().memberPosition(anchor, source)!;
    const changes = new Map<PieceGroup, PieceGroup[]>();
    for (const group of items) {
      if (group.status === "locked") continue;
      const [x, y] = trayPositions.get(group.members[0]) ?? group.position;
      changes.set(group, [
        {
          ...group,
          status: "unplaced",
          position: [
            x + destination[0] - start[0],
            y + destination[1] - start[1],
          ],
        },
      ]);
    }
    return updateUnits(changes);
  }

  function turn(piece: number, steps: -1 | 1 | 2) {
    if (!turning || placed.has(piece)) return;
    const group = members.get(piece);
    if (group?.status === "tray") return batchTurn(new Set([piece]), steps);
    if (group) {
      const turned = ops().turn(group, piece, steps);
      if (turned && validWorkspaceGroup(turned))
        return changeGroup(turned, group, undefined, true);
      return;
    }
    const layout = extend();
    const turns = new Map(shelfTurns);
    const next = ((shelfRotation(piece) + steps + 4) % 4) as GroupRotation;
    if (next === openingRotation(attempt.seed, piece)) turns.delete(piece);
    else turns.set(piece, next);
    return {
      ...attempt,
      layout: { ...layout, shelfTurns: [...turns].sort(([a], [b]) => a - b) },
    };
  }

  function fit(piece: number, target: number | GroupPoint, dragged: boolean) {
    if (placed.has(piece) || rotation(piece)) return;
    const onBoard = typeof target === "number";
    const tolerance = snap();
    const forgivingDrop =
      dragged &&
      (boardSurface || (tolerance === "Gentle" && cut.grid.count <= 48));
    if (onBoard && target !== piece) return;
    // An old tap-to-place attempt stays on its positional save path.
    if (!advanced && !attempt.layout && onBoard) {
      return { ...attempt, placed: [...attempt.placed, piece] };
    }
    if (!advanced && !attempt.layout && !onBoard) {
      const source = ops().singleton(piece, target);
      if (
        !source ||
        !ops().placeBySnap(source, piece, tolerance, forgivingDrop)
      )
        return;
      return { ...attempt, placed: [...attempt.placed, piece] };
    }
    const source = members.get(piece) ?? ops().singleton(piece, center(piece))!;
    if (!onBoard) {
      const moved = ops().move(source, piece, target);
      const fitted =
        moved &&
        ops().placeBySnap(
          moved,
          piece,
          tolerance,
          forgivingDrop && (boardSurface || moved.members.length === 1),
        );
      if (fitted) return changeGroup(fitted);
      return;
    }
    const fitted = ops().placeAtCell(source, piece, target);
    if (fitted) return changeGroup(fitted);
  }

  function placedGroup(piece: number) {
    return (
      members.get(piece) ??
      ops().placeAtCell(ops().singleton(piece, center(piece))!, piece, piece)!
    );
  }

  const frame = attempt.order.filter((piece) =>
    isEdge(piece, cut.grid.columns, cut.grid.rows),
  );
  const frameMembers = new Set(frame);

  function place(piece: number, target: number | GroupPoint, dragged = false) {
    const next = fit(piece, target, dragged);
    if (
      !next ||
      !advanced ||
      boardSurface ||
      !next.layout ||
      frame.every((id) => placed.has(id))
    )
      return next;
    const nextPlaced = new Set(next.placed);
    if (!frame.every((id) => nextPlaced.has(id))) return next;

    // The rim is connected. Whole placed groups touching it stay intact.
    const groups = next.layout.groups.filter(
      (group) =>
        !isPlaced(group) || !group.members.some((id) => frameMembers.has(id)),
    );
    const members = next.layout.groups
      .filter(
        (group) =>
          isPlaced(group) && group.members.some((id) => frameMembers.has(id)),
      )
      .flatMap((group) => group.members)
      .sort((a, b) => a - b);
    groups.push({
      members,
      position: center(members[0]),
      rotation: 0,
      status: "locked",
    });
    groups.sort((a, b) => a.members[0] - b.members[0]);
    return { ...next, layout: { ...next.layout, groups } };
  }

  function lock(piece: number) {
    if (!placed.has(piece)) return;
    const group = placedGroup(piece);
    return changeGroup(ops().setLocked(group, group.status !== "locked")!);
  }

  function dropOnBoard(
    piece: number,
    target: number | GroupPoint,
    dragged = false,
  ) {
    const fitted = place(piece, target, dragged);
    if (fitted) return { attempt: fitted, finalized: true, connected: 0 };
    if (!advanced || placed.has(piece)) return;
    const positioned = dropOnWorkArea(
      piece,
      typeof target === "number" ? center(target) : target,
    );
    if (positioned) return { ...positioned, finalized: false };
  }

  function returnLooseToTray() {
    return sendToTray(
      new Set(
        staged()
          .filter((group) => group.members.length === 1)
          .map((group) => group.members[0]),
      ),
    );
  }

  const positions = (group: PieceGroup) => ops().memberPositions(group);
  const staged = () =>
    attempt.layout?.groups.filter((group) => group.status === "unplaced") ?? [];

  const api = {
    update,
    areas,
    areaOf,
    areaAt,
    fileSelection,
    toggleArea,
    onShelf,
    shelfOrder,
    unitsFor,
    takeOut,
    sendToTray,
    batchTurn,
    lockSelection,
    translated,
    updateUnits,
    rotation,
    center,
    snap,
    turning,
    turn,
    dropOnWorkArea,
    dropOnBoard,
    returnLooseToTray,
    relocate,
    place,
    lock,
    placedGroup,
    frameLocked: () =>
      frame.every((piece) => members.get(piece)?.status === "locked"),
    group: (piece: number) => members.get(piece),
    position: (group: PieceGroup, piece: number) =>
      ops().memberPosition(group, piece)!,
    positions,
    staged,
  };
  return api;
}
