# Pieceglade backup format v1

A `.pgbackup` file is UTF-8 JSON. It contains readable data and may contain readable photo images. Pieceglade creates it locally as a browser download. It excludes the household PIN, cached collection images, update checkpoints, and calculated totals.

## Envelope

The required fields are `format` (`"pieceglade-backup"`), `version` (`1`), `createdAt` (UTC ISO 8601 datetime), `scope`, `entries`, and `checksum`.

| Scope | Selection |
| --- | --- |
| `{"kind":"everything"}` | Guest and all named players |
| `{"kind":"player","player":…}` | One player ID, or `null` for Guest |
| `{"kind":"puzzle","player":…,"artwork":…}` | One player's attempts and other records for a single artwork, across cuts and sizes. Artwork is `null` if the selected photo was omitted. |

Every entry contains `kind`, `owner`, `id`, `data`, and `checksum`. A named player's ID or `null` for Guest identifies ownership. A photo's owner is its original creator even if only another player's progress for that family photo is included. A family photo can have an owner ID without a corresponding player entry. Everything backups with photos include permitted family crops kept after a profile is deleted, even when no surviving record references the photo. A scoped backup includes another player's family crop only when a record in that scope references it. A deleted owner's uncropped originals and photos excluded by their backup permission stay out of the file.

| Kind | ID | Data |
| --- | --- | --- |
| `device` | `null` | Whole device only. The `active` player ID or `null` for Guest. Owner is `null`. |
| `player` | `null` | Named `profile`, or Guest fields `look`, `play`, `recentGrids`, `accessibility` when set. `favourites` holds in-scope artwork IDs. |
| `attempt` | Attempt ID | `current` board snapshot, `previous` recovery snapshot or `null`, optional `created` and `touched` timestamps in epoch milliseconds, and `onTable`. Snapshots keep the existing table format and checksum. Sessions live under `activity.sessions`. |
| `completion` | Attempt ID | Existing completion record, including saved activity and sessions where present. Legacy finished boards get a completion with an unknown finish date. |
| `achievements` | `null` | Existing achievement evidence fields `awards` and `collections`, plus optional `removedPhotos` for device and player scopes. |
| `photo` | Artwork ID | `crop`, `source`, `turns`, `number`, `visibility`, `grid`, optional `createdAt`, and image data URLs for `master`, two `thumbnails` and optional `original`. |

Live photo artwork references in attempts, favourites, completions and award evidence have matching photo entries. When an otherwise visible photo is excluded, its boards and favourites are omitted. Its eligible completion and evidence can survive as historical records using a stable `omitted-photo:<32 lowercase hex digits>` artwork grouping ID derived from the local artwork ID. Repeated finishes for an omitted photo keep the same group within or across exports. Distinct photos retain separate groups. The grouping value carries no photo bytes or title and is not used to resolve image data. An omitted completion keeps its attempt ID and has `photoDeleted: true`. If #43 merges such a completion with one that has its original definition, it should preserve the original definition. A shared photo brought in as another player's dependency carries the crop and thumbnails. Only a backup that includes the photo owner's own records can carry that owner's permitted uncropped original.

## Integrity and restore

Use the existing `hashText` checksum from `src/seeded-cut.ts`. It starts at 2166136261 and for each JavaScript UTF-16 code unit XORs the unit into the accumulator and multiplies by 16777619 modulo 2³². Format the unsigned result as eight lowercase hexadecimal digits. The algorithm checks for accidental damage.

- An entry checksums `JSON.stringify([kind, owner, id, data])`.
- The envelope checksums `JSON.stringify([{format, version, createdAt, scope}, entries.map(entry => entry.checksum)])`. Build the first object in the listed field order and keep file entry order. Preserve the parsed property order inside `scope` and entry data when verifying before normalization.

Issue #43 owns validation and restore. The independent entry checksums allow it to report individually intact records after damage. Validate types, scope, ownership, references and the nested save schema before using any entry. Rebuild totals from validated source records after merge.
