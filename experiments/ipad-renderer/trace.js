const CAPACITY = 250000; // Over 30 minutes at 120 Hz.
const DETAIL = ["full", "simple"];
const MOTION = ["idle", "pan", "pinch", "piece", "wheel"];

function stats(samples) {
  if (!samples.length) return null;
  const sorted = samples.slice().sort((a, b) => a - b);
  const total = samples.reduce((sum, value) => sum + value, 0);
  return {
    frames: samples.length,
    fps: (samples.length * 1000) / total,
    p95FrameMs: sorted[Math.ceil(sorted.length * 0.95) - 1],
    maxFrameMs: sorted.at(-1),
    framesOver25Ms: sorted.filter((value) => value > 25).length,
    framesOver50Ms: sorted.filter((value) => value > 50).length,
  };
}

export function createTrace() {
  const intervals = new Float32Array(CAPACITY);
  const submitTimes = new Float32Array(CAPACITY);
  const states = new Uint8Array(CAPACITY);
  let info;
  let active = false;
  let count;
  let previous;
  let firstFrameOffset;
  let dropped;

  return {
    get active() {
      return active;
    },
    start(configuration) {
      count = dropped = 0;
      previous = firstFrameOffset = undefined;
      info = { startedAt: new Date().toISOString(), configuration, events: [] };
      active = true;
      performance.mark("pieceglade-trace-start");
      info.startTime = performance.now();
    },
    mark(event, details) {
      if (active)
        info.events.push({ event, at: new Date().toISOString(), details });
    },
    frame(timestamp, submitMs, mode, motion) {
      if (!active || timestamp < info.startTime) return;
      if (previous === undefined) {
        firstFrameOffset = timestamp - info.startTime;
        previous = timestamp;
        return;
      }
      if (count < CAPACITY) {
        intervals[count] = timestamp - previous;
        submitTimes[count] = submitMs;
        states[count++] = mode + MOTION.indexOf(motion) * 2;
      } else {
        dropped++;
      }
      previous = timestamp;
    },
    stop(reason) {
      this.mark("stop", reason);
      info.endedAt = new Date().toISOString();
      active = false;
      performance.mark("pieceglade-trace-stop");
    },
    get filename() {
      return `pieceglade-${info.startedAt.replaceAll(":", "-")}`;
    },
    csv() {
      const rows = [
        "frame,interval_ms,render_submit_ms,detail,motion,elapsed_ms\n",
      ];
      let elapsed = firstFrameOffset ?? 0;
      for (let index = 0; index < count; index++) {
        const state = states[index];
        const interval = intervals[index];
        elapsed += interval;
        rows.push(
          `${index + 1},${interval.toFixed(3)},${submitTimes[index].toFixed(3)},${DETAIL[state % 2]},${MOTION[state >> 1]},${elapsed.toFixed(3)}\n`,
        );
      }
      return rows;
    },
    summary() {
      const samples = Array.from(intervals.subarray(0, count));
      return {
        startedAt: info.startedAt,
        endedAt: info.endedAt,
        configuration: info.configuration,
        events: info.events,
        firstFrameOffsetMs: firstFrameOffset ?? null,
        droppedSamples: dropped,
        overall: stats(samples),
        byDetail: Object.fromEntries(
          DETAIL.map((name, mode) => [
            name,
            stats(samples.filter((_, index) => states[index] % 2 === mode)),
          ]),
        ),
        byMotion: Object.fromEntries(
          MOTION.map((name, motion) => [
            name,
            stats(samples.filter((_, index) => states[index] >> 1 === motion)),
          ]),
        ),
        byDetailAndMotion: Object.fromEntries(
          DETAIL.map((detail, mode) => [
            detail,
            Object.fromEntries(
              MOTION.map((motion, kind) => [
                motion,
                stats(
                  samples.filter(
                    (_, index) => states[index] === mode + kind * 2,
                  ),
                ),
              ]),
            ),
          ]),
        ),
      };
    },
  };
}

export function saveFile(name, parts, type) {
  const url = URL.createObjectURL(new Blob(parts, { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
