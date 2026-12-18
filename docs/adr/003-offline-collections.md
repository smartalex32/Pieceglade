# Store optional art in collection caches

Accepted for [issue #13](https://github.com/smartalex32/Pieceglade/issues/13).

The build derives a static manifest of full pictures and thumbnails from the catalogue. It uses the asset byte lengths for download sizes and progress and uses integrity hashes when fetching. The installer continues to cache Dino Valley and the app shell. Optional art enters Cache Storage through an explicit download.

The active service worker owns downloads and removal across tabs. An interrupted download keeps verified files for retry. Removal cancels an active download and waits for its final write before deleting its cache. A collection is on-device once all its files are present. An individual picture can be played offline once both its files are present. These checks read Cache Storage, which can be cleared by the browser independently of player data.

The worker keeps collection caches with an unchanged manifest when a new shell activates. A changed collection needs a fresh download. Collection operations touch only the corresponding artwork cache. Player data and search stay in their existing local stores and memory.
