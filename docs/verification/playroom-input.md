# Playroom input verification for #17

## Local software coverage

Playwright drives the seeded table through Puzzle Setup. Its mouse and touch tests cover correct placement, quiet misses with an unchanged save, keyboard selection and cancellation, and carry feedback with reduced motion. Chromium touch emulation checks the 12 px shelf-control padding, 24 px lift and edge boundary, 120 ms hold, 8 px movement, rejection of large contacts, cancellation on early second contact, and continued ownership after pickup. The palm size heuristic uses a contact at least 28 px across both axes or 44 px across either axis. Verify reported contact sizes on each physical browser before tuning it.

In Playroom, a touch that holds no piece and has stayed within 8 px for 250 ms does not stop another finger from selecting, dragging or placing. A tap beside it needs it to stay still, and a tap on the board must also lift within 500 ms. These timings are untested on hardware. Record missed and accidental placements with a resting hand, noting where it rests.

To diagnose a resting-hand failure, open a test or preview build in a Safari tab with `?touchlog` added to the address and screenshot the log after the failure. The log shows each touch's place, size, eligibility and the gesture owner. It is not stored or sent.

A carry uses the existing cut outline for placement. A missed carry returns to its original shelf position. The current fixed table has no pan or zoom to hand off to on an early second contact.

## Physical validation tracked in #69

The software changes in [#17](https://github.com/smartalex32/Pieceglade/issues/17) use browser tests for verification. Physical hardware comparisons and participant sessions are tracked in [#69](https://github.com/smartalex32/Pieceglade/issues/69) and feed final device verification in [#48](https://github.com/smartalex32/Pieceglade/issues/48).

- **Lift, movement and palms.** On physical iPads, recruit children aged 4–7 and adults. Counterbalance 6 px and 8 px pickup variants with the same 24 px lift and 120 ms hold. Record device, OS, browser/PWA mode, orientation, build, variant, misplacements, accidental pickups and whether participants can see and aim the lifted piece. Include free play with a resting hand and starts near each edge. Measure accidental palm grabs per ten minutes against the target of fewer than one.
- **Tap completion.** With young and motor-impaired players, time both input methods on comparable 12- and 48-piece cuts. Alternate the input order, record completion and assistance per participant, and report each tap-to-drag time ratio against the under-2× target.
- **A3 geometry.** A3 is automated and has no participant requirement. This slice exercises valid and invalid homes through the shipped controls. When neighbour joining, rotation and snap settings are available, generate adjacent and non-adjacent cases with offsets and rotations at every snap setting. Record seed, grid, offsets, rotation, and expected and actual outcomes. Any invalid join or placement fails the criterion.
- **A14 accessibility.** Recruit physical-device assistive-technology users, including blind and low-vision VoiceOver users, Switch Control users, keyboard users and left-handed players. Ask them to locate a piece, place it, recover from a wrong target, and resume the table. Include a 24-piece VoiceOver completion task and ask participants to describe where pieces went. Repeat the relevant tasks with the system’s reduced-motion preference enabled. Record device and software versions, access settings, task completion, assistance, focus and announcements, and any motion or reach barriers.
