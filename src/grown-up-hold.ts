export const holdDuration = 2000;

export function bindHold(button: HTMLButtonElement, onHeld: () => void) {
  const listeners = new AbortController();
  const { signal } = listeners;
  let heldBy: string | number | undefined;
  let start = 0;

  function cancel() {
    heldBy = undefined;
    button.classList.remove("holding");
  }

  function begin(input: string | number) {
    if (heldBy !== undefined) return;
    heldBy = input;
    start = performance.now();
    button.classList.add("holding");
  }

  function release(input: string | number) {
    if (heldBy !== input) return;
    const finished = performance.now() - start >= holdDuration;
    cancel();
    if (finished) onHeld();
  }

  button.addEventListener(
    "pointerdown",
    (event) => {
      if (!event.isPrimary || event.button !== 0) return;
      button.setPointerCapture(event.pointerId);
      begin(event.pointerId);
    },
    { signal },
  );
  function inside(event: PointerEvent) {
    const rect = button.getBoundingClientRect();
    return (
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom
    );
  }
  button.addEventListener(
    "pointermove",
    (event) => {
      if (heldBy === event.pointerId && !inside(event)) cancel();
    },
    { signal },
  );
  button.addEventListener(
    "pointerup",
    (event) => {
      if (heldBy === event.pointerId && !inside(event)) cancel();
      release(event.pointerId);
    },
    { signal },
  );
  for (const type of ["pointercancel", "lostpointercapture"] as const) {
    button.addEventListener(
      type,
      (event) => {
        if (heldBy === event.pointerId) cancel();
      },
      { signal },
    );
  }
  button.addEventListener("contextmenu", (event) => event.preventDefault(), {
    signal,
  });
  button.addEventListener(
    "keydown",
    (event) => {
      if (![" ", "Enter"].includes(event.key)) return;
      event.preventDefault();
      if (!event.repeat) begin(event.key);
    },
    { signal },
  );
  button.addEventListener(
    "keyup",
    (event) => {
      if (![" ", "Enter"].includes(event.key)) return;
      event.preventDefault();
      release(event.key);
    },
    { signal },
  );
  button.addEventListener("blur", cancel, { signal });
  window.addEventListener("blur", cancel, { signal });
  document.addEventListener("visibilitychange", cancel, { signal });
  return () => {
    cancel();
    listeners.abort();
  };
}
