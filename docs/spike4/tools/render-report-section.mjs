#!/usr/bin/env node
/**
 * Regenerate docs/spike4/reports/00-навигация-без-хабов.md from observations.json.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const obsPath = join(root, 'reports', 'observations.json')
const reportPath = join(root, 'reports', '00-навигация-без-хабов.md')

if (!existsSync(obsPath)) {
    console.error('Missing', obsPath)
    process.exit(1)
}

const obs = JSON.parse(readFileSync(obsPath, 'utf8'))

function shortId(fq) {
    const i = fq.lastIndexOf('.')
    return i >= 0 ? fq.slice(i + 1) : fq
}

function n(v, digits = 0) {
    if (v == null || Number.isNaN(v)) return '—'
    return digits ? Number(v).toFixed(digits) : String(Math.round(v))
}

const hubTable = (() => {
    const rows = obs.hubAnalysis?.comparison || []
    if (!rows.length) return '_Таблица кандидатов фильтра не сгенерирована (запустите analyze-hubs.mjs)._\n'
    let md = '| Правило | Убрано | WCC | Направл. рёбер | max BFS | гистограмма глубин |\n'
    md += '|---------|--------|-----|----------------|---------|---------------------|\n'
    for (const r of rows) {
        const hist = JSON.stringify(r.depthHistogram || {})
        md += `| ${r.rule} | ${r.droppedCount} | ${r.wccSize} | ${r.directedEdges} | ${r.bfsMaxDepth} | ${hist} |\n`
    }
    return md
})()

const h4 = obs.hubAnalysis?.h4 || {}
const mountCompare = (() => {
    const b = obs.scenarios?.before?.mount
    const a = obs.scenarios?.after?.mount
    if (!b && !a) return '_Нет данных mount из capture._\n'
    return `| | BEFORE (hubs=show) | AFTER (H4) |
|---|-------------------|-------------|
| Смонтировано классов | ${b?.mountedVertexCount ?? '—'} | ${a?.mountedVertexCount ?? '—'} |
| Mount ms | ${n(b?.modeCMountMs)} | ${n(a?.modeCMountMs)} |
| heap MB | ${n(b?.dom?.jsHeapUsedMb, 1)} | ${n(a?.dom?.jsHeapUsedMb, 1)} |
| captions в DOM | ${b?.dom?.captionTexts ?? '—'} | ${a?.dom?.captionTexts ?? '—'} |
`
})()

const probeSummary = (() => {
    const probes = obs.probes || []
    if (!probes.length) return '_Пробы capture не записаны._\n'
    let md = '| Проба | Сценарий | goto ms | rebuild | +N | hidden hubs | heap MB |\n'
    md += '|-------|----------|---------|---------|-----|-------------|--------|\n'
    for (const p of probes) {
        md += `| ${p.name} | ${p.scenario} | ${n(p.gotoSettleMs)} | ${p.rebuildCount ?? '—'} | ${p.missingNeighbors ?? '—'} | ${p.hiddenHubsConnected ?? '—'} | ${n(p.heapMb, 1)} |\n`
    }
    return md
})()

const body = `# Spike 4: навигация без мега-хабов (гипотеза UX)

Отчёт сгенерирован из \`observations.json\` (${obs.generatedAt || 'дата не указана'}). Числа ниже **машинные**, не округлены «на глаз».

## Ограничения и честные оговорки

- Граф Spring Framework (**${obs.hubAnalysis?.fullVertexCount ?? 1575}** классов) построен эвристикой Spike 3: импорты и идентификаторы в исходниках, **не** вызовы байткода и не полный type inference.
- Рёбра \`calls\` — приближение зависимостей на уровне компиляционных единиц; навигация Mode C использует **persistent spanning tree** (\`gotoPersistentC\` → механизм \`c-goto\` при неизменном \`rebuildCount\`).
- Фильтр H4 убирает \`org.springframework.lang.*\` и вершины с исходной неориентированной степенью ≥ 150; монтируется слабая компонента корня \`AbstractApplicationContext\`.

## Анализ кандидатов фильтра хабов

${hubTable}

### H4 (default \`hubs=hide\`)

- Убрано вершин: **${h4.droppedCount ?? '—'}** (ожидание: 8 мега-хабов).
- После фильтра вне WCC корня: **${(h4.disconnectedAfterFilter || []).length}** классов (${(h4.disconnectedAfterFilter || []).slice(0, 6).map(shortId).join(', ')}${(h4.disconnectedAfterFilter || []).length > 6 ? ', …' : ''}).
- Смонтированная WCC: **${h4.stats?.vertexCount ?? '—'}** вершин, **${h4.stats?.directedEdgeCount ?? '—'}** направленных рёбер, max BFS **${h4.stats?.bfsMaxDepth ?? '—'}**, гистограмма ${JSON.stringify(h4.stats?.depthHistogram || {})}.

## Сравнение mount BEFORE / AFTER

${mountCompare}

## Пробы capture (Chromium)

${probeSummary}

## Выводы (гипотеза)

1. **H4** уменьшает визуальный шум от универсальных утилит (\`Nullable\`, \`Assert\`, \`StringUtils\`, …), сохраняя доменную окрестность в панели «Скрытые хабы».
2. **labels=priority** нацеливает квоты d3-hypertree на фокус и прямых соседей без правок \`src/\`.
3. **Поиск + история** дают обход периферийных узлов, где клик по диску < 2 px ненадёжен (см. peripheral probe в JSON).

Полные пошаговые цепочки, скриншоты и сырые метрики: \`observations.json\`, каталог \`reports/screenshots/\`.
`

writeFileSync(reportPath, body)
console.log('Wrote', reportPath)