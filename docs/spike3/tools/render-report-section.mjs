#!/usr/bin/env node
/**
 * Regenerate tables in docs/spike3/reports/00-стресс-1000.md from observations.json.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const obsPath = join(root, 'reports', 'observations.json')
const reportPath = join(root, 'reports', '00-стресс-1000.md')

if (!existsSync(obsPath)) {
    console.error('Missing', obsPath)
    process.exit(1)
}

const obs = JSON.parse(readFileSync(obsPath, 'utf8'))

function shortId(fq) {
    const i = fq.lastIndexOf('.')
    return i >= 0 ? fq.slice(i + 1) : fq
}

function avgGoto(steps) {
    const g = (steps || []).map(s => s.gotoSettleMs).filter(v => v != null)
    if (!g.length) return '—'
    const mean = g.reduce((a, b) => a + b, 0) / g.length
    const max = Math.max(...g)
    return `${Math.round(mean)} (max ${Math.round(max)})`
}

const sliceTable = (() => {
    let md = '| Срез | Классов | Рёбер | Mount ms | data nodes | SVG * | edge paths | captions | heap MB | Сред. goto ms | Max missing +N | Шагов fail |\n'
    md += '|------|---------|-------|----------|------------|-------|------------|----------|---------|---------------|----------------|------------|\n'
    for (const id of ['beans', 'core', 'core-beans', 'full']) {
        const s = obs.slices?.[id]
        if (!s || s.failed) {
            md += `| ${id} | — | — | **FAIL** ${s?.phase || ''} ${s?.timeoutMs || s?.error || ''} | — | — | — | — | — | — | — | — |\n`
            continue
        }
        const m = s.mount
        const fails = (s.steps || []).filter(x => x.failed).length
        const maxMiss = Math.max(0, ...(s.steps || []).map(x => x.missingNeighbors ?? 0))
        md += `| ${id} | ${s.meta?.vertexCount ?? '—'} | ${s.meta?.edgeCount ?? '—'} | ${Math.round(m.modeCMountMs ?? 0)} | ${m.dataNodeCount} | ${m.dom?.svgElementCount ?? '—'} | ${m.visibleEdgePaths} | ${m.dom?.captionTexts ?? '—'} | ${m.dom?.jsHeapUsedMb != null ? m.dom.jsHeapUsedMb.toFixed(1) : '—'} | ${avgGoto(s.steps)} | ${maxMiss} | ${fails} |\n`
    }
    return md
})()

const diagTable = (() => {
    let md = '| Конфиг | Mount ms | SVG * | edge paths | captions | heap MB | goto ms (depth 2) | FAIL |\n'
    md += '|--------|----------|-------|------------|----------|---------|-------------------|------|\n'
    for (const d of obs.fullDiagnostics || []) {
        if (d.failed) {
            md += `| ${d.label || JSON.stringify(d.config)} | — | — | — | — | — | — | **${d.phase}** ${d.timeoutMs || d.error || ''} |\n`
            continue
        }
        const m = d.mount
        const gotoCell = d.gotoSample?.failed
            ? `FAIL ${d.gotoSample.phase || ''}`
            : (d.gotoSample?.gotoSettleMs != null ? Math.round(d.gotoSample.gotoSettleMs) : '—')
        md += `| ${d.label} | ${Math.round(m.modeCMountMs ?? 0)} | ${m.dom?.svgElementCount ?? '—'} | ${m.visibleEdgePaths} | ${m.dom?.captionTexts ?? '—'} | ${m.dom?.jsHeapUsedMb != null ? m.dom.jsHeapUsedMb.toFixed(1) : '—'} | ${gotoCell} | — |\n`
    }
    return md
})()

const stepDetailFull = (() => {
    const s = obs.slices?.full
    if (!s?.steps?.length) return '_Нет пошаговых данных._\n'
    let md = '| Цель | ms | goto ms | center dist | +N | retention | disp px | unmeas | механизм |\n'
    md += '|------|-----|---------|-------------|-----|-----------|---------|--------|----------|\n'
    for (const st of s.steps) {
        if (st.failed) {
            md += `| ${shortId(st.targetId)} | — | — | — | — | — | — | — | **FAIL** |\n`
            continue
        }
        md += `| ${shortId(st.targetId)} | ${Math.round(st.ms)} | ${st.gotoSettleMs != null ? Math.round(st.gotoSettleMs) : '—'} | ${st.renderedCenterDistance?.toFixed(3) ?? '—'} | ${st.missingNeighbors ?? '—'} | ${st.visibleRetention?.toFixed(2) ?? '—'} | ${st.meanDisplacementPx?.toFixed(0) ?? '—'} | ${st.unmeasurableCount ?? '—'} | ${st.mechanism} |\n`
    }
    return md
})()

function diagGotoMs(obs, label) {
    const d = (obs.fullDiagnostics || []).find(x => x.label === label)
    if (!d?.gotoSample || d.gotoSample.failed) return null
    return d.gotoSample.gotoSettleMs
}

const conclusions = (() => {
    const fullMount = obs.slices?.full?.mount?.modeCMountMs
    const gotoFocus = diagGotoMs(obs, 'edges-focus')
    const gotoNone = diagGotoMs(obs, 'edges-none')
    const gotoAll = diagGotoMs(obs, 'edges-all') ?? (() => {
        const steps = obs.slices?.full?.steps || []
        const g = steps.map(s => s.gotoSettleMs).filter(v => v != null)
        return g.length ? Math.max(...g) : null
    })()
    const heap = obs.slices?.full?.mount?.dom?.jsHeapUsedMb
    const mountLo = obs.slices?.beans?.mount?.modeCMountMs
    const mountHi = fullMount
    const gotoFast = [gotoFocus, gotoNone].filter(v => v != null)
    const gotoFastStr = gotoFast.length
        ? `${Math.round(Math.min(...gotoFast))}–${Math.round(Math.max(...gotoFast))}`
        : '—'
    const gotoAllStr = gotoAll != null ? Math.round(gotoAll) : '—'
    return `## Выводы (по свежему observations.json)

1. **Монтирование и goto без «заморозки» 60 s.** \`d3-hypertree\` поднимает срез **full** (${obs.slices?.full?.meta?.vertexCount ?? 1575} классов) за **~${mountLo != null && mountHi != null ? `${Math.round(mountLo)}–${Math.round(mountHi)}` : '—'} ms** mount; программный \`gotoNode\` с \`edges=focus\` / \`edges=none\` на full даёт **~${gotoFastStr} ms** settle (Chromium, этот захват). Прежние **60 s** в таблице были артефактом клика по центру подписи, а не зависанием библиотеки.

2. **Узкое место №1 (производительность и визуальный шум).** Режим по умолчанию \`edges=all\` рисует все **${obs.slices?.full?.meta?.edgeCount ?? 11417}** SVG-path рёбер в фокусе; это **~${gotoAllStr} ms** goto на том же срезе и визуально забивает диск (см. \`full-default-mount.png\` vs \`full-edges-focus.png\`).

3. **Узкое место №1 (читаемость).** Квота подписей \`d3-hypertree\` держит **~25** видимых captions при любом размере данных; на периферии узлы сближаются **&lt; 1 px** (прямой клик по диску часто попадает в соседа — см. \`diskClickReach\` в JSON), на хабах вроде \`Assert\` — всплеск **+N** в подсказке.

4. **Память.** С \`--enable-precise-memory-info\` heap после mount full ≈ **${heap != null ? heap.toFixed(1) : '—'} MB** (не квантованные 9.5 MB).
`
})()

const generated = `<!-- AUTO-GENERATED FROM observations.json — do not edit tables below by hand -->
### Срезы (Mode C default: edges=all, nodes=all, labels=on)

${sliceTable}

### Диагностическая матрица (dataset=full, 1575 классов)

${diagTable}

### Пошаговая навигация (full)

${stepDetailFull}
<!-- END AUTO-GENERATED -->
`

let report
if (existsSync(reportPath)) {
    report = readFileSync(reportPath, 'utf8')
    if (report.includes('<!-- AUTO-GENERATED FROM observations.json')) {
        report = report.replace(
            /<!-- AUTO-GENERATED FROM observations.json[\s\S]*?<!-- END AUTO-GENERATED -->/,
            generated.trim(),
        )
    } else {
        report += `\n\n${generated}\n`
    }
    const conclusionsBlock = `<!-- AUTO-GENERATED CONCLUSIONS -->\n${conclusions.trim()}\n<!-- END AUTO-GENERATED CONCLUSIONS -->`
    if (report.includes('<!-- AUTO-GENERATED CONCLUSIONS')) {
        report = report.replace(
            /<!-- AUTO-GENERATED CONCLUSIONS[\s\S]*?<!-- END AUTO-GENERATED CONCLUSIONS -->/,
            conclusionsBlock,
        )
    } else {
        report += `\n\n${conclusionsBlock}\n`
    }
} else {
    report = `# Spike 3: стресс Mode C на графе Spring (1000+ классов)

## Цель

Честно найти пределы и пороги деградации режима **C** (persistent spanning tree) на реальном эвристическом графе зависимостей Java, без правок \`src/\`.

## Источник

| Параметр | Значение |
|----------|----------|
| Репозиторий | https://github.com/spring-projects/spring-framework |
| Ref | \`v7.1.1\` |
| Commit | \`e800fef560027f0508e7c82af2115d7efa446e13\` |
| Основной срез | \`core+beans+context\` — **1575** классов в главной слабой компоненте, **11417** directed \`calls\` |
| Корень spanning tree | \`org.springframework.context.support.AbstractApplicationContext\` |

Эвристика: импорты + идентификаторы с заглавной буквы, last-wins по простым именам (как Spike 2). Это **не** bytecode call-graph.

Guava \`v33.8.0\` / \`guava/src\` даёт только **594** класса в одной компоненте — ниже порога 1000; для стресса выбран Spring.

## Запуск и захват

\`\`\`bash
npm run build && npm run spike:build && npm run spike3:build && npm run spike:serve
node docs/spike3/tools/capture-observations.mjs
\`\`\`

Целевой бюджет goto settle (отчётный, не CI): **~400 ms**. Spike 2 на 47 классах уже давал **~436 ms** — на 1575 классах ожидаем честное превышение.

${generated}

<!-- AUTO-GENERATED CONCLUSIONS -->
${conclusions.trim()}
<!-- END AUTO-GENERATED CONCLUSIONS -->
`
}

writeFileSync(reportPath, report)
console.log('Updated', reportPath)