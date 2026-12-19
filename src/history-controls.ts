export type HistoryDirection = "undo" | "redo";

export const historyControls = `<div class="history-controls" role="group" aria-label="Move history">
  <button type="button" class="secondary" data-history="undo" aria-keyshortcuts="Control+Z Meta+Z">Undo</button>
  <button type="button" class="secondary" data-history="redo" aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y">Redo</button>
</div>`;

export function bindHistoryControls(
  table: HTMLElement,
  available: (direction: HistoryDirection) => boolean,
  step: (direction: HistoryDirection) => Promise<void>,
) {
  const directions = ["undo", "redo"] as const;
  function refresh() {
    for (const direction of directions)
      table
        .querySelector(`[data-history="${direction}"]`)!
        .setAttribute("aria-disabled", String(!available(direction)));
  }
  for (const direction of directions)
    table
      .querySelector(`[data-history="${direction}"]`)!
      .addEventListener("click", () => {
        if (available(direction)) void step(direction);
      });
  table.addEventListener("keydown", (event) => {
    if (
      event.defaultPrevented ||
      !(event.ctrlKey || event.metaKey) ||
      event.altKey ||
      (event.target instanceof Element &&
        event.target.closest(
          'input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="textbox"]',
        ))
    )
      return;
    const key = event.key.toLowerCase();
    const direction =
      key === "z"
        ? event.shiftKey
          ? "redo"
          : "undo"
        : key === "y" && event.ctrlKey && !event.shiftKey
          ? "redo"
          : undefined;
    if (!direction) return;
    event.preventDefault();
    if (!event.repeat && available(direction)) void step(direction);
  });
  refresh();
  return refresh;
}
