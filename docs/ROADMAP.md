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

## Shipped in release 5 (Payhip sales shape)

- ~~Demo mode as a build flag~~ — PR #21 (VITE_DEMO, DEMO_LIMITS, separate
  demo database, DEMO PDF watermark, buy banner).
- ~~Install screen, About screen, tablet layout~~ — PR #22.
- ~~Demo/full build scripts (`build:demo`/`build:full` into dist-demo/ and
  dist-full/), variant service-worker cache names
  (`smetamaster-cache-5-demo-<hash>` / `smetamaster-cache-5-full-<hash>`)~~ —
  release-5 stage 3, this PR.
- ~~Version «5» (bare number per the owner rule), README "Builds & selling"
  with the reviewer acceptance checklist~~ — release-5 stage 3, this PR.
- ~~Shippable archives SmetaMaster-v5-demo.zip (dist-demo + INSTALL-HOSTING)
  and SmetaMaster-v5-full.zip (sources + dist-full)~~ — release-5 stage 3,
  this PR.

## Shipped in release 6 (fix release, renumbered from 5.1)

- ~~Demo PDF watermark on the room-result screen: one
  `maybeAddDemoWatermark` gate across every PDF path~~ — PR #24.
- ~~Demo project duplication gated by the demo limits like «New»~~ — PR #24.
- ~~Stabilized the flaky backup-encryption test~~ — PR #24.
- ~~Version «6» per the owner's bare-ordinal rule (the compound «5.1» was a
  one-off exception the owner reverted; the renumbering changes the number
  only, no content changes); SW cache names `smetamaster-cache-6-demo-<hash>` /
  `smetamaster-cache-6-full-<hash>` (variant distinction unchanged)~~ —
  this PR.
- ~~Rebuilt and re-shipped the archives SmetaMaster-v6-demo.zip and
  SmetaMaster-v6-full.zip from the renumbered codebase~~ — this PR.

## Shipped in release 7 (stages A–D)

Release 7 shipped in four stages, each merged to `main` separately:

- ~~Stage A — the first minute and blocking bugs: quick estimate, first-run
  welcome, price-input fixes~~ — PR #28.
- ~~Stage B — new demo rules: the calculation core is free, the paywall
  gates only paid actions (PDF export/share/print, backup, price CSV,
  procurement, templates, extra projects/rooms) through one upsell
  dialog~~ — PR #29.
- ~~Stage C — the look: dark navy + gold identity, living home background,
  motion and splash, bottom navigation~~ — PR #30.
- Stage D — PDF and release (this PR): stylized PDF headers/footers in
  the app identity (logo, navy + gold accents, project name and date in
  the header; brand + date and page numbers in the footer) — the numbers
  and the pagination logic are unchanged; version «7» shown in Settings;
  SW cache names `smetamaster-cache-7-demo-<hash>` /
  `smetamaster-cache-7-full-<hash>`; the shippable archives
  SmetaMaster-v7-demo.zip and SmetaMaster-v7-full.zip.

## Engineering backlog (from the release 3 work)

- **axe-core coverage could widen** beyond the main screens (PDF screen is
  excluded — it renders into an iframe; ResultScreen editing paths could get
  per-state audits).
- **RoomScreen is still the largest screen** (~430 lines after extracting the
  calculator forms); a further split of the opening-group editor is possible
  if it keeps growing.
