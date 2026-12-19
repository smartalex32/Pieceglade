# Safari storage trial

This temporary harness for [Pieceglade #4](https://github.com/smartalex32/Pieceglade/issues/4) exercises a synthetic, versioned IndexedDB save in a Safari tab and as a Home Screen web app. Each move writes immediately and the screen acknowledges it after the transaction completes. The save ID, move count and timestamp let an observer compare exact values across launches. The harness has no telemetry or server-side save handling.

If the save is absent, both a clean first launch and a launch after clearing storage show the same recovery options. A storage read error gets its own retry state. **Restore from a backup** reads the local JSON fixture, previews its contents and writes only after confirmation. Both restore and start fresh atomically check that the slot is still empty. The fixture format is specific to this trial.

## Serve the trial

Run this from the repository root for local checks:

```sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory experiments/safari-storage
```

Open `http://localhost:8765/`. On a physical iPad, serve the static files over trusted HTTPS. A LAN HTTP URL can invalidate the offline and install checks. Deploy only these files to a disposable origin:

- `index.html`, `style.css`, `trial.js`, `storage.js`, `sw.js`
- `manifest.webmanifest`, `icon-192.png`, `icon-512.png`, `recovery-fixture.json`

Serve `/` as `index.html` without redirects to another origin, use JavaScript MIME types for modules and the service worker, and serve the manifest as `application/manifest+json`. Keep the same origin, URL and build available for the entire run. Site-data removal affects the test origin, so give the trial its own hostname. Keep a second disposable origin ready if the first setup shares saves across launch modes. HTTPS hosting is required before the hardware run can start.

## Seven-day physical Safari protocol

Use a real iPad and regular Safari. For a comparison with more than one device or Safari version, repeat the full schedule on each. Record the baseline in both arms on **Day 0**, then compare once on **Day 7**. Record the actual elapsed time and check-in date.

### Day 0 baseline

If both saves already exist, keep them. Open each original entry point and tap **Check save and storage status** once. Record each fresh **Last save read (UTC)**, the persistence status, and the displayed save ID, move count and updated timestamp. Use that pair of readings as the new baseline. Record any earlier observations separately.

1. Record the device model, OS build, Safari version (or the OS build if Safari has no separate version display), available device storage, deployed commit and exact URL. Save the fixture to Files outside Safari storage and confirm it is available locally. In the regular Safari tab, capture the empty screen before touching either recovery button.
2. From that tab use **Share → Add to Home Screen**, enable **Open as Web App** if shown, and tap **Add**. Open the icon and capture the empty screen and launch mode before creating a save. Record the physical launch route separately from the on-screen display-mode signal.
3. In the tab tap **Request persistence**, capture the result and current status, then tap **Start fresh** and record two test moves. Wait for the saved acknowledgement and record the ID, count and timestamp. Relaunch the icon and inspect the save before writing. If it sees the tab save, capture the sharing and start the standalone arm on the second origin with the same build. Record the origin difference with the results. In the standalone arm request persistence and make one test move after starting fresh. Capture both arms' final baselines.
4. Close and reopen the tab and force-quit and reopen the standalone app. Capture both records before any new writes. Once each arm shows **Ready for offline test**, use Airplane Mode and confirm Wi-Fi is off. Reopen each arm and check the recorded save and shell. Capture the outcome and reconnect. If any check fails, record what loaded, the visible error, and whether an online retry changed the result.

### Day 7 comparison

- Leave both arms unused between the baseline and follow-up. Use the device normally otherwise. Log calendar days on which regular Safari was used, every trial visit or interaction, OS updates, storage changes, reboots, and site-data clears. Keep the device clock on real time.
- For each arm, open its original entry point with a new browser tab or after force-quitting the Home Screen app. Wait for a **Last storage status check (UTC)** timestamp from this launch and either a fresh **Last save read (UTC)** timestamp or **Read failed**. If the save check shows **Read failed**, record it as a failed observation with the visible error and storage status before retrying. Record the first save state and persistence status before tapping any in-page control. Close the tab and force-quit the Home Screen app after recording. Compare the ID, count and timestamp to baseline. Keep the original persistence request result in the Day 0 log, since the screen reports requests only for the current launch.
- If a save is unexpectedly absent, capture the screen and diagnostics. Record the cause as unknown unless independently observed. Record online retry or recovery as a separate control after capturing the missing state. If reseeding is necessary, label the new baseline and assign subsequent observations to that save.
- Record the elapsed time and any trial visits since baseline. Interpret the result for this device, OS build and observation window. Safari-use days and interactions matter when interpreting retention.

### Controlled clear and recovery

After the final retention observations, test controlled loss on the disposable origin in each mode. Alternatively, use a separate disposable trial on Day 0 to get early recovery evidence.

1. Capture the retained save, then close other trial windows. In Safari's website data settings remove only the trial hostname if the device offers a targeted removal. Reopen online. Record exactly what was removed and which context lost access. If that action leaves the installed app's save intact, record that result. Use Safari Web Inspector attached to the target tab or Home Screen app to run `indexedDB.deleteDatabase("pieceglade-safari-storage-trial")` as a separate controlled removal. Wait for the request to succeed and reopen. This control removes only the database.
2. Capture the empty screen and compare its message and actions with the same context's Day 0 first launch. Confirm that the screen gives no diagnosis and offers both recovery paths.
3. Choose **Restore from a backup**, pick the fixture from Files and capture the preview. Confirm the restore and relaunch. Capture `recovery-fixture`, 17 moves and `2026-01-01T00:00:00.000Z` after relaunch. If a save appears during confirmation, expect the harness to preserve it and ask you to check the current save. On a separately cleared context, choose **Start fresh** and confirm a new ID at zero moves.

### Evidence log

Keep the log and screenshots outside both trial origins. Include device, OS build, Safari version, free device storage, deployed commit, exact URLs and any deviations in the log header. Take screenshots immediately before an action when the pre-action state matters. Record unexpected loss before restoring. Use screen recordings for clear/restore or force-quit sequences if screenshots leave the order unclear.

| UTC timestamp / elapsed day | Device and arm / URL / launch route | Event and connection | Persistence status / request result | Origin usage / quota | Save ID / moves / updated UTC or error | Evidence filename / notes |
| --------------------------- | ----------------------------------- | -------------------- | ----------------------------------- | -------------------- | -------------------------------------- | ------------------------- |
|                             |                                     |                      |                                     |                      |                                        |                           |

The estimated usage and quota describe the origin and may include the offline cache. A reported grant describes current storage policy, without guaranteeing retention. If both the save and the offline shell are gone, an offline launch may fail before the recovery screen can display. Relaunch online and record that outcome separately. First visits and cleared data have the same observable save state when no record remains. Clearing the database on purpose establishes the recovery behavior. It supplies no evidence about why or when Safari would remove that database by itself.

Story 60 and A7 describe production puzzle resume after force termination during a drag or join, with at most two seconds of moves lost under writable storage. The trial measures persistence of acknowledged synthetic writes on relaunch. Production A7 requires the real puzzle implementation and a separate timed test.

[Pieceglade spec #1](https://github.com/smartalex32/Pieceglade/issues/1) · [Recovery and restore board, PDF page 38](../../docs/design/pieceglade-final-design-screens.pdf) · [Apple iPad installation steps](https://support.apple.com/en-gb/guide/ipad/ipad8f1f7a29/ipados) · [WebKit storage policy](https://webkit.org/blog/14403/updates-to-storage-policy/)

## Local verification

With the local server above running, use Playwright with installed Chrome, or install the bundled WebKit for a second engine check:

```sh
trial_tools="$(mktemp -d)"
npm install --prefix "$trial_tools" playwright@1.66.1
NODE_PATH="$trial_tools/node_modules" node experiments/safari-storage/smoke.cjs
"$trial_tools/node_modules/.bin/playwright" install webkit
NODE_PATH="$trial_tools/node_modules" ENGINE=webkit node experiments/safari-storage/smoke.cjs
```

The smoke test covers the empty screen, persistence request feedback, first save, concurrent moves, exact resume and offline reload. It also compares controlled database removal with first launch, checks invalid and cancelled imports, checks that restore cannot overwrite a save from another tab, and verifies exact fixture recovery after reload. The bundled WebKit check runs the browser-tab flow. The physical install, Safari policy observations and seven-day results remain pending.
