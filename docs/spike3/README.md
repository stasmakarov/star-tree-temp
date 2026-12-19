# FishEye Spike 3 — стресс Mode C (Spring)

Стрессовый стенд **режима C** (persistent spanning tree + `gotoNode`) на эвристических графах вызовов Java-классов Spring Framework. Не трогает Spike 1/2 и `src/`.

## Запуск

```bash
npm run build && npm run spike:build && npm run spike3:build && npm run spike:serve
```

`http://localhost:4180/docs/spike3/harness/index.html?mode=code&dataset=full&nav=c`

| Параметр | Значение |
|----------|----------|
| `dataset` | `beans` \| `core` \| `core-beans` \| `full` |
| `edges` | `all` \| `focus` \| `tree` \| `none` |
| `nodes` | `all` \| `culled` |
| `labels` | `on` \| `off` |

## Данные

См. `data/*.meta.json`. Извлечение: `node docs/spike3/tools/extract-java-graph.mjs` (нужен клон Spring в `/tmp/spike3-datasets/spring-framework`).

## Захват

```bash
node docs/spike3/tools/capture-observations.mjs
```

Пишет `reports/observations.json`, скриншоты и обновляет `reports/00-стресс-1000.md`.