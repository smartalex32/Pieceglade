# Save the Guest table in IndexedDB

Accepted for [issue #6](https://github.com/smartalex32/Pieceglade/issues/6).

Store one versioned Guest table record. Each successful placement writes the complete four-piece state and retains the previous valid snapshot in the same transaction. Await transaction completion before showing the move as placed. A checksum catches snapshot damage. The engine, artwork and grid identifiers make incompatible snapshots detectable. Selection and pieces still in flight are transient.

Compare the revision inside each write transaction. A tab with a stale revision can keep its in-memory table and must reload to write again. An explicit clear replaces both snapshots with an empty record and advances the revision so older tabs cannot restore a cleared table. A successful replay gets a new attempt ID and shelf order. Reopen explains the last saved move and allows restoring the earlier copy with confirmation, keeping the replaced snapshot recoverable. A finished attempt remains available as an artwork reveal.

For this four-piece path, verify an actual Chromium process kill during a held piece after an acknowledged placement. Wider crash recovery and physical Safari retention have separate acceptance criteria.

## Local profiles

Issue #8 keeps the existing Guest key and save format. Named players own independent table records keyed by a stable profile ID. The roster and last selected player share the same IndexedDB store, so profile limits and unique names are checked inside the write transaction. Keeping Guest moves the whole record, including the earlier copy, and advances the revision of the empty Guest record in that transaction. Older tabs cannot write progress back into the emptied Guest slot. Selection is local to each open tab, and the last successful choice is used on reopen.

Issue #9 stores appearance preferences on the profile and Guest appearance in the roster. Appearance supplies the mascot and reward defaults. Explicit choices persist across appearance changes. Optional age suggests a starting appearance and help preferences. Editing these fields updates only the roster, and the existing four-piece table still uses its fixed rules.

## Multiple attempts per player

[Issue #15](https://github.com/smartalex32/Pieceglade/issues/15) keeps the active table key and adds a sibling archive key for each player in the same schema-1 store. Each archived attempt keeps its current and earlier snapshots. Timestamps belong to the surrounding record, outside the engine-specific checksums. Moves write only the active key. Starting another board or resuming an archived board moves the pairs in one revision-checked transaction. Keeping Guest transfers both keys in the profile transaction. An unreadable archive blocks changes to that archive and leaves valid active progress writable.

Home reads records without migrating them. An unfinished board moves to Paused after 90 full days without activity. Explicit resume updates its last activity even when the player leaves without a placement. Legacy boards with unknown activity remain visible.

## App updates

[Issue #41](https://github.com/smartalex32/Pieceglade/issues/41) checkpoints the save store in a single IndexedDB transaction before Home asks a waiting service worker to activate. The checkpoint includes unknown save keys. It excludes photo assets and photo table snapshots, whose piece colours are derived from the image. Live photo saves use the same IndexedDB store. Play and writes hold shared locks, and an explicit update requires the exclusive lock and agreement from the open Home tabs. Without Web Locks or agreement, native service worker waiting remains available.

The boot gate also handles native activation. Its journal records the safety copy and the applied save migration version. This migration only commits the version marker because both released puzzle engines and the attempt archive already use the same store format. An aborted migration leaves the pre-migration records intact. Retry uses the existing checkpoint, preserving any subsequent writes. The safety copy stays on the device and is refreshed before the next explicit update.
