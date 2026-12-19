#!/usr/bin/env node
/**
 * Compute hub-filter comparison table and H4 mount facts into observations.json.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const spike4Root = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(spike4Root, '../..')
const graphPath = join(repoRoot, 'docs/spike3/data/spring-core-beans-context.graph.json')
const obsPath = join(spike4Root, 'reports', 'observations.json')
const hubMod = join(spike4Root, 'dist/graph/hub-filter.js')

const CANONICAL_ROOT = 'org.springframework.context.support.AbstractApplicationContext'

async function loadHub() {
    if (!existsSync(hubMod)) {
        console.error('Run npm run spike4:build first')
        process.exit(1)
    }
    return import(pathToFileURL(hubMod).href)
}

async function main() {
    const hub = await loadHub()
    const fullGraph = JSON.parse(readFileSync(graphPath, 'utf8'))
    const degrees = hub.computeUndirectedDegrees(fullGraph)

    const h4 = hub.buildMountGraph(fullGraph, 'hide', CANONICAL_ROOT, degrees)
    const h4plus = hub.buildMountGraph(fullGraph, 'hide-plus', CANONICAL_ROOT, degrees)

    const droppedH4 = fullGraph.vertices
        .map(v => v.id)
        .filter(id => hub.vertexDroppedByHubRule(id, degrees.get(id) ?? 0, 'hide'))
        .sort()

    const hubComparison = hub.hubFilterComparisonTable(fullGraph, CANONICAL_ROOT)

    let obs = {}
    if (existsSync(obsPath)) {
        try { obs = JSON.parse(readFileSync(obsPath, 'utf8')) } catch { /* fresh */ }
    }

    obs.hubAnalysis = {
        generatedAt: new Date().toISOString(),
        canonicalRoot: CANONICAL_ROOT,
        fullVertexCount: fullGraph.vertices.length,
        comparison: hubComparison,
        h4: {
            droppedVertexIds: droppedH4,
            droppedCount: droppedH4.length,
            disconnectedAfterFilter: h4.disconnectedAfterFilter,
            stats: h4.stats,
        },
        h4plus: {
            stats: h4plus.stats,
            extraDroppedUtil: fullGraph.vertices
                .map(v => v.id)
                .filter(id => id.startsWith('org.springframework.util.')
                    && (degrees.get(id) ?? 0) >= 50
                    && !hub.vertexDroppedByHubRule(id, degrees.get(id) ?? 0, 'hide')),
        },
    }

    mkdirSync(dirname(obsPath), { recursive: true })
    writeFileSync(obsPath, JSON.stringify(obs, null, 2))
    console.log('Wrote hub analysis to', obsPath)
    console.log('H4 WCC:', h4.stats.vertexCount, 'edges', h4.stats.directedEdgeCount, 'maxDepth', h4.stats.bfsMaxDepth)
}

main().catch(e => { console.error(e); process.exit(1) })