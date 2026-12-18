# SmetaMaster

Offline-first PWA for preliminary construction estimates (US market MVP).

Stage 1: calculation core — exact rational arithmetic, SI/imperial units,
integer-minor-unit money, room geometry (GEO-01…03), the plaster calculator,
and reference tests. See [docs/SPEC.md](docs/SPEC.md) for locked decisions and
[docs/FORMULA_PROVENANCE.md](docs/FORMULA_PROVENANCE.md) for the formula
provenance journal.

```bash
npm install
npm run dev      # Vite dev server
npm test         # Vitest suite
npm run build    # typecheck + production build
```

No server, no accounts, no cloud sync — all data stays on the device.
