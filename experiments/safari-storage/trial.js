import { createSave, isTrialSave, readSave, recordMove } from "./storage.js";

const element = (id) => document.getElementById(id);
const setText = (id, value) => {
  element(id).textContent = value;
};
const show = (id, visible) => {
  element(id).hidden = !visible;
};
let save;
let backup;
let busy = false;

function describe(record) {
  return `Save ${record.id} · ${record.moves} test moves · Updated ${record.updatedAt}`;
}

function renderSave(record) {
  save = record;
  backup = undefined;
  show("restore-preview", false);
  show("retry", false);
  show("empty-actions", record === undefined);
  show("save-actions", record !== undefined);
  setText(
    "save-heading",
    record ? "Test save found" : "Nothing saved in this browser or app yet",
  );
  setText(
    "save-detail",
    record
      ? describe(record)
      : "A first visit and cleared storage can look the same. Restore a backup if you have one, or start fresh.",
  );
}

async function handleSaveAction(action) {
  if (busy) return;
  busy = true;
  const controls = [
    "choose-backup",
    "start",
    "restore",
    "cancel",
    "move",
    "retry",
  ];
  controls.forEach((id) => {
    element(id).disabled = true;
  });
  setText("save-message", "");
  try {
    await action();
  } finally {
    busy = false;
    controls.forEach((id) => {
      element(id).disabled = false;
    });
  }
  return true;
}

function showReadError(error) {
  show("empty-actions", false);
  show("restore-preview", false);
  show("save-actions", false);
  show("retry", true);
  setText("save-heading", "Could not check the test save");
  setText(
    "save-detail",
    "Storage may be unavailable. Check again before starting or restoring a save.",
  );
  setText("save-message", error.message);
}

function checkSave() {
  return handleSaveAction(async () => {
    try {
      renderSave(await readSave());
      setText("save-checked", new Date().toISOString());
    } catch (error) {
      setText("save-checked", "Read failed");
      showReadError(error);
    }
  });
}

async function writeSave(write, message, focusHeading = false) {
  const handled = await handleSaveAction(async () => {
    try {
      renderSave(await write());
      setText("save-message", message);
    } catch (error) {
      renderSave(save);
      setText("save-message", `Could not save. ${error.message}`);
      show("retry", true);
    }
    await refreshStatus();
  });
  if (handled && focusHeading) element("save-heading").focus();
}

element("choose-backup").onclick = () => element("backup").click();
element("backup").onchange = async ({ target }) => {
  const file = target.files[0];
  target.value = "";
  if (!file) return;
  const handled = await handleSaveAction(async () => {
    backup = undefined;
    show("restore-preview", false);
    try {
      if (file.size > 4096) throw new Error("Fixture exceeds size limit.");
      const parsed = JSON.parse(await file.text());
      if (!isTrialSave(parsed)) throw new Error("Invalid test save.");
      const { format, version, id, moves, updatedAt } = parsed;
      backup = { format, version, id, moves, updatedAt };
      setText("backup-detail", describe(backup));
      show("restore-preview", true);
    } catch {
      setText(
        "save-message",
        "Choose the JSON backup fixture for this experiment.",
      );
    }
  });
  if (handled && backup) element("restore").focus();
};
element("cancel").onclick = () => {
  backup = undefined;
  show("restore-preview", false);
  element("choose-backup").focus();
};
element("start").onclick = () =>
  writeSave(() => createSave(), "Test save created.", true);
element("restore").onclick = () =>
  writeSave(() => createSave(backup), "Test save restored.", true);
element("move").onclick = async () => {
  await writeSave(() => recordMove(save.id), "Test move saved.");
  element("move").focus();
};
element("retry").onclick = async () => {
  await checkSave();
  element("save-heading").focus();
};

const storage = navigator.storage;
const standalone =
  matchMedia("(display-mode: standalone)").matches ||
  navigator.standalone === true;
setText(
  "mode",
  standalone ? "Standalone" : "Browser tab (standalone signal absent)",
);

async function showStatus(id, operation, format) {
  if (!operation) {
    setText(id, "Unavailable");
    return;
  }
  try {
    setText(id, format(await operation.call(storage)));
  } catch (error) {
    setText(id, `Error (${error.name})`);
  }
}

async function refreshStatus() {
  await Promise.all([
    showStatus("persistence", storage?.persisted, (value) =>
      value ? "Granted" : "Best effort",
    ),
    showStatus("estimate", storage?.estimate, ({ usage, quota }) =>
      Number.isFinite(usage) && Number.isFinite(quota)
        ? `${usage} / ${quota} bytes`
        : "Unavailable",
    ),
  ]);
  setText("observed", new Date().toISOString());
}

element("request").onclick = async () => {
  element("request").disabled = true;
  setText("request-result", "Requesting…");
  await showStatus("request-result", storage?.persist, (value) =>
    value ? "Granted" : "Not granted",
  );
  await refreshStatus();
  element("request").disabled = false;
};
async function observe() {
  await Promise.all([checkSave(), refreshStatus()]);
}

element("refresh").onclick = observe;
window.addEventListener("pageshow", (event) => {
  if (event.persisted) void observe();
});

async function registerOfflineShell() {
  if (!("serviceWorker" in navigator)) {
    setText("offline", "Unavailable (secure context required)");
    return;
  }
  const expectedWorker = new URL("./sw.js", location.href).href;
  function showController() {
    if (navigator.serviceWorker.controller?.scriptURL === expectedWorker) {
      setText("offline", "Ready for offline test");
    }
  }
  navigator.serviceWorker.addEventListener("controllerchange", showController);
  try {
    const registration = await navigator.serviceWorker.register("./sw.js");
    setText("offline", "Preparing…");
    const worker = registration.installing ?? registration.waiting;
    worker?.addEventListener("statechange", () => {
      if (worker.state === "redundant" && !registration.active) {
        setText("offline", "Setup failed. Reopen online and check again.");
      }
    });
    showController();
  } catch (error) {
    setText("offline", `Setup failed (${error.name})`);
  }
}

void observe();
registerOfflineShell();
