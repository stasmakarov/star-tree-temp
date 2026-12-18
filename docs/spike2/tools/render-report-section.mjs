#!/usr/bin/env node
/**
 * Regenerate compare tables and prose snippets in docs/spike2/reports/00-навигация-код.md from observations.json.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const obsPath = join(root, 'reports', 'observations.json')
const reportPath = join(root, 'reports', '00-навигация-код.md')

const obs = JSON.parse(readFileSync(obsPath, 'utf8'))
const modes = ['a', 'b', 'ab', 'c']

function shortId(fq) {
    const i = fq.lastIndexOf('.')
    return i >= 0 ? fq.slice(i + 1) : fq
}

function isRebuildMechanism(mechanism) {
    if (!mechanism) return false
    if (mechanism === 'a' || mechanism === 'a-fallback' || mechanism === 'b-rebuild') return true
    if (mechanism === 'c-rebuild' || mechanism === 'c-fallback') return true
    return false
}

function bucketFmt(b) {
    if (!b) return '—'
    return `близк.${b.near}/периф.${b.peripheral}/без подп.${b.unlabeled}/немер.${b.unmeasurable}`
}

function summarizeMode(samples) {
    if (!samples?.length) return null
    const ms = samples.map(s => s.ms)
    const goto = samples.map(s => s.gotoSettleMs).filter(v => v != null)
    const retention = samples.map(s => s.visibleRetention).filter(v => v != null)
    const disp = samples.map(s => s.meanDisplacementPx).filter(v => v != null)
    const rebuildSteps = samples.filter(s => isRebuildMechanism(s.mechanism)).length
    const center = samples.map(s => s.renderedCenterDistance).filter(v => v != null)
    const visRatio = samples.map(s => s.neighborVisibleRatio)
    const labRatio = samples.map(s => s.neighborLabeledRatio)
    const wouldVis = samples.filter(s => s.wouldRebuildByVisibility).length
    const miss = samples.map(s => s.missingNeighbors)
    return {
        steps: samples.length,
        msMean: ms.reduce((a, b) => a + b, 0) / ms.length,
        msMax: Math.max(...ms),
        gotoMean: goto.length ? goto.reduce((a, b) => a + b, 0) / goto.length : null,
        gotoMax: goto.length ? Math.max(...goto) : null,
        retentionMean: retention.length ? retention.reduce((a, b) => a + b, 0) / retention.length : null,
        dispMean: disp.length ? disp.reduce((a, b) => a + b, 0) / disp.length : null,
        unmeasMean: (() => {
            const u = samples.map(s => s.unmeasurableCount).filter(v => v != null)
            return u.length ? u.reduce((a, b) => a + b, 0) / u.length : null
        })(),
        centerMean: center.length ? center.reduce((a, b) => a + b, 0) / center.length : null,
        centerMax: center.length ? Math.max(...center) : null,
        rebuildSteps,
        neighborVisMean: visRatio.reduce((a, b) => a + b, 0) / visRatio.length,
        neighborLabMean: labRatio.reduce((a, b) => a + b, 0) / labRatio.length,
        wouldRebuildByVisibilitySteps: wouldVis,
        lastRebuildCount: samples[samples.length - 1]?.rebuildCountAfterStep ?? null,
        missingByStep: miss,
    }
}

const summaries = Object.fromEntries(modes.map(m => [m, summarizeMode(obs.compare?.[m])]))
const sa = summaries.a
const sb = summaries.b
const sab = summaries.ab
const sc = summaries.c

const stepTable = (() => {
    const steps = obs.compare?.a?.map(s => s.focusTo) || []
    let md = '| Класс | A ms | B (+N) | AB (+N) | C (+N) | C retention | C disp px | C unmeas | C goto ms | C соседи (дерево) | C соседи (cross) |\n'
    md += '|-------|------|--------|---------|--------|-------------|-----------|----------|-----------|-------------------|------------------|\n'
    for (let i = 0; i < steps.length; i++) {
        const id = steps[i]
        const a = obs.compare.a?.[i]
        const b = obs.compare.b?.[i]
        const ab = obs.compare.ab?.[i]
        const c = obs.compare.c?.[i]
        const dn = c?.directNeighbors
        const fmtB = b ? `${Math.round(b.ms)} ${b.mechanism} (+${b.missingNeighbors})` : '—'
        const fmtAb = ab ? `${Math.round(ab.ms)} ${ab.mechanism} (+${ab.missingNeighbors})` : '—'
        const fmtC = c ? `${Math.round(c.ms)} ${c.mechanism} (+${c.missingNeighbors})` : '—'
        md += `| ${shortId(id)} | ${a ? Math.round(a.ms) : '—'} | ${fmtB} | ${fmtAb} | ${fmtC} | ${c?.visibleRetention?.toFixed(2) ?? '—'} | ${c?.meanDisplacementPx?.toFixed(1) ?? '—'} | ${c?.unmeasurableCount ?? '—'} | ${c?.gotoSettleMs != null ? Math.round(c.gotoSettleMs) : '—'} | ${bucketFmt(dn?.tree)} | ${bucketFmt(dn?.crossLink)} |\n`
    }
    return md
})()

const aggregateTable = `| Режим | Сред. ms | Сред. goto settle ms | Сред. retention | Сред. displacement px | Сред. unmeas | Сред./max center | wouldRebuildByVisibility шагов | rebuild шагов | C rebuildCount |
|-------|----------|----------------------|-------------------|------------------------|--------------|------------------|-------------------------------|---------------|----------------|
${modes.map(m => {
    const s = summaries[m]
    if (!s) return `| ${m.toUpperCase()} | — | — | — | — | — | — | — | — | — |`
    const center = s.centerMean != null ? `${s.centerMean.toFixed(3)} / ${s.centerMax?.toFixed(3)}` : '—'
    return `| ${m.toUpperCase()} | ${s.msMean.toFixed(0)} | ${s.gotoMean != null ? `${s.gotoMean.toFixed(0)} (max ${Math.round(s.gotoMax)})` : '—'} | ${s.retentionMean?.toFixed(2) ?? '—'} | ${s.dispMean?.toFixed(1) ?? '—'} | ${s.unmeasMean != null ? s.unmeasMean.toFixed(1) : '—'} | ${center} | ${s.wouldRebuildByVisibilitySteps} | ${s.rebuildSteps} | ${m === 'c' ? s.lastRebuildCount ?? 0 : '—'} |`
}).join('\n')}
`

const mountNote = obs.modeCMountMs != null
    ? `\nПервый mount режима C (spanning tree): **${Math.round(obs.modeCMountMs)} ms** (отдельно от goto settle).\n`
    : ''

const gotoC = sc?.gotoMean != null
    ? `${Math.round(sc.gotoMean)} ms (max ${Math.round(sc.gotoMax)})`
    : '—'

const proseBlock = `| Критерий | A | B | AB | C |
|----------|---|---|----|----|
| Сред. visible retention | ${sa?.retentionMean?.toFixed(2) ?? '—'} | ${sb?.retentionMean?.toFixed(2) ?? '—'} | ${sab?.retentionMean?.toFixed(2) ?? '—'} | **${sc?.retentionMean?.toFixed(2) ?? '—'}** |
| Сред. displacement px | ${sa?.dispMean?.toFixed(1) ?? '—'} | ${sb?.dispMean?.toFixed(1) ?? '—'} | ${sab?.dispMean?.toFixed(1) ?? '—'} | **${sc?.dispMean?.toFixed(1) ?? '—'}** |
| Сред. unmeasurable | ${sa?.unmeasMean?.toFixed(1) ?? '—'} | ${sb?.unmeasMean?.toFixed(1) ?? '—'} | ${sab?.unmeasMean?.toFixed(1) ?? '—'} | **${sc?.unmeasMean?.toFixed(1) ?? '—'}** |
| Сред. goto settle ms | — | ${sb?.gotoMean != null ? `${Math.round(sb.gotoMean)} (max ${Math.round(sb.gotoMax)})` : '—'} | — | **${gotoC}** |
| Rebuild шагов | ${sa?.rebuildSteps ?? '—'} | ${sb?.rebuildSteps ?? '—'} | ${sab?.rebuildSteps ?? '—'} | **${sc?.rebuildSteps ?? '—'}** |
| \`rebuildCount\` (C) | — | — | — | **${sc?.lastRebuildCount ?? 0}** |
| wouldRebuildByVisibility | ${sa?.wouldRebuildByVisibilitySteps ?? '—'} | ${sb?.wouldRebuildByVisibilitySteps ?? '—'} | ${sab?.wouldRebuildByVisibilitySteps ?? '—'} | ${sc?.wouldRebuildByVisibilitySteps ?? '—'} |

Mount C: **${obs.modeCMountMs != null ? Math.round(obs.modeCMountMs) : '—'} ms**. Playwright лимит goto settle: **≤450 ms**. Все шаги compare: \`renderedCenterDistance\` = **${sc?.centerMax ?? 0}** (max по режимам ≤ ${Math.max(sa?.centerMax ?? 0, sb?.centerMax ?? 0, sab?.centerMax ?? 0, sc?.centerMax ?? 0)}).

**Сохраняет ли C контекст лучше A/B/AB?** **Да по retention (${sc?.retentionMean?.toFixed(2) ?? '—'}).** Displacement выше — камера внутри spanning tree.

**Убирает ли C частые rebuild?** На цепочке compare: **${sc?.rebuildSteps ?? 0}** rebuild-шагов, \`rebuildCount\` = **${sc?.lastRebuildCount ?? 0}**.

**Итог:** **C** — spanning-контекст и goto settle **${gotoC}**; **B** — быстрее goto, но \`a-fallback\` на дальних целях; **A/AB** — полные пересборки.`

const generated = `<!-- AUTO-GENERATED FROM observations.json — do not edit tables below by hand -->
### Агрегаты (из observations.json)
${mountNote}
${aggregateTable}

### Пошаговое сравнение

${stepTable}
<!-- END AUTO-GENERATED -->
`

let report = readFileSync(reportPath, 'utf8')

report = report.replace(
    /<!-- AUTO-GENERATED PROSE FROM observations.json -->[\s\S]*?<!-- END AUTO-GENERATED PROSE -->/,
    `<!-- AUTO-GENERATED PROSE FROM observations.json -->\n${proseBlock}\n<!-- END AUTO-GENERATED PROSE -->`,
)

if (report.includes('<!-- AUTO-GENERATED FROM observations.json')) {
    report = report.replace(/<!-- AUTO-GENERATED FROM observations.json[\s\S]*?<!-- END AUTO-GENERATED -->/, generated.trim())
} else {
    report += `\n\n${generated}\n`
}

writeFileSync(reportPath, report)
console.log('Updated', reportPath)
console.log(JSON.stringify(summaries, null, 2))