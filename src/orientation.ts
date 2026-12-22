export function requireMobileLandscape(cancelGesture: () => void) {
  const { userAgent, platform, maxTouchPoints } = navigator;
  // iPad Safari can advertise its desktop identity when requesting desktop sites.
  const mobile =
    /Android|iPhone|iPad|iPod/i.test(userAgent) ||
    (userAgent.includes("Macintosh") &&
      platform === "MacIntel" &&
      maxTouchPoints > 1);
  if (!mobile) return;

  // 700 CSS pixels is the tablet table layout breakpoint.
  const narrowPortrait = matchMedia(
    "(orientation: portrait) and (width < 700px)",
  );
  const notice = document.querySelector<HTMLDialogElement>(".rotate-device")!;
  notice.addEventListener("cancel", (event) => event.preventDefault());

  function update() {
    if (narrowPortrait.matches && !notice.open) {
      cancelGesture();
      notice.showModal();
    } else if (!narrowPortrait.matches && notice.open) notice.close();
  }

  notice.addEventListener("close", update);
  narrowPortrait.addEventListener("change", update);
  update();
}
