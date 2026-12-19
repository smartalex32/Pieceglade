# Render the first guest puzzle with SVG

Accepted for [issue #5](https://github.com/smartalex32/Pieceglade/issues/5).

The four-piece guest table uses native HTML controls over SVG and a 1,200 × 900 logical board. The fixed cut in engine version 1 uses complementary edge paths. Pointer input maps from the viewport to board coordinates, and tap placement uses the same piece-to-slot rule. The placed pieces are transient until guest resume is implemented in #6.

Use the physical measurements from #2 to decide how to render larger tables. Treat the fixed cut as its own version when adding seeded cuts for the wider catalogue.
