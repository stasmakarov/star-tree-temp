# FishEye Spike 2 — навигация по зависимостям Java-классов

Стенд проверяет гиперболическую навигацию по **направленному** графу вызовов (Apache Commons Lang, см. `data/java-graph.meta.json`), не трогая Spike 1 (`docs/spike/`, `src/`).

## Запуск

Из корня репозитория:

```bash
npm run build          # d3-hypertree dist (один раз)
npm run spike:build    # слои Spike 1 (graph-edge-layer)
npm run spike2:build
npm run spike:serve    # http://localhost:4180
```

Открыть **точно**:

`http://localhost:4180/docs/spike2/harness/index.html?mode=code`

Параметры:

| Параметр | Значение |
|----------|----------|
| `mode=code` | обязателен |
| `nav=a` | навигация через `setModel` (вариант A) |
| `nav=b` | `gotoNode` без rebuild, fallback на A (вариант B) |
| `compare=1` | автоматический прогон одной цепочки кликов для A и B |

## Данные

- `data/java-graph.json` — вершины и рёбра `A → B` (A вызывает B)
- `tools/extract-java-graph.mjs` — извлечение из клона Commons Lang
- Отчёт: `reports/00-навигация-код.md`