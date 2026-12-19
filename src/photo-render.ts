import PhotoWorker from "./photo-import-worker?worker";
import type {
  PhotoOutput,
  PhotoRequest,
  PhotoResponse,
} from "./photo-import-worker";
import type { GridPreset } from "./puzzle-grids";

export function renderPhoto(
  master: Blob,
  grid: GridPreset,
  options: {
    thumbnails?: boolean;
    signal?: AbortSignal;
    progress?: (value: number, stage: string) => void;
  } = {},
) {
  return new Promise<PhotoOutput>((resolve, reject) => {
    const worker = new PhotoWorker();
    const stop = () => {
      worker.terminate();
      options.signal?.removeEventListener("abort", cancel);
    };
    const cancel = () => {
      stop();
      reject(options.signal?.reason);
    };
    const fail = () => {
      stop();
      reject(
        new Error(
          "The puzzle could not be prepared. Try again or choose a smaller size.",
        ),
      );
    };
    if (options.signal?.aborted) {
      cancel();
      return;
    }
    options.signal?.addEventListener("abort", cancel, { once: true });
    worker.onerror = fail;
    worker.onmessageerror = fail;
    worker.onmessage = ({ data }: MessageEvent<PhotoResponse>) => {
      if ("progress" in data) options.progress?.(data.progress, data.stage);
      else if ("output" in data) {
        stop();
        resolve(data.output);
      } else fail();
    };
    try {
      worker.postMessage({
        master,
        grid,
        thumbnails: options.thumbnails ?? false,
      } satisfies PhotoRequest);
    } catch {
      fail();
    }
  });
}
