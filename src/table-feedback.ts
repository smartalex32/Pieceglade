// Sound is a live attempt preference. A missing attempt value uses the player's
// default. Call this when starting a table or reading an older attempt.
export function resolveTableSound(attemptSound: unknown, playerSound: unknown) {
  return typeof attemptSound === "boolean"
    ? attemptSound
    : playerSound === true;
}

// The caller supplies a visible status region. Audio is supplemental and the
// caller owns the context, including unlocking it through a user interaction.
export function showPlacementCue(
  status: HTMLElement,
  message: string,
  sound: boolean,
  context?: AudioContext,
) {
  status.textContent = message;
  if (!sound || context?.state !== "running") return;

  const start = context.currentTime;
  const tone = context.createOscillator();
  const envelope = context.createGain();
  tone.frequency.setValueAtTime(660, start);
  envelope.gain.setValueAtTime(0.035, start);
  envelope.gain.exponentialRampToValueAtTime(0.001, start + 0.09);
  tone.connect(envelope);
  envelope.connect(context.destination);
  tone.addEventListener("ended", () => {
    tone.disconnect();
    envelope.disconnect();
  });
  tone.start(start);
  tone.stop(start + 0.09);
}

// Call from an explicit Playroom Listen action. Keep status visible and live
// so the same label is available without a matching on-device voice.
export function presentPlayroomLabel(
  status: HTMLElement,
  label: string,
  language: string,
  spokenLabels: boolean,
) {
  status.textContent = label;
  if (!spokenLabels || !label.trim() || !language.trim()) return;

  const speech = window.speechSynthesis;
  if (!speech || typeof window.SpeechSynthesisUtterance !== "function") return;
  const requestedLanguage = language.toLowerCase();
  const baseLanguage = requestedLanguage.split("-")[0];
  const localVoices = speech
    .getVoices()
    .filter((voice) => voice.localService === true);
  const voice =
    localVoices.find(
      (voice) => voice.lang.toLowerCase() === requestedLanguage,
    ) ??
    localVoices.find(
      (voice) => voice.lang.toLowerCase().split("-")[0] === baseLanguage,
    );
  if (!voice) return;

  const utterance = new SpeechSynthesisUtterance(label);
  utterance.voice = voice;
  utterance.lang = voice.lang;
  speech.speak(utterance);
}

export function playroomListenControls() {
  return `<div class="playroom-listen">
    <label>Control to hear <select class="table-control listen-choice"></select></label>
    <button type="button" class="secondary table-control listen" aria-describedby="listen-instructions">Listen</button>
    <p id="listen-instructions">Tap Listen, or hold and release. You can also use a keyboard or assistive technology.</p>
    <p class="listen-message" role="status"></p>
  </div>`;
}

export function bindPlayroomListen(table: HTMLElement, spokenLabels: boolean) {
  const button = table.querySelector<HTMLButtonElement>(".listen");
  if (!button) return;
  const choices = table.querySelector<HTMLSelectElement>(".listen-choice")!;
  const status = table.querySelector<HTMLElement>(".listen-message")!;
  function refreshChoices() {
    const selected = choices.value;
    const labels = new Set<string>();
    for (const control of table.querySelectorAll<HTMLButtonElement>(
      ".home, .seeded-board, .work-toggle, .work-surface, .turn-left, .turn-right, .group-lock, .clear-group-selection, .mix-up, [data-piece], [data-slot]",
    )) {
      if (control.getClientRects().length === 0) continue;
      const label =
        control.getAttribute("aria-label") || control.textContent?.trim();
      if (label) labels.add(label);
    }
    choices.replaceChildren(...[...labels].map((label) => new Option(label)));
    if (labels.has(selected)) choices.value = selected;
  }
  refreshChoices();
  choices.addEventListener("focus", refreshChoices);
  choices.addEventListener("pointerdown", refreshChoices);

  function listen() {
    refreshChoices();
    presentPlayroomLabel(
      status,
      choices.value,
      document.documentElement.lang || "en",
      spokenLabels,
    );
  }

  let press:
    | {
        id: number;
        x: number;
        y: number;
        timer: number;
        held: boolean;
      }
    | undefined;
  let suppressPointerClick = false;
  function cancel() {
    window.clearTimeout(press?.timer);
    press = undefined;
  }
  function cancelPress() {
    if (!press) return;
    suppressPointerClick = true;
    cancel();
  }
  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || !event.isPrimary || press) return;
    suppressPointerClick = false;
    button.setPointerCapture(event.pointerId);
    press = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      held: false,
      timer: window.setTimeout(() => {
        if (press && button.isConnected && !button.disabled) {
          press.held = true;
          status.textContent = choices.value;
        }
      }, 500),
    };
  });
  button.addEventListener("pointermove", (event) => {
    if (
      press?.id === event.pointerId &&
      Math.hypot(event.clientX - press.x, event.clientY - press.y) >= 8
    )
      cancelPress();
  });
  button.addEventListener("pointerup", (event) => {
    if (!press || press.id !== event.pointerId) return;
    const held = press.held;
    cancel();
    if (held) {
      suppressPointerClick = true;
      listen();
    }
  });
  for (const type of ["pointercancel", "lostpointercapture"] as const)
    button.addEventListener(type, (event) => {
      if (press?.id === event.pointerId) cancelPress();
    });
  button.addEventListener("blur", cancelPress);
  button.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cancelPress();
  });
  button.addEventListener("contextmenu", (event) => event.preventDefault());
  button.addEventListener("click", (event) => {
    if (event.detail === 0 || !suppressPointerClick) listen();
  });
}
