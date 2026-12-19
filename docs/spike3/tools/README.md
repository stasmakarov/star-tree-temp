# Spike 3 tools

## extract-java-graph.mjs

```bash
git clone --depth 1 --branch v7.1.1 https://github.com/spring-projects/spring-framework.git /tmp/spike3-datasets/spring-framework
node docs/spike3/tools/extract-java-graph.mjs
```

## capture-observations.mjs

Playwright (Chromium), полный прогон срезов и диагностической матрицы на `dataset=full`.

## render-report-section.mjs

Регенерация таблиц в `reports/00-стресс-1000.md` из `observations.json`.