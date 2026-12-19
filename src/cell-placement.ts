import { pieceEdges, type SeededCut } from "./seeded-cut";
import type { createTableGroups } from "./table-groups";
import { workshopOptions } from "./workshop-selection";

const directions = ["Above", "Right", "Below", "Left"] as const;
const flatSides = ["top", "right", "bottom", "left"] as const;

export function cellPlacementMarkup(
  rows: number,
  columns: number,
  turning: boolean,
) {
  const options = (count: number) =>
    Array.from({ length: count }, (_, i) => `<option>${i + 1}</option>`).join(
      "",
    );
  return `<section class="cell-placement-region" aria-label="Cell placement"><details class="cell-placement">
    <summary class="secondary">Explore and place by cell</summary>
    <form aria-label="Place by cell">
      <p class="cell-picture-description" hidden></p>
      <label>Piece <select name="piece" required><option value="">Choose a piece</option></select></label>
      <label class="cell-group-members" hidden>Pieces in group <select name="member"></select></label>
      <p id="cell-piece-details"></p>
      <label>Row <select name="row" required><option value="">Choose a row</option>${options(rows)}</select></label>
      <label>Column <select name="column" required><option value="">Choose a column</option>${options(columns)}</select></label>
      <p id="cell-board-details"></p>
      ${turning ? '<button class="secondary cell-turn" type="button" aria-disabled="true">Turn piece right</button>' : ""}
      <button class="secondary" type="submit" aria-disabled="true">Place at this cell</button>
      <p class="cell-outcome"></p>
      <p class="visually-hidden cell-announcement" role="status"></p>
    </form>
  </details></section>`;
}

