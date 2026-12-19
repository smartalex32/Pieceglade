export const updateLock = "pieceglade:app-update";

function acquireSharedLock(): Promise<(() => void) | null> {
  if (!navigator.locks) return Promise.resolve(() => {});
  return new Promise((resolve, reject) => {
    void navigator.locks
      .request(updateLock, { mode: "shared", ifAvailable: true }, (lock) => {
        if (!lock) {
          resolve(null);
          return;
        }
        return new Promise<void>((release) => resolve(release));
      })
      .catch(reject);
  });
}

export async function acquireSaveLock() {
  const release = await acquireSharedLock();
  if (!release) throw new Error("An app update is in progress");
  return release;
}

let play: ReturnType<typeof acquireSharedLock> | undefined;

export async function holdPlayLock() {
  const pending = (play ??= acquireSharedLock().catch(() => null));
  const release = await pending;
  if (!release && play === pending) play = undefined;
  return Boolean(release && play === pending);
}

export function hasPlayLock() {
  return play !== undefined;
}

export function releasePlayLock() {
  const pending = play;
  play = undefined;
  return pending?.then((release) => release?.());
}
