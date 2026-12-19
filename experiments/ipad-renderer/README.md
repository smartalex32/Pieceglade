# Pieceglade iPad renderer experiment

This standalone PixiJS/WebGL experiment for [issue #2](https://github.com/smartalex32/Pieceglade/issues/2) draws 4,000 movable pieces cut from synthetic 4:3 artwork. Its deterministic 80 × 50 geometry uses the spec's 1,200 × 900 board coordinates. It measures free-piece movement and camera gestures. Production puzzle joins, saves and the A6 soak belong to [spec #1](https://github.com/smartalex32/Pieceglade/issues/1).

## Run

Use Node.js 22.12+ or 24+. From the repo root:

```sh
cd experiments/ipad-renderer
npm ci
npm run build
npm run preview -- --host 0.0.0.0 --port 4173 --strictPort
```

Open `http://localhost:4173/` on the build machine or `http://<build-machine-LAN-IP>:4173/` in Safari on an iPad on the same network. Wait for “4,000 pieces” before starting a frame trace. The printed server address or firewall settings may be needed for the LAN connection.

- Drag empty table space to pan. Pinch to zoom or use the mouse wheel. Shift-drag pans with a mouse.
- Drag a piece to move it. A touch-held piece follows 24 CSS px above the finger. Tap **Fit** to return to the initial camera.
- **Full** keeps textured cuts at every zoom. **Simplify when distant** uses solid-colour rectangular sprites below 15 CSS px per piece width and switches back to textured cuts above that threshold. Both modes keep the 4,000 sprites and all atlas tiles resident.
- Start and stop recording with **Start trace** and **Stop trace**. Save **Export summary** (JSON) and **Export CSV** before starting another recording or reloading. The app retains one trace in memory. After context loss, export whatever survived and log the incident.
- The default backing resolution uses the device pixel ratio up to 2. Add `?dpr=1` for a separate lower-resolution diagnostic run. Add `?detail=auto` to start in **Simplify when distant**.

The atlas allocates sixteen 2,048 × 2,048 RGBA8 render textures, equivalent in area to one 8,192 × 8,192 texture. Padding and unused slots are included in the 256 MiB allocation. Tiles are filled with one reusable canvas upload and a synthetic artwork canvas. The 256 MiB value excludes staging, render surfaces, browser overhead and driver allocations. Measure the load phase as well as the interactive phase.

## Physical iPad protocol

Suggested test pair: [iPad (9th generation, A13)](https://support.apple.com/en-us/111898) and [iPad Air 11-inch (M2)](https://support.apple.com/en-us/119894). If using other models, record the actual hardware and classify the older/newer cohorts. These are candidates for the feasibility test.

1. Record the commit, device model and identifier, iPadOS version and build, Safari version/build, date, time zone, orientation, refresh-rate or frame-rate settings, power mode, whether charging and whether the device was warm. Record profiler attachment, detail mode, URL and backing resolution. Use landscape, one foreground Safari test tab, Low Power Mode off and default resolution for the initial comparison. Keep these conditions matched across runs.
2. On each device run both **Full** and **Simplify when distant**, with a fresh page load for each. Let the page render for 30 seconds before the frame trace. Repeat a two-minute route twice per trace with an external timer. Start at **Fit**. Spend roughly 30 seconds panning at fit, 30 seconds pinching into textured zoom and back, 30 seconds moving pieces at textured zoom, and 30 seconds panning and moving pieces at fit. Use **Fit** between passes to recover the same camera. Keep Safari foregrounded, stop the trace after the second pass and export both files. In the adaptive run, check that the overlay shows **Simple** at fit and **Textured** when zoomed in.
3. Evaluate the newer device's Full run against 60 FPS and the older device's Simple run against 40 FPS using the complete intervals in each timed, continuously active segment, including frames where no input arrived. Take FPS as interval count divided by elapsed interval time. Start the external timer at **Start trace**, record segment bounds relative to that timer, and match those bounds to the CSV `elapsed_ms` column, which is relative to **Start trace**. Count a row only when both its start (elapsed minus interval) and its end fall within the segment. Start moving after the trace has seen its first frame. The delay from **Start trace** to that frame is reported separately as `firstFrameOffsetMs`. Use JSON `byDetailAndMotion` only to diagnose differences between delivered input types and pauses. Repeat any segment with too little active input. If pinching crosses the detail threshold, report the samples on each side separately. Report pan, pinch and piece-move samples, plus separate textured and simple statistics for the adaptive run. Use CSV filtering by motion within a detail mode for diagnostic breakdowns only. Quote average FPS, p95 and worst frame interval, counts above 25 ms and 50 ms, and any visible stalls, context loss, unexpected reloads, process terminations or crashes. Re-run if the trace was interrupted by a tab switch, accidental rotation, lock or dropped samples. Retain failed traces as evidence. Keep default-resolution results separate from the DPR 1 diagnostic.
4. Take the main frame-rate run without a remote inspector. Collect a separate, matched profiling pass with [Safari Web Inspector Timelines](https://webkit.org/web-inspector/timelines-tab/), using Layout & Rendering and Frames to check rendering behaviour and Memory for page memory if supported. Preserve the exported timelines and label the attached run. App FPS measures requestAnimationFrame cadence. CSV submit time measures the JavaScript call to Pixi render, and it excludes asynchronous GPU work. The CSV detail and motion columns describe the frame at the end of each interval. Motion is tagged only when an input changes the camera or a piece between draws. A stationary held pointer is idle. A trace stores up to 250,000 intervals.

### Peak memory

Connect the iPad to a trusted Mac and use Xcode Instruments with a device-wide process memory recording, for example Activity Monitor where the connected device exposes it. Select a physical-footprint counter if available and record the exact instrument, counter, sampling interval and units. Record the Safari and WebKit WebContent/GPU processes when visible. Limit other tab and GPU activity so process changes can be attributed with more confidence. For unavailable counters or process attribution, preserve the available data and label the gaps.

Start recording on a blank Safari tab before opening the experiment. Record a short blank-tab baseline, then capture allocation from navigation through **ready**, the warm-up and the full exercise. Preserve the trace and note the approximate timestamps for navigation, ready and phase changes. Record startup and interactive peak samples separately, with values per process and blank-tab baselines. If processes restart, note the timestamp and PIDs. Include any relevant jetsam or crash log from the device. Stop the memory trace before JSON/CSV export so export allocations stay outside the run.

A provisional planning ceiling is **512 MiB incremental attributable process footprint**, including startup. This allows 256 MiB for the atlas, about 66 MiB for the artwork canvas, 32 MiB for staging and its GPU upload, and the balance for framebuffers, browser and driver overhead. Evaluate it against simultaneous samples relative to the matching blank-tab baseline when the counters and process attribution support that calculation. Aggregate process footprint is a measurement proxy and can include shared or unrelated allocations. Report per-process data alongside it. Page memory and the atlas byte calculation are partial evidence when device-wide footprint cannot be measured. Agree on the production ceiling after the device runs establish repeatable peaks and sufficient operating headroom on the oldest supported hardware.

### Evidence to record

| Run             | Model, OS and Safari | Build, mode and resolution | Mean FPS / p95 frame ms / worst ms | Startup / exercise memory peak and counter | Crashes or stalls | Trace files |
| --------------- | -------------------- | -------------------------- | ---------------------------------- | ------------------------------------------ | ----------------- | ----------- |
| Older, Full     | Pending              |                            |                                    |                                            |                   |             |
| Older, adaptive | Pending              |                            |                                    |                                            |                   |             |
| Newer, Full     | Pending              |                            |                                    |                                            |                   |             |
| Newer, adaptive | Pending              |                            |                                    |                                            |                   |             |

Add the recommended device floor, renderer settings and memory budget alongside the actual traces. Keep the issue #2 feasibility result separate from A6, which requires a 30-minute production run at 60 FPS within the agreed memory budget on target iPads.

## Local verification

The production build and a macOS headless Chrome smoke check passed. The browser check verified textured canvas pixels, the distant-mode transition, wheel and two-pointer zoom, pan, a moved piece, and both trace exports. Physical iPad performance, startup and exercise memory peaks, and the production soak remain pending.
