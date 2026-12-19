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
