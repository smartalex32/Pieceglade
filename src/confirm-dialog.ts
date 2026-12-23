import "./confirm-dialog.css";

/**
 * Resolves true only when the action button is pressed. Cancel, Escape, an
 * outside tap, or losing the dialog that asked all resolve false.
 */
export function confirmAction(
  {
    title,
    message,
    action,
    cancel = "Cancel",
  }: { title: string; message: string; action: string; cancel?: string },
  opener: Element | null,
) {
  const host = opener?.closest("dialog");
  const dialog = document.createElement("dialog");
  dialog.className = "confirm-dialog";
  dialog.setAttribute("data-dismiss-outside", "");
  dialog.setAttribute("aria-labelledby", "confirm-title");
  dialog.setAttribute("aria-describedby", "confirm-message");
  dialog.innerHTML = `
    <form method="dialog">
      <span class="confirm-icon" aria-hidden="true">!</span>
      <h2 id="confirm-title"></h2>
      <p id="confirm-message"></p>
      <div class="confirm-actions">
        <button class="secondary" value="cancel" autofocus></button>
        <button class="confirm-accept" value="accept"></button>
      </div>
    </form>`;
  dialog.querySelector("h2")!.textContent = title;
  dialog.querySelector("p")!.textContent = message;
  const [keep, accept] = dialog.querySelectorAll("button");
  keep.textContent = cancel;
  accept.textContent = action;
  return new Promise<boolean>((resolve) => {
    dialog.addEventListener("close", () => {
      dialog.remove();
      if (opener instanceof HTMLElement && opener.isConnected)
        opener.focus({ preventScroll: true });
      resolve(dialog.returnValue === "accept" && (!host || host.open));
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}
