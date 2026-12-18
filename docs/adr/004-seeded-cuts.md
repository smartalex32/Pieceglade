# Version exact grid cuts independently of the table save schema

[Issue #14](https://github.com/smartalex32/Pieceglade/issues/14) adds a seeded cut for the size picker. Just play and existing engine v1 saves still use the fixed four-piece SVG cut. Engine v2 binds the catalogue artwork version (the versioned artwork ID), grid, and unsigned 32-bit seed. Both engines use a 1,200 × 900 board.

Engine v2 defines boundaries in integer units of 1/1024 board pixel. Each interior edge has one signed tab depth derived from its index and the versioned inputs. Adjacent pieces traverse the same path in opposite directions. The descriptor digest covers boundaries and shared edges before Canvas rendering. Keep the generator and its interpretation stable for this version when introducing future cut algorithms.

IndexedDB stays at schema 1. V1 checksums retain the original six-field payload. V2 adds artwork version and seed to that payload. A save retains the latest and earlier valid snapshots, and can recover a v1 snapshot from a v2 table. The persisted shelf permutation determines the opening order after reload. Replay keeps the cut and rotates the shelf order for a fresh attempt.

The provisional Canvas table exposes one board target with pointer hit testing and keyboard row and column movement. Its shelf displays the first eight unplaced pieces and refills in saved order. The size preview shows the selected cut uniformly fitted to the artwork frame, with piece body dimensions at that fit. Physical renderer feasibility is tracked in #2 and the device benchmark in #61.
