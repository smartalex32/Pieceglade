# Version exact grid cuts independently of the table save schema

[Issue #14](https://github.com/smartalex32/Pieceglade/issues/14) adds a seeded cut for the size picker. Just play opens the size picker. Starting the four-piece starter with turning off and reopening existing engine v1 saves still use the fixed four-piece SVG cut. Engine v2 binds the catalogue artwork version (the versioned artwork ID), grid, and unsigned 32-bit seed. Both engines use a 1,200 × 900 board.

Engine v2 defines boundaries in integer units of 1/1024 board pixel. Each interior edge has one signed tab depth derived from its index and the versioned inputs. Adjacent pieces traverse the same path in opposite directions. The descriptor digest covers boundaries and shared edges before Canvas rendering. Keep the generator and its interpretation stable for this version when introducing future cut algorithms.

IndexedDB stays at schema 1. V1 checksums retain the original six-field payload. V2 adds artwork version and seed to that payload. A save retains the latest and earlier valid snapshots, and can recover a v1 snapshot from a v2 table. The persisted shelf permutation determines the opening order after reload. Replay keeps the cut and rotates the shelf order for a fresh attempt.

The Canvas table exposes one board target with pointer hit testing and keyboard row and column movement. Playroom uses the saved order to scatter full-size loose pieces on tablets and to refill eight shelf positions on phones. Rotation only reflows the layout. Mix up writes the changed `TableAttempt.order` through the same persistence path as placement, with the attempt ID, cut and placed pieces preserved. The shelf remains bounded to eight loose pieces in Studio and Workshop until their tray controls are introduced. The size preview shows the selected cut uniformly fitted to the artwork frame, with piece body dimensions at that fit. Physical renderer feasibility is tracked in #2 and the device benchmark in #61.

## Hand-cut (engine v3)

[Issue #176](https://github.com/smartalex32/Pieceglade/issues/176) makes engine v3, Hand-cut, the cut for every new seeded puzzle: the size picker, photo puzzles, Change size and Journal replay. Resume, New shuffle, restore from backup and Journal records keep the engine version they were saved with, so v1 and v2 regenerate unchanged. Grid IDs, boundaries, tab signs and depth ranges are shared with v2.

Each interior edge is a round knob whose position, lean, head, neck and side sway come from the cut key and edge index, in integer units. Widths follow the shorter piece side. Larger Workshop tabs keep the v2 bulge, 0.217 to 0.270 of that side. After a device trial found knobs flat at low counts, standard-tab grids stand 0.214 to 0.250 instead of v2's height, with tray padding of 0.29 rather than 0.24. Draft preview builds of v3 cut those grids shallower, so a puzzle saved on one regenerates with the taller knobs. v3 had not been released, and v1 and v2 are unaffected. Tests freeze both engines' geometry and hold the narrowest wall between two sides of a piece to a tenth of the shorter side across the variation ranges.

The one exception is the four-piece starter with turning off (Just play and the first sticker). It is the hand-authored v1 cut and its own board, not a generated one, and stays as it was.

A build that predates v3 cannot read a v3 save or backup entry. Schema and backup format versions are unchanged.
