# Public share previews on GitHub Pages
Static HTML is served on the existing **gh-pages** branch, `/t/<ID>/`.
`/t/known.json` schema 2 drives the client. Never advertise metadata that
was not present in the public library or a verified public recording/album
page. Missing covers omit the image. An unknown ID still opens the existing
`/t/?id=<ID>` fallback but cannot have a distinct crawler preview.

To refresh after a catalog change, use the same pinned public commit for
both metadata manifests, and run in a gh-pages checkout:

1. Fetch only the two JSON metadata files (`custom_tracks.json` and
   `list_v2.json`) from the owner repository at that commit, into a temp
   location. The static generator never fetches media.
2. Run `python scripts/refresh-public-metadata.py --catalog /tmp/custom_tracks.json`.
   It checks missing public official recording metadata only; previous
   verified records are retained. For uploads with no track art but a verified numeric parent album, use
   `--album $(node scripts/needed-public-albums.mjs /tmp/custom_tracks.json /tmp/list_v2.json)`.
   Existing album snapshot entries are skipped; no album membership is guessed.
3. Run `node scripts/generate-track-pages.mjs /tmp/custom_tracks.json /tmp/list_v2.json SOURCE_SHA`.
4. Run `node --test scripts/test-track-previews.mjs`, and
   `python scripts/check-track-pages.py`. Review the incomplete/unavailable
   lists and the diff before committing only the generated pages, manifest
   and metadata snapshots to gh-pages. Re-running unchanged inputs must
   produce no file changes.

The inherited selection mirrors YMM's current virtual upload/storage-ID
membership, using only titles, artist IDs/names and public cover references.
No requester credentials, audio URLs, registration service, Vercel calls
or user data are used. Standard official tracks outside this public
catalog need pre-generated public metadata before a static preview exists.
