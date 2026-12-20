import "./grown-up-gate.css";
import { pinKey } from "./save-keys";
import { readOrWrite } from "./save-transaction";
import { invalidatePhotoPermission } from "./photo-permission-version";
import { bindHold, holdDuration } from "./grown-up-hold";
import {
  checkPinRevision,
  hashPin,
  matchesPin,
  PinChanged,
  readPin,
} from "./household-pin";

const privacy =
  "Profiles have no lock. Anyone using this device can open any profile and see its puzzles and progress. Local data, including photos, is not encrypted.";
const pinPurpose =
  "The optional PIN helps prevent accidental changes to grown-up settings and player setup and deletion. It stays on this device and can be reset with the hold and reading check.";

export const profilePrivacy = privacy;

export function grownUpGate(
  purpose:
    | "offline"
    | "storage"
    | "restore"
    | "settings"
    | "add"
    | "clear"
    | "permissions"
    | "photo"
    | "share-photo"
    | "delete-photo"
    | "delete-profile",
) {
  const dialog = document.createElement("dialog");
  dialog.className = "grown-up-dialog";
  dialog.setAttribute("aria-labelledby", "grown-up-title");
  let stopHold: (() => void) | undefined;
  let revisionGranted: number | undefined;
  let committing = false;
  let pin: ReturnType<typeof readPin>;

  function close(revision?: number) {
    revisionGranted = revision;
    dialog.close();
  }

  function render(title: string, body: string, closeLabel = "Cancel") {
    stopHold?.();
    dialog.innerHTML = `
      <h2 id="grown-up-title">${title}</h2>
      ${body}
      <p class="gate-feedback" role="status"></p>
      <button class="secondary gate-close" type="button">${closeLabel}</button>`;
    dialog
      .querySelector(".gate-close")!
      .addEventListener("click", () => close());
    dialog.scrollTop = 0;
  }

  function button(selector: string) {
    return dialog.querySelector<HTMLButtonElement>(selector)!;
  }

  function feedback(message: string) {
    dialog.querySelector(".gate-feedback")!.textContent = message;
  }

  function hold(reset = false, message = "") {
    render(
      reset ? "Reset Parent PIN" : "Grown-ups",
      `
      <p>Hold for two seconds, release, then answer a reading question.</p>
      <button type="button" class="secondary gate-hold">Hold for two seconds</button>
      <p>Or start a two-second wait if holding is difficult.</p>
      <button type="button" class="secondary gate-wait">Start two-second wait</button>`,
    );
    const control = button(".gate-hold");
    const stopHolding = bindHold(control, () => reading(reset));
    const wait = button(".gate-wait");
    let waitStarted: number | undefined;
    let timer: number | undefined;
    wait.addEventListener("click", () => {
      if (waitStarted === undefined) {
        waitStarted = performance.now();
        wait.setAttribute("aria-disabled", "true");
        feedback("Wait two seconds before continuing.");
        timer = window.setTimeout(() => {
          wait.removeAttribute("aria-disabled");
          wait.textContent = "Continue to reading check";
          feedback("The reading check is ready.");
        }, holdDuration);
      } else if (performance.now() - waitStarted >= holdDuration) {
        reading(reset);
      }
    });
    stopHold = () => {
      stopHolding();
      window.clearTimeout(timer);
    };
    control.focus();
    feedback(message);
  }

  function reading(reset: boolean) {
    const words = ["two", "four", "seven", "nine"];
    const choices = [2, 4, 7, 9];
    const random = crypto.getRandomValues(new Uint8Array(4));
    const index = random[0] % choices.length;
    const answer = choices[index];
    for (let i = 3; i > 0; i--) {
      const other = random[i] % (i + 1);
      [choices[i], choices[other]] = [choices[other], choices[i]];
    }
    render(
      "Reading check",
      `
      <p id="gate-question" tabindex="-1">Tap the number <strong>${words[index]}</strong>.</p>
      <div class="gate-choices">${choices.map((digit) => `<button class="secondary" type="button" value="${digit}">${digit}</button>`).join("")}</div>`,
    );
    dialog.querySelector<HTMLElement>("#gate-question")!.focus();
    dialog
      .querySelectorAll<HTMLButtonElement>(".gate-choices button")
      .forEach((choice) => {
        let pressed = false;
        choice.addEventListener("pointerdown", () => {
          pressed = true;
        });
        choice.addEventListener("pointercancel", () => {
          pressed = false;
        });
        choice.addEventListener("click", (event) => {
          // A touch release can deliver a click after the hold control is gone.
          if (event.detail !== 0 && !pressed) return;
          pressed = false;
          if (Number(choice.value) !== answer)
            hold(reset, "Try the hold and reading check again.");
          else if (reset) editPin(true);
          else if (purpose === "settings") settings();
          else close(pin.revision);
        });
      });
  }

  function settings(message = "") {
    render(
      "Grown-ups",
      `
      <section class="gate-card">
        <h3>Privacy and PIN</h3>
        <p>${privacy}</p>
        <p>${pinPurpose}</p>
        <p><strong>Parent PIN is ${pin.hash ? "on" : "off"}.</strong></p>
        <div class="gate-actions">
          <button class="primary edit-pin" type="button">${pin.hash ? "Change PIN" : "Set PIN"}</button>
          ${pin.hash ? '<button class="secondary remove-pin" type="button">Remove PIN</button>' : ""}
        </div>
      </section>`,
      "Lock and go back",
    );
    button(".edit-pin").addEventListener("click", () => editPin());
    dialog.querySelector(".remove-pin")?.addEventListener("click", removePin);
    button(".edit-pin").focus();
    feedback(message);
  }

  async function save(next: string | null) {
    const view = button(".gate-close");
    try {
      const hash = next === null ? null : await hashPin(next);
      if (!dialog.open || !view.isConnected) return;
      committing = true;
      view.disabled = true;
      pin = await readOrWrite("readwrite", [pinKey], ([value], store) => {
        checkPinRevision(value, pin.revision);
        const record = {
          version: 1 as const,
          revision: pin.revision + 1,
          hash,
        };
        invalidatePhotoPermission();
        store.put(record, pinKey);
        return record;
      });
      settings(hash ? "Parent PIN saved." : "Parent PIN removed.");
    } catch (error) {
      if (!dialog.open || !view.isConnected) return;
      if (error instanceof PinChanged) {
        render("Grown-ups", "");
        feedback(error.message);
        button(".gate-close").focus();
      } else {
        feedback(
          "Pieceglade couldn’t save the PIN settings. Close and try again.",
        );
      }
    } finally {
      committing = false;
      view.disabled = false;
    }
  }

  function removePin() {
    render(
      "Remove Parent PIN?",
      `
      <p>Grown-up settings will use the hold and reading check. Adding players will no longer ask for a PIN.</p>
      <button class="primary confirm-remove-pin" type="button">Remove PIN</button>`,
    );
    button(".gate-close").focus();
    const confirm = button(".confirm-remove-pin");
    confirm.addEventListener("click", () => {
      confirm.disabled = true;
      void save(null);
    });
  }

  function editPin(reset = false) {
    render(
      reset
        ? "Reset Parent PIN"
        : pin.hash
          ? "Change Parent PIN"
          : "Set Parent PIN",
      `
      <form class="gate-form">
        <label for="new-pin">New four-digit PIN</label>
        <input id="new-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="4" pattern="[0-9]{4}" required>
        <label for="confirm-pin">Repeat PIN</label>
        <input id="confirm-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="4" pattern="[0-9]{4}" required>
        <button class="primary save-pin" type="submit">${reset ? "Reset PIN" : "Save PIN"}</button>
      </form>`,
    );
    const field = dialog.querySelector<HTMLInputElement>("#new-pin")!;
    const confirmation =
      dialog.querySelector<HTMLInputElement>("#confirm-pin")!;
    const submit = button(".save-pin");
    field.focus();
    dialog.querySelector("form")!.addEventListener("submit", (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      const next = field.value;
      if (!/^[0-9]{4}$/.test(next) || next !== confirmation.value) {
        feedback("Enter the same four digits in both fields.");
        confirmation.focus();
        return;
      }
      field.value = confirmation.value = "";
      field.disabled = confirmation.disabled = submit.disabled = true;
      feedback("Saving Parent PIN…");
      void save(next);
    });
  }

  function unlock() {
    render(
      "Parent PIN",
      `
      <p>Enter the four-digit PIN to ${purpose === "offline" ? "manage offline collections" : purpose === "add" ? "add a player" : purpose === "clear" ? "clear this saved table" : purpose === "photo" ? "choose a photo for a puzzle" : purpose === "share-photo" ? "share this photo with the family" : purpose === "delete-photo" ? "confirm photo removal" : purpose === "delete-profile" ? "confirm profile deletion" : "open grown-up settings"}.</p>
      <form class="gate-form">
        <label for="parent-pin">Four-digit PIN</label>
        <input id="parent-pin" type="password" inputmode="none" autocomplete="off" maxlength="4" required pattern="[0-9]{4}">
        <div class="gate-keypad">
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((digit) => `<button class="secondary" type="button" value="${digit}">${digit}</button>`).join("")}
          <button class="secondary" type="button" value="erase" aria-label="Delete last digit">⌫</button>
        </div>
        <button class="primary unlock-pin" type="submit">Continue</button>
      </form>
      ${purpose === "settings" ? '<button class="secondary forgot-pin" type="button">Forgot PIN?</button>' : ""}`,
    );
    const form = dialog.querySelector("form")!;
    const field = form.querySelector("input")!;
    const controls = Array.from(
      form.querySelectorAll<HTMLInputElement | HTMLButtonElement>(
        "input, button",
      ),
    );
    field.focus();
    dialog
      .querySelector(".forgot-pin")
      ?.addEventListener("click", () => hold(true));
    form
      .querySelectorAll<HTMLButtonElement>(".gate-keypad button")
      .forEach((key) => {
        key.addEventListener("click", () => {
          field.value =
            key.value === "erase"
              ? field.value.slice(0, -1)
              : (field.value + key.value).slice(0, 4);
          feedback(`${field.value.length} of 4 digits entered.`);
        });
      });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (field.disabled) return;
      const entered = field.value;
      field.value = "";
      controls.forEach((control) => (control.disabled = true));
      try {
        const correct = await matchesPin(entered, pin.hash!);
        if (!dialog.open || !form.isConnected) return;
        if (correct) {
          await readOrWrite("readonly", [pinKey], ([value]) =>
            checkPinRevision(value, pin.revision),
          );
          if (!dialog.open || !form.isConnected) return;
          if (purpose === "settings") settings();
          else close(pin.revision);
          return;
        }
        feedback("That PIN didn’t match. Try again.");
      } catch (error) {
        if (!dialog.open || !form.isConnected) return;
        feedback(
          error instanceof PinChanged
            ? error.message
            : "The PIN could not be checked. Try again.",
        );
      }
      controls.forEach((control) => (control.disabled = false));
      field.focus();
    });
  }

  return new Promise<number | undefined>((resolve) => {
    dialog.addEventListener(
      "close",
      () => {
        stopHold?.();
        dialog.remove();
        resolve(revisionGranted);
      },
      { once: true },
    );
    dialog.addEventListener("cancel", (event) => {
      if (committing) event.preventDefault();
    });
    render("Grown-ups", "<p>Opening grown-up controls…</p>");
    document.body.append(dialog);
    dialog.showModal();
    void readOrWrite("readonly", [pinKey], ([value]) => readPin(value)).then(
      (record) => {
        if (!dialog.open) return;
        pin = record;
        if (pin.hash) unlock();
        else if (
          purpose === "settings" ||
          purpose === "permissions" ||
          purpose === "storage" ||
          purpose === "offline" ||
          purpose === "photo" ||
          purpose === "share-photo" ||
          purpose === "delete-photo"
        )
          hold();
        else close(pin.revision);
      },
      () => {
        if (dialog.open)
          feedback("The household PIN settings could not be read.");
      },
    );
  });
}
