# Phone photo generation experiment

This standalone experiment serves [issue #3](https://github.com/smartalex32/Pieceglade/issues/3). It measures a 4,000-piece cut from a 12 MP local photo. Physical phone timing, memory and traffic measurements are pending.

## Run locally

From the repository root with Node 22.18 or later:

```sh
node experiments/phone-photo/fixture.mjs /tmp/pieceglade-12mp.png
node experiments/phone-photo/serve.mjs
```

Open http://127.0.0.1:4183 and choose the synthetic PNG from your files. The fixture is 4,000 × 3,000 pixels. Use a new output path if the fixture already exists. To open the page on a physical phone, pass the computer's LAN IP as the last argument to `serve.mjs`, then open that address on port 4183 from the phone on the same network. Transfer the fixture separately and select it from Files on the phone. Use at least one ordinary, detailed, shareable 12 MP still JPEG per target phone. The synthetic fixture can be used as an additional reproducibility check.

Generate with both options off for the timing run. Expand **Run measurements** to see wall time, worker stage timestamps, foreground animation-frame samples and the buffer estimate. Wall time runs from worker launch to the page handling the result and drawing the cut detail. Stage timestamps are cumulative within the worker. The cancel drill includes intentional waiting in wall time.

## What the experiment does

The worker decodes and orients the image, makes a centred 4:3 crop, generates 4,000 descriptors on the 80 × 50 grid, and encodes one JPEG at quality 0.92. Each piece has a crop-space cell rectangle and four edge signs. Adjacent pieces have complementary signs, and outside edges are flat. The preview shows the curved edges on a crop detail. The generated JPEG and descriptors live in page memory until another run or navigation. The experiment has no production picker, crop editor, animation detection, persistence or per-piece raster textures.

**Cancel** terminates the current worker and keeps the file and options. For an observable drill on fast hardware, enable **Pause after decode for the cancel drill**, generate, and tap **Cancel** when the pause appears. Clear the pause option and tap **Retry** with the same file. Use **Continue** to finish a paused run without cancelling.

**Simulate a 72 MiB working budget** makes the full crop predictably fail with the 12 MP fixture before allocating the working canvas. **Retry at lower resolution** retains the budget and the 4,000-piece grid and caps the crop at 2,000 × 1,500. **Retry** starts at full resolution again. Check the recorded crop dimensions before comparing run times. The estimate sums the compressed input bytes, 4 bytes per decoded source and crop pixel, the descriptor buffer, and the preview pixel buffer. For the fixture the pixel and descriptor terms total about 92 MiB at full size and 58 MiB on retry, plus the compressed input. The estimate is a policy input. It excludes decoder/encoder intermediates, browser copies, graphics driver allocations and other process memory.

The smaller crop trades sharpness for a smaller canvas and encode workload. It still decodes the full source. If that decode itself is the limiting stage, use a smaller local file for a follow-up run and record the largest input that succeeds. A browser process kill can also destroy the page and its in-memory input, in which case reopen the experiment and reselect the file.

## Physical phone evidence

1. Agree on the target phone models and acceptable peak memory before sign-off. Record commit SHA, phone model and RAM if known, OS and browser version, fixture format/dimensions/byte size, and whether the browser and page are cold or warm. Check the full-resolution result with both options off. Save the measurements from one cold run and at least three warm runs per target. Record each wall time against the six-second target and any tab reload, crash or OOM termination.
2. Keep the tab visible. Capture screen and performance traces while interacting with the page during a full run. Record whether the page responds to a scroll or opening the measurements panel, along with the frame sample count and largest sampled gap. The sampling interval depends on the display and browser scheduling. Repeat the cancel drill, retry with the same file, then record the budget failure and lower-resolution success.
3. Capture a settled memory baseline before file selection and a time series through decode, crop, encode, delivery and cleanup. Use device-side tools that can observe browser content/worker process memory, such as an iOS Instruments memory trace where available or Android process memory profiling. Capture private/physical footprint or PSS where possible, and record which metric, processes, sampling interval and tool were used. Report baseline, peak, delta and post-run memory in MiB. Repeat after cancellation and across several retries. Capture graphics allocation separately if tooling exposes it. A JS heap snapshot or the page's buffer estimate cannot establish peak memory. Mark peak memory unmeasured if suitable device instrumentation is unavailable.
4. Start browser Network recording before navigation, with logs preserved across navigation and workers included. Cross-check with a phone-scoped packet or proxy capture on the test network for connections outside the origin. Keep captures running through selection, normal generation, cancellation, retry and the budget failure. Inspect host, path, query, headers and request bodies, and record the observed request list and any outbound bytes carrying photo data. Expected HTTP traffic consists of static same-origin GETs for the shell and scripts, including worker startup, with empty request bodies. Local `blob:` reads can appear in a browser log. The server sets `connect-src 'none'` on both the page and worker responses and has no upload route.
5. Attach the screen/performance, memory and traffic traces and the run measurements to the issue or draft PR. Use shareable inputs for evidence. Summarise the highest successful size, the failure stage for any limits encountered, and whether the smaller crop or smaller input recovered on that device. If the full-size JPEG fails, step through smaller input sizes such as 10 MP, 8 MP and 6 MP and record the largest passing and smallest failing workloads, source and crop dimensions, and failure stage. If 12 MP succeeds, report it as a tested passing input. The 72 MiB simulation demonstrates the policy and fallback. The run measures crop, descriptors and a limited preview, so its timings cannot establish a production resource ceiling.

## Automated smoke tests

```sh
cd experiments/phone-photo
npm ci
npx playwright install chromium webkit
npm test
```

These tests run in desktop Chromium and desktop WebKit with an iPhone profile. They cover geometry, worker completion, cancel and retry, deterministic budget recovery, a corrupt image and requests visible to browser automation.
