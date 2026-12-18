# SmetaMaster — Roadmap (versions 4+)

Deferred from release 3 by owner rule: low-priority review remarks and new
feature requests are recorded here, not in the release. Release 3 ships the
high- and medium-priority review fixes only (see the release PR review table).

## Deferred review remarks (low priority)

- **Device testing protocol (TZ §12, ACC-01/02, NFR-01).** Install to the
  home screen, offline launch and PDF sharing from a real phone need a manual
  pass on physical devices — automated coverage cannot substitute it
  (source: APP_REVIEW.md, request 13).
- **Shipping hygiene.** Attach the §12 protocol with real devices to the
  delivery; keep `dist/` out of source archives or publish checksums
  (source: APP_REVIEW.md, request 13).

## New features ("what to add")

- **Painting calculator (PA-T03-US, ≈ $952 acceptance case).** Release R3
  scope per TZ; not required for the MVP (source: APP_REVIEW.md, request 14).
- **Local diagnostics ANA-01 (opt-in counters, purge).** Not present in the
  build; confirm whether it ships at all (source: APP_REVIEW.md, request 15).

## Engineering backlog (from the release 3 work)

- **axe-core coverage could widen** beyond the main screens (PDF screen is
  excluded — it renders into an iframe; ResultScreen editing paths could get
  per-state audits).
- **RoomScreen is still the largest screen** (~430 lines after extracting the
  calculator forms); a further split of the opening-group editor is possible
  if it keeps growing.
