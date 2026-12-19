# Spike 4 tools

1. `analyze-hubs.mjs` — hub filter comparison → `reports/observations.json` (`hubAnalysis`).
2. `capture-observations.mjs` — Chromium probes, screenshots, merges scenarios into `observations.json`.
3. `render-report-section.mjs` — regenerates `reports/00-навигация-без-хабов.md` from JSON.

Run `npm run spike4:build` before `analyze-hubs` or capture (imports `dist/graph/hub-filter.js`).