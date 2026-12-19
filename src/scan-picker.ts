type Choice = { label: string; choose: () => void };

export function scanPicker(
  dialog: HTMLDialogElement,
  locations: () => ReadonlyMap<string, number[]>,
  pieceNumber: (piece: number) => number,
  pieceLabel: (piece: number) => string,
  categories: (piece: number) => readonly string[],
  select: (piece: number, back: () => void) => void,
  toolbar: () => void,
  explore: () => void,
) {
  const heading = dialog.querySelector<HTMLElement>("#scan-heading")!;
  const options = dialog.querySelector<HTMLElement>(".scan-options")!;
  const back = dialog.querySelector<HTMLButtonElement>(".scan-back")!;
  let previous: (() => void) | undefined;
  back.addEventListener("click", () => previous?.());

  function show(title: string, choices: Choice[], goBack?: () => void) {
    heading.textContent = title;
    previous = goBack;
    back.hidden = !goBack;
    options.replaceChildren(
      ...choices.map(({ label, choose }) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "secondary";
        button.textContent = label;
        button.addEventListener("click", choose);
        return button;
      }),
    );
    heading.focus();
  }

  function pieces(ids: number[], goBack: () => void) {
    const limit = 8;
    const here = () => pieces(ids, goBack);
    if (ids.length <= limit) {
      show(
        "Choose a piece",
        ids.map((id) => ({
          label: pieceLabel(id),
          choose: () => select(id, here),
        })),
        goBack,
      );
      return;
    }
    const size = Math.ceil(ids.length / limit);
    const choices = [];
    for (let start = 0; start < ids.length; start += size) {
      const range = ids.slice(start, start + size);
      const first = pieceNumber(range[0]);
      const last = pieceNumber(range[range.length - 1]);
      choices.push({
        label: first === last ? `Piece ${first}` : `Pieces ${first}–${last}`,
        choose: () => pieces(range, here),
      });
    }
    show("Choose a piece range", choices, goBack);
  }

  function filter(region: string, ids: number[], goBack: () => void) {
    const here = () => filter(region, ids, goBack);
    const matches = new Map<string, number[]>();
    for (const id of ids) {
      for (const category of categories(id)) {
        if (!matches.has(category)) matches.set(category, []);
        matches.get(category)!.push(id);
      }
    }
    show(
      region,
      [
        ...(region === "Board"
          ? [{ label: "Explore cells", choose: explore }]
          : []),
        ...(ids.length
          ? [
              {
                label: `All pieces (${ids.length})`,
                choose: () => pieces(ids, here),
              },
              ...Array.from(matches, ([label, filtered]) => ({
                label: `${label} (${filtered.length})`,
                choose: () => pieces(filtered, here),
              })),
            ]
          : []),
      ],
      goBack,
    );
  }

  function regions() {
    const areas: Choice[] = [];
    const choices: Choice[] = [{ label: "Toolbar", choose: toolbar }];
    for (const [region, ids] of locations()) {
      if (!ids.length && region !== "Board") continue;
      const choice = {
        label: `${region.replace(/^Area: /, "")} (${ids.length})`,
        choose: () =>
          filter(
            region,
            ids,
            region.startsWith("Area: ") ? chooseArea : regions,
          ),
      };
      (region.startsWith("Area: ") ? areas : choices).push(choice);
    }
    function chooseArea() {
      show("Sorting areas", areas, regions);
    }
    if (areas.length)
      choices.push({ label: "Sorting areas", choose: chooseArea });
    show("Choose a region", choices);
  }

  return { show, regions };
}
