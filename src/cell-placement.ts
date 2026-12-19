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
  return `<details class="cell-placement">
    <summary class="secondary">Explore and place by cell</summary>
    <form aria-label="Place by cell">
      <p class="cell-picture-description" hidden></p>
      <label>Piece <select name="piece" aria-describedby="cell-piece-details" required><option value="">Choose a piece</option></select></label>
      <p id="cell-piece-details" role="status"></p>
      <label>Row <select name="row" required><option value="">Choose a row</option>${options(rows)}</select></label>
      <label>Column <select name="column" required><option value="">Choose a column</option>${options(columns)}</select></label>
      <p class="cell-board-details" role="status"></p>
      ${turning ? '<button class="secondary cell-turn" type="button" aria-disabled="true">Turn piece right</button>' : ""}
      <button class="secondary" type="submit" aria-disabled="true">Place at this cell</button>
      <p class="cell-outcome" role="status"></p>
    </form>
  </details>`;
}

export function bindCellPlacement(
  details: HTMLDetailsElement,
  cut: SeededCut,
  order: readonly number[],
  groups: ReturnType<typeof createTableGroups>,
  placed: () => ReadonlySet<number>,
  artworkDescription: string | undefined,
  place: (piece: number, target: number, outcome: HTMLElement) => void,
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
  const rowPicker = form.querySelector<HTMLSelectElement>('[name="row"]')!;
  const columnPicker =
    form.querySelector<HTMLSelectElement>('[name="column"]')!;
  const turnButton = form.querySelector<HTMLButtonElement>(".cell-turn");
  const submit = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  const pieceDetails = form.querySelector<HTMLElement>("#cell-piece-details")!;
  const boardDetails = form.querySelector<HTMLElement>(".cell-board-details")!;
  const outcome = form.querySelector<HTMLElement>(".cell-outcome")!;
  const position = (piece: number) =>
    `Row ${Math.floor(piece / columns) + 1}, column ${(piece % columns) + 1}`;
  const number = new Map(order.map((piece, index) => [piece, index + 1]));
  const name = (piece: number) => `Piece ${number.get(piece)}`;
  let colours: number[] | undefined;

  function description(piece: number) {
    const colour = workshopOptions.Colour[colours?.[piece] ?? -1]?.label;
    const flats = pieceEdges(cut, piece).flatMap((edge, side) =>
      edge === 0 ? [flatSides[(side + groups.rotation(piece)) % 4]] : [],
    );
    const edge =
      flats.length === 2 ? "corner" : flats.length ? "edge" : "middle";
    return `${colour ? colour + ", " : ""}${edge} piece${flats.length ? ", flat " + flats.join(" and ") : ""}`;
  }

  function neighbours(
    piece: number,
    members: ReadonlySet<number>,
    rotation = 0,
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
        const near = adjacent[(side + 4 - rotation) % 4];
        const label =
          near === undefined
            ? "outside board"
            : members.has(near)
              ? `${name(near)}, ${description(near)}`
              : "empty";
        return `${direction}: ${label}.`;
      })
      .join(" ");
  }

  const optionLabel = (piece: number) =>
    `${name(piece)}, ${description(piece)}`;
  const chosenPiece = () =>
    piecePicker.value === "" ? undefined : Number(piecePicker.value);
  const chosenCell = () =>
    rowPicker.value && columnPicker.value
      ? (Number(rowPicker.value) - 1) * columns + Number(columnPicker.value) - 1
      : undefined;

  function report() {
    if (!details.open) return;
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
      pieceText = `${name(piece)}, ${description(piece)}. ${location}.`;
      if (groups.turning)
        pieceText += ` Turned ${groups.rotation(piece) * 90} degrees.`;
      if (group && group.members.length > 1) {
        pieceText += ` Group of ${group.members.length}. Pieces in group: ${group.members.map(name).join(", ")}.`;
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

  details.addEventListener("toggle", () => {
    if (details.open && piecePicker.options.length === 1) {
      piecePicker.append(
        ...order.map((piece) => new Option(optionLabel(piece), String(piece))),
      );
    }
    report();
  });
  form.addEventListener("change", () => {
    outcome.textContent = "";
    report();
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (submit.getAttribute("aria-disabled") === "true") return;
    const piece = chosenPiece();
    const target = chosenCell();
    if (piece !== undefined && target !== undefined)
      place(piece, target, outcome);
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
    report,
    setColours(values: number[]) {
      colours = values;
      for (const option of Array.from(piecePicker.options).slice(1))
        option.text = optionLabel(Number(option.value));
      report();
    },
  };
}
