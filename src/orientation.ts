export function requireMobileLandscape(cancelGesture: () => void) {
  const { userAgent, platform, maxTouchPoints } = navigator;
  // iPad Safari can advertise its desktop identity when requesting desktop sites.
  const mobile =
    /Android|iPhone|iPad|iPod/i.test(userAgent) ||
    (userAgent.includes("Macintosh") &&
      platform === "MacIntel" &&
      maxTouchPoints > 1);
  if (!mobile) return;

  const portrait = matchMedia("(orientation: portrait)");
  const notice = document.querySelector<HTMLDialogElement>(".rotate-device")!;
  notice.addEventListener("cancel", (event) => event.preventDefault());

  function update() {
    if (portrait.matches && !notice.open) {
      cancelGesture();
      notice.showModal();
    } else if (!portrait.matches && notice.open) notice.close();
  }

  notice.addEventListener("close", update);
  portrait.addEventListener("change", update);
  update();
}
