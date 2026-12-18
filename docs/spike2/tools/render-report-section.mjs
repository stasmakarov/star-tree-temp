#!/usr/bin/env node
/**
 * Regenerate compare tables in docs/spike2/reports/00-навигация-код.md from observations.json.
 * Usage: node docs/spike2/tools/render-report-section.mjs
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

function summarizeMode(samples) {
    if (!samples?.length) return null
    const ms = samples.map(s => s.ms)
    const retention = samples.map(s => s.visibleRetention).filter(v => v != null)
    const disp = samples.map(s => s.meanDisplacementPx).filter(v => v != null)
    const rebuilds = samples.filter(s => s.mechanism?.includes('rebuild') || s.mechanism === 'a').length
    const center = samples.map(s => s.renderedCenterDistance).filter(v => v != null)
    const visRatio = samples.map(s => s.neighborVisibleRatio)
    const labRatio = samples.map(s => s.neighborLabeledRatio)
    const wouldVis = samples.filter(s => s.wouldRebuildByVisibility).length
    return {
        steps: samples.length,
        msMean: ms.reduce((a, b) => a + b, 0) / ms.length,
        msMax: Math.max(...ms),
        retentionMean: retention.length ? retention.reduce((a, b) => a + b, 0) / retention.length : null,
        dispMean: disp.length ? disp.reduce((a, b) => a + b, 0) / disp.length : null,
        centerMean: center.length ? center.reduce((a, b) => a + b, 0) / center.length : null,
        centerMax: center.length ? Math.max(...center) : null,
        rebuildSteps: rebuilds,
        neighborVisMean: visRatio.reduce((a, b) => a + b, 0) / visRatio.length,
        neighborLabMean: labRatio.reduce((a, b) => a + b, 0) / labRatio.length,
        wouldRebuildByVisibilitySteps: wouldVis,
        lastRebuildCount: samples[samples.length - 1]?.rebuildCountAfterStep ?? null,
    }
}

const summaries = Object.fromEntries(modes.map(m => [m, summarizeMode(obs.compare?.[m])]))

const stepTable = (() => {
    const steps = obs.compare?.a?.map(s => s.focusTo) || []
    let md = '| Класс (цель) | A ms | B ms / мех. | AB ms / мех. | C ms / мех. | C retention | C neighbors (near/periph/unlab) |\n'
    md += '|--------------|------|-------------|--------------|-------------|-------------|--------------------------------|\n'
    for (let i = 0; i < steps.length; i++) {
        const id = steps[i]
        const row = modes.map(m => obs.compare[m]?.[i]).filter(Boolean)
        const a = row.find(r => r.navMode === 'a')
        const b = row.find(r => r.navMode === 'b')
        const ab = row.find(r => r.navMode === 'ab')
        const c = row.find(r => r.navMode === 'c')
        const dn = c?.directNeighbors
        const neigh = dn ? `${dn.near}/${dn.peripheral}/${dn.unlabeled} of ${dn.total}` : '—'
        md += `| ${shortId(id)} | ${a ? Math.round(a.ms) : '—'} | ${b ? `${Math.round(b.ms)} ${b.mechanism}` : '—'} | ${ab ? `${Math.round(ab.ms)} ${ab.mechanism}` : '—'} | ${c ? `${Math.round(c.ms)} ${c.mechanism}` : '—'} | ${c?.visibleRetention != null ? c.visibleRetention.toFixed(2) : '—'} | ${neigh} |\n`
    }
    return md
})()

const aggregateTable = `| Режим | Сред. ms | Сред. retention | Сред. displacement | Сред. renderedCenter | Шагов wouldRebuildByVisibility | rebuild / setModel шагов | rebuildCount (C) |
|-------|----------|-----------------|--------------------|----------------------|--------------------------------|-------------------------|------------------|
${modes.map(m => {
    const s = summaries[m]
    if (!s) return `| ${m.toUpperCase()} | — | — | — | — | — | — | — |`
    return `| ${m.toUpperCase()} | ${s.msMean.toFixed(0)} | ${s.retentionMean?.toFixed(2) ?? '—'} | ${s.dispMean?.toFixed(3) ?? '—'} | ${s.centerMean?.toFixed(3) ?? '—'} (max ${s.centerMax?.toFixed(3) ?? '—'}) | ${s.wouldRebuildByVisibilitySteps} | ${s.rebuildSteps} | ${m === 'c' ? s.lastRebuildCount ?? 0 : '—'} |`
}).join('\n')}
`

const generated = `<!-- AUTO-GENERATED FROM observations.json — do not edit tables below by hand -->
### Агрегаты (из observations.json)

${aggregateTable}

### Пошаговое сравнение

${stepTable}
<!-- END AUTO-GENERATED -->
`

let report = readFileSync(reportPath, 'utf8')
const startMark = '<!-- AUTO-GENERATED FROM observations.json'
const endMark = '<!-- END AUTO-GENERATED -->'
if (report.includes(startMark)) {
    report = report.replace(/<!-- AUTO-GENERATED FROM observations.json[\s\S]*?<!-- END AUTO-GENERATED -->/, generated.trim())
} else {
    report += `\n\n${generated}\n`
}
writeFileSync(reportPath, report)
console.log('Updated', reportPath)
console.log(JSON.stringify(summaries, null, 2))