# SmetaMaster — Roadmap (post-release-4 leftovers)

Deferred work recorded by the owner rule: low-priority review remarks and
new feature requests live here, not in a release. Release 4 shipped the
paint/putty calculator (PA-T03-US, PR #18) and the procurement list, room
templates and price CSV import/export (PR #19) — the items marked done
below; everything else stays deferred.

## Deferred review remarks (low priority)

- **Device testing protocol (TZ §12, ACC-01/02, NFR-01).** Install to the
  home screen, offline launch and PDF sharing from a real phone need a manual
  pass on physical devices — automated coverage cannot substitute it
  (source: APP_REVIEW.md, request 13). **Status: still with the owner** —
  it is the only open follow-up of release 3 (review remark 6).
- **Shipping hygiene.** Attach the §12 protocol with real devices to the
  delivery; keep `dist/` out of source archives or publish checksums
  (source: APP_REVIEW.md, request 13). `dist/` ships in the release zip by
  the owner's explicit instruction.

## New features ("what to add")

- ~~**Painting calculator (PA-T03-US, ≈ $952 acceptance case).**~~ **Done in
  release 4** — shipped with the putty stage in PR #18.
- **Local diagnostics ANA-01 (opt-in counters, purge).** Not present in the
  build; confirm whether it ships at all (source: APP_REVIEW.md, request 15).

## Shipped in release 4 (was on this roadmap)

- ~~Painting calculator~~ — PR #18 (paint + putty, PA-T03-US verbatim).
- ~~Procurement list (список закупок)~~ — PR #19, CSV export.
- ~~Room templates~~ — PR #19, Dexie schema v6.
- ~~Price CSV import/export~~ — PR #19.

## Engineering backlog (from the release 3 work)

- **axe-core coverage could widen** beyond the main screens (PDF screen is
  excluded — it renders into an iframe; ResultScreen editing paths could get
  per-state audits).
- **RoomScreen is still the largest screen** (~430 lines after extracting the
  calculator forms); a further split of the opening-group editor is possible
  if it keeps growing.