export function bindCellPlacement(
  details: HTMLDetailsElement,
  cut: SeededCut,
  order: readonly number[],
  groups: ReturnType<typeof createTableGroups>,
  placed: () => ReadonlySet<number>,
  artworkDescription: string | undefined,
  place: (
    piece: number,
    target: number,
    announce: (message: string) => void,
  ) => void,
  turn: (piece: number) => void,
) {
  const { rows, columns } = cut.grid;
  const form = details.querySelector("form")!;
  const picture = form.querySelector<HTMLElement>(".cell-picture-description")!;
  if (artworkDescription) {
    picture.textContent = artworkDescription;
    picture.hidden = false;
  }
  const piecePicker = form.querySelector<HTMLSelectElement>('[name="piece"]')!;
  const memberPicker =
    form.querySelector<HTMLSelectElement>('[name="member"]')!;
  const memberLabel = memberPicker.closest("label")!;
  const rowPicker = form.querySelector<HTMLSelectElement>('[name="row"]')!;
  const columnPicker =
    form.querySelector<HTMLSelectElement>('[name="column"]')!;
  const turnButton = form.querySelector<HTMLButtonElement>(".cell-turn");
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  const pieceDetails = form.querySelector<HTMLElement>("#cell-piece-details")!;
  const boardDetails = form.querySelector<HTMLElement>("#cell-board-details")!;
  const outcome = form.querySelector<HTMLElement>(".cell-outcome")!;
  const announcement = form.querySelector<HTMLElement>(".cell-announcement")!;
  const position = (piece: number) =>
    `Row ${Math.floor(piece / columns) + 1}, column ${(piece % columns) + 1}`;
  const number = new Map(order.map((piece, index) => [piece, index + 1]));
  const name = (piece: number) => `Piece ${number.get(piece)}`;
  let colours: number[] | undefined;

  const colourOf = (piece: number) =>
    workshopOptions.Colour[colours?.[piece] ?? -1]?.label;

  function description(piece: number, includeSides = true) {
    const colour = colourOf(piece);
    const flats = pieceEdges(cut, piece).flatMap((edge, side) =>
      edge === 0 ? [flatSides[(side + groups.rotation(piece)) % 4]] : [],
    );
    const edge =
      flats.length === 2 ? "corner" : flats.length ? "edge" : "middle";
    return `${colour ? colour + ", " : ""}${edge} piece${includeSides && flats.length ? ", flat " + flats.join(" and ") : ""}`;
  }

  function neighbours(
    piece: number,
    members: ReadonlySet<number>,
    rotation?: number,
  ) {
    const col = piece % columns;
    const row = Math.floor(piece / columns);
    const adjacent = [
      row > 0 ? piece - columns : undefined,
      col + 1 < columns ? piece + 1 : undefined,
      row + 1 < rows ? piece + columns : undefined,
      col > 0 ? piece - 1 : undefined,
    ];
    return directions
      .map((direction, side) => {
        const near = adjacent[(side + 4 - (rotation ?? 0)) % 4];
        const label =
          near === undefined
            ? "outside board"
            : members.has(near)
              ? rotation === undefined
                ? ["placed", colourOf(near)].filter(Boolean).join(", ")
                : `${name(near)}, ${description(near, false)}`
              : "empty";
        return `${direction}: ${label}.`;
      })
      .join(" ");
  }

  const optionLabel = (piece: number) =>
    `${name(piece)}, ${description(piece, false)}`;
  const chosenPiece = () =>
    piecePicker.value === ""
      ? undefined
      : Number(memberPicker.value || piecePicker.value);

  let previousUnits = "";
  let previousMembers: readonly number[] = [];

  function updatePickers(refreshUnits: boolean) {
    const selected = chosenPiece();
    if (refreshUnits) {
      const sections = new Map([
        ["Tray", [] as number[]],
        ["Table", [] as number[]],
        ...groups
          .areas()
          .map((area): [string, number[]] => [`Area: ${area.name}`, []]),
        ["Board", [] as number[]],
      ]);
      for (const piece of order) {
        const group = groups.group(piece);
        if (group && group.members[0] !== piece) continue;
        const area = groups.areaOf(piece);
        const location = placed().has(piece)
          ? "Board"
          : area
            ? `Area: ${area.name}`
            : groups.onShelf(piece)
              ? "Tray"
              : "Table";
        sections.get(location)!.push(piece);
      }
      const signature = JSON.stringify([
        !!colours,
        [...sections].map(([location, ids]) => [
          location,
          ids.map((id) => [id, groups.group(id)?.members.length ?? 1]),
        ]),
      ]);
      if (signature !== previousUnits) {
        previousUnits = signature;
        const options = [];
        for (const [location, ids] of sections) {
          if (!ids.length) continue;
          const optgroup = document.createElement("optgroup");
          optgroup.label = location;
          for (const id of ids) {
            const count = groups.group(id)?.members.length ?? 1;
            optgroup.append(
              new Option(
                count > 1
                  ? `Group of ${count}, starting with ${optionLabel(id)}`
                  : optionLabel(id),
                String(id),
              ),
            );
          }
          options.push(optgroup);
        }
        piecePicker.replaceChildren(
          new Option("Choose a piece or group", ""),
          ...options,
        );
        if (selected !== undefined)
          piecePicker.value = String(
            groups.group(selected)?.members[0] ?? selected,
          );
      }
    }
    const members =
      piecePicker.value === ""
        ? []
        : (groups.group(Number(piecePicker.value))?.members ?? []);
    const groupMembers = members.length > 1 ? members : [];
    memberLabel.hidden = !groupMembers.length;
    if (
      groupMembers.length !== previousMembers.length ||
      groupMembers.some((id, index) => id !== previousMembers[index])
    ) {
      previousMembers = groupMembers;
      memberPicker.replaceChildren(
        ...groupMembers.map((id) => new Option(optionLabel(id), String(id))),
      );
      if (selected !== undefined && groupMembers.includes(selected))
        memberPicker.value = String(selected);
    } else if (groupMembers.length && memberPicker.selectedIndex < 0) {
      memberPicker.selectedIndex = 0;
    }
  }
  const chosenCell = () =>
    rowPicker.value && columnPicker.value
      ? (Number(rowPicker.value) - 1) * columns + Number(columnPicker.value) - 1
      : undefined;

  function report(refreshUnits = true) {
    if (!details.open) return;
    updatePickers(refreshUnits);
    const piece = chosenPiece();
    const target = chosenCell();
    const canUsePiece =
      piece !== undefined && !placed().has(piece) && !!colours;
    submit.setAttribute(
      "aria-disabled",
      String(!canUsePiece || target === undefined),
    );
    turnButton?.setAttribute("aria-disabled", String(!canUsePiece));
    let pieceText = "";
    if (piece !== undefined) {
      const group = groups.group(piece);
      const onBoard = placed().has(piece);
      const area = groups.areaOf(piece);
      const location = onBoard
        ? `Placed at ${position(piece).toLowerCase()}`
        : area
          ? `In ${area.name}`
          : groups.onShelf(piece)
            ? "In the tray"
            : "On the table";
      pieceText = `${name(piece)} of ${cut.grid.count}, ${description(piece)}. ${location}.`;
      if (groups.turning)
        pieceText += ` Turned ${groups.rotation(piece) * 90} degrees.`;
      if (group && group.members.length > 1) {
        pieceText += ` Group of ${group.members.length}.`;
      }
      if (onBoard) pieceText += " " + neighbours(piece, placed());
      else if (group && group.members.length > 1)
        pieceText +=
          " " + neighbours(piece, new Set(group.members), group.rotation);
    }
    if (pieceDetails.textContent !== pieceText)
      pieceDetails.textContent = pieceText;
    const boardText =
      target === undefined
        ? ""
        : `${position(target)}: ${placed().has(target) ? `placed, ${description(target)}` : "empty"}. ${neighbours(target, placed())}`;
    if (boardDetails.textContent !== boardText)
      boardDetails.textContent = boardText;
  }

  details.addEventListener("toggle", () => report());
  form.addEventListener("change", (event) => {
    if (event.target === piecePicker) memberPicker.selectedIndex = -1;
    outcome.textContent = "";
    report(false);
    announcement.textContent =
      event.target === piecePicker || event.target === memberPicker
        ? pieceDetails.textContent
        : boardDetails.textContent;
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (submit.getAttribute("aria-disabled") === "true") return;
    const piece = chosenPiece();
    const target = chosenCell();
    if (piece !== undefined && target !== undefined) {
      announcement.textContent = "";
      place(piece, target, (message) => {
        outcome.textContent = message;
        announcement.textContent = message;
      });
    }
  });
  turnButton?.addEventListener("click", () => {
    const piece = chosenPiece();
    if (
      piece !== undefined &&
      turnButton.getAttribute("aria-disabled") === "false"
    )
      turn(piece);
  });
  return {
    report(keepOutcome: boolean) {
      if (!keepOutcome) {
        outcome.textContent = "";
        announcement.textContent = "";
      }
      report();
    },
    announcePiece() {
      announcement.textContent = pieceDetails.textContent;
    },
    setColours(values: number[]) {
      colours = values;
      report();
      for (const option of Array.from(memberPicker.options))
        option.text = optionLabel(Number(option.value));
    },
  };
}
