// Commit a half turn on release only after a stationary hold. The ensuing
// native pointer click belongs to that same press and must not turn again.
export function bindTurnControl(
  button: HTMLButtonElement,
  quarter: -1 | 1,
  turn: (steps: -1 | 1 | 2, keyboard: boolean) => void,
) {
  let press: { id: number; x: number; y: number; time: number } | undefined;
  let suppressClick = false;

  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    suppressClick = false;
    press = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      time: event.timeStamp,
    };
    button.setPointerCapture(event.pointerId);
  });
  const cancel = (event: PointerEvent) => {
    if (press?.id !== event.pointerId) return;
    press = undefined;
    suppressClick = true;
  };
  const moved = (event: PointerEvent) =>
    press && Math.hypot(event.clientX - press.x, event.clientY - press.y) >= 8;
  button.addEventListener("pointermove", (event) => {
    if (press?.id === event.pointerId && moved(event)) cancel(event);
  });
  button.addEventListener("pointercancel", cancel);
  button.addEventListener("lostpointercapture", cancel);
  button.addEventListener("pointerup", (event) => {
    if (press?.id !== event.pointerId) return;
    const bounds = button.getBoundingClientRect();
    const outside =
      event.clientX < bounds.left ||
      event.clientX > bounds.right ||
      event.clientY < bounds.top ||
      event.clientY > bounds.bottom;
    if (moved(event) || outside) {
      cancel(event);
      return;
    }
    const held = event.timeStamp - press.time >= 500;
    press = undefined;
    if (held) {
      suppressClick = true;
      turn(2, false);
    }
  });
  button.addEventListener("contextmenu", (event) => event.preventDefault());
  button.addEventListener("click", (event) => {
    if (event.detail && suppressClick) return;
    turn(event.shiftKey ? 2 : quarter, event.detail === 0);
  });
}
