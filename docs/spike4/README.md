# Spike 4: UX hypothesis (mega-hub filtering + priority labels)

Spring Framework **1,575-class** graph (`docs/spike3/data/spring-core-beans-context.graph.json`), Mode C persistent tree, harness-only changes under `docs/spike4/`.

Defaults: `?mode=code&edges=focus&hubs=hide&labels=priority&nodes=all`

```bash
npm run spike4:build
node docs/spike4/tools/analyze-hubs.mjs
node docs/spike4/tools/capture-observations.mjs   # needs Playwright + static server
node docs/spike4/tools/render-report-section.mjs
```

Report: `reports/00-навигация-без-хабов.md` (Russian; numbers from `observations.json`).