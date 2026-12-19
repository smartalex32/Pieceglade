import { scanPicker } from "./scan-picker";
import { pieceEdges, type SeededCut } from "./seeded-cut";
import type { createTableGroups } from "./table-groups";
import { workshopOptions, workshopShapes } from "./workshop-selection";

const directions = ["Above", "Right", "Below", "Left"] as const;
export const scanLauncher =
  '<button type="button" class="secondary scan-launcher" disabled>Scan pieces</button>';

const flatSides = ["top", "right", "bottom", "left"] as const;

export function cellPlacementMarkup(
  rows: number,
  columns: number,
  turning: boolean,
  launcherInRegion: boolean,
) {
  const options = (count: number) =>
    Array.from({ length: count }, (_, i) => `<option>${i + 1}</option>`).join(
      "",
    );
  return `<section class="cell-placement-region" aria-label="Cell placement">${launcherInRegion ? scanLauncher : ""}<details class="cell-placement">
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
      <p class="cell-outcome" tabindex="-1"></p>
      <p class="visually-hidden cell-announcement" role="status"></p>
    </form>
  </details>
    <dialog class="scan-dialog" aria-labelledby="scan-title">
      <h2 id="scan-title">Scan pieces</h2>
      <h3 id="scan-heading" tabindex="-1">Choose a region</h3>
      <div class="scan-options"></div>
      <div class="scan-footer">
        <button type="button" class="secondary scan-back">Back</button>
        <button type="button" class="secondary scan-cancel">Cancel</button>
      </div>
    </dialog></section>`;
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
    announce: (message?: string) => void,
  ) => void,
  turn: (piece: number) => void | Promise<void>,
  scan: {
    launcher: HTMLButtonElement;
    toolbar: () => void;
    canAct: () => boolean;
    select: (piece: number) => void;
    area?: {
      pieces: (piece: number) => ReadonlySet<number>;
      open: (pieces: ReadonlySet<number>) => void;
    };
  },
) {
  const { rows, columns } = cut.grid;
  const form = details.querySelector("form")!;
  const dialog =
    details.parentElement!.querySelector<HTMLDialogElement>(".scan-dialog")!;
  const footer = dialog.querySelector(".scan-footer")!;
  const toolbar = () => {
    closeScan();
    scan.toolbar();
  };
  let scanStage: "picker" | "actions" | "place" | "board" = "picker";
  let scanSession = 0;
  let scanPiece: number | undefined;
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
  const pieceNumber = (piece: number) => number.get(piece)!;
  const name = (piece: number) => `Piece ${pieceNumber(piece)}`;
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
  function unitLabel(piece: number) {
    const count = groups.group(piece)?.members.length ?? 1;
    return count > 1
      ? `Group of ${count}, starting with ${optionLabel(piece)}`
      : optionLabel(piece);
  }
  const chosenPiece = () =>
    dialog.open
      ? scanPiece
      : piecePicker.value === ""
        ? undefined
        : Number(memberPicker.value || piecePicker.value);

  let previousUnits = "";
  let previousMembers: readonly number[] = [];

  function pieceLocation(piece: number) {
    if (placed().has(piece)) return "Board";
    const area = groups.areaOf(piece);
    return area
      ? `Area: ${area.name}`
      : groups.onShelf(piece)
        ? "Tray"
        : "Table";
  }

  function locations() {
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
      sections.get(pieceLocation(piece))!.push(piece);
    }
    return sections;
  }

  function updatePickers(refreshUnits: boolean) {
    const selected = chosenPiece();
    if (refreshUnits) {
      const sections = locations();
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
          for (const id of ids)
            optgroup.append(new Option(unitLabel(id), String(id)));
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
    if (!details.open && !dialog.open) return;
    if (!dialog.open) updatePickers(refreshUnits);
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
    if (dialog.open) {
      const cells = scanStage === "place" || scanStage === "board";
      dialog.dataset.stage = scanStage;
      rowPicker.closest("label")!.hidden = !cells;
      columnPicker.closest("label")!.hidden = !cells || !rowPicker.value;
      submit.hidden =
        scanStage !== "place" ||
        target === undefined ||
        (piece !== undefined && placed().has(piece));
    }
  }

  function resetCell() {
    rowPicker.value = columnPicker.value = "";
    boardDetails.textContent =
      outcome.textContent =
      announcement.textContent =
        "";
  }

  function closeScan() {
    dialog.close();
    restoreForm();
  }

  let exploreCell: [string, string];
  function restoreForm() {
    if (form.parentElement !== dialog || dialog.open) return;
    scanSession++;
    details.append(form);
    piecePicker.disabled = false;
    [rowPicker.value, columnPicker.value] = exploreCell;
    rowPicker.closest("label")!.hidden =
      columnPicker.closest("label")!.hidden =
      submit.hidden =
        false;
    outcome.textContent = announcement.textContent = "";
    report();
    scan.launcher.focus();
  }

  function say(message: string) {
    outcome.textContent = announcement.textContent = message;
  }

  function canAct() {
    if (scan.canAct()) return true;
    say("Try again after the current move saves.");
    return false;
  }

  function actions(back: () => void) {
    scanStage = "actions";
    const piece = chosenPiece()!;
    const movable = !placed().has(piece);
    const before = pieceLocation(piece);
    const destination = movable ? scan.area?.pieces(piece) : undefined;
    report(false);
    picker.show(
      "Piece actions",
      [
        ...(movable
          ? [
              {
                label: "Place at…",
                choose: () => {
                  scanStage = "place";
                  resetCell();
                  picker.show("Choose a board cell", [], () => {
                    actions(
                      pieceLocation(piece) === before ? back : picker.regions,
                    );
                  });
                  report(false);
                },
              },
            ]
          : []),
        ...(turnButton && movable
          ? [
              {
                label: "Turn piece right",
                choose: () => {
                  if (canAct()) turnButton.click();
                },
              },
            ]
          : []),
        ...(destination
          ? [
              {
                label:
                  destination.size > 1
                    ? `To area… (${destination.size} pieces)`
                    : "To area…",
                choose: () => {
                  if (!canAct()) return;
                  closeScan();
                  scan.area?.open(destination);
                },
              },
            ]
          : []),
        {
          label: scan.area ? "Add to selection" : "Select piece",
          choose: () => {
            if (!canAct()) return;
            scan.select(piece);
            if (scan.area) actions(back);
            say("Piece selected.");
          },
        },
      ],
      () => {
        scanStage = "picker";
        resetCell();
        report(false);
        back();
      },
    );
  }

  const picker = scanPicker(
    dialog,
    locations,
    pieceNumber,
    unitLabel,
    (piece) => {
      const edge = workshopOptions.Edge[workshopShapes(cut, piece).Edge].label;
      return [`${edge} pieces`, colourOf(piece)].filter(
        (label): label is string => !!label,
      );
    },
    (piece, back) => {
      scanPiece = piece;
      actions(back);
    },
    toolbar,
    () => {
      scanStage = "board";
      scanPiece = undefined;
      resetCell();
      picker.show("Explore board cells", [], () => {
        scanStage = "picker";
        report(false);
        picker.regions();
      });
      report(false);
    },
  );
  scan.launcher.addEventListener("click", () => {
    exploreCell = [rowPicker.value, columnPicker.value];
    resetCell();
    scanPiece = undefined;
    scanStage = "picker";
    // Share the cell controls while the modal makes the rest of the table inert.
    dialog.insertBefore(form, footer);
    piecePicker.disabled = true;
    dialog.showModal();
    report();
    picker.regions();
  });
  dialog.querySelector(".scan-cancel")!.addEventListener("click", closeScan);
  dialog.addEventListener("close", restoreForm);

  details.addEventListener("toggle", () => report());
  form.addEventListener("change", (event) => {
    if (event.target === piecePicker) memberPicker.selectedIndex = -1;
    if (dialog.open && event.target === rowPicker) columnPicker.value = "";
    outcome.textContent = "";
    report(false);
    announcement.textContent =
      event.target === piecePicker || event.target === memberPicker
        ? pieceDetails.textContent
        : dialog.open && event.target === rowPicker && rowPicker.value
          ? "Choose a column."
          : boardDetails.textContent;
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (submit.hidden || submit.getAttribute("aria-disabled") === "true")
      return;
    if (dialog.open && !canAct()) return;
    const piece = chosenPiece();
    const target = chosenCell();
    if (piece !== undefined && target !== undefined) {
      announcement.textContent = "";
      const session = scanSession;
      // Preserve the save result already written to the placement cue.
      place(piece, target, (message = outcome.textContent ?? "") => {
        if (session !== scanSession) return;
        say(message);
        if (dialog.open && placed().has(piece)) outcome.focus();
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
    scanDialog: dialog,
    announcePiece() {
      announcement.textContent = pieceDetails.textContent;
    },
    setColours(values: number[]) {
      colours = values;
      scan.launcher.disabled = false;
      report();
      for (const option of Array.from(memberPicker.options))
        option.text = optionLabel(Number(option.value));
    },
  };
}
