export const minimumPlayWidth = "(width < 1100px)";

export function requirePlayWidth(cancelGesture: () => void) {
  const narrowWindow = matchMedia(minimumPlayWidth);
  const notice = document.querySelector<HTMLDialogElement>(".rotate-device")!;
  notice.addEventListener("cancel", (event) => event.preventDefault());

  function update() {
    if (narrowWindow.matches && !notice.open) {
      cancelGesture();
      notice.showModal();
    } else if (!narrowWindow.matches && notice.open) notice.close();
  }

  notice.addEventListener("close", update);
  narrowWindow.addEventListener("change", update);
  update();
}
