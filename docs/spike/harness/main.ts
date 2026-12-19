import * as hyt from 'd3-hypertree'
import * as hytMath from 'd3-hypertree/math'
import { runExp2 } from '../lib/exp2-nav-benchmark.js'
import { runExp3 } from '../lib/exp3-independence.js'
import { runExp4 } from '../lib/exp4-identity.js'
import { runExp5 } from '../lib/exp5-perf.js'
import { createSampleGraph } from '../graph/sample-graph.js'
import { createGraphHypertree } from '../lib/graph-hypertree.js'

declare global {
    interface Window {
        spikeResults: Record<string, unknown>
        spikeReady: Promise<void>
        hyt: typeof hyt
        spikeGraphDemo?: { bundle: Awaited<ReturnType<typeof createGraphHypertree>> }
    }
}

const params = new URLSearchParams(location.search)
const mode = params.get('mode') || 'graph'

async function main() {
    const parent = document.getElementById('tree') as HTMLElement
    if (!parent) throw new Error('#tree missing')

    window.hyt = hyt
    const results: Record<string, unknown> = { mode }

    const resetTree = () => { parent.innerHTML = '' }

    if (mode === 'exp2' || mode === 'all') results.exp2 = await runExp2(hyt, parent)
    if (mode === 'exp3' || mode === 'all') results.exp3 = await runExp3(hyt, hytMath)
    if (mode === 'exp4' || mode === 'all') {
        resetTree()
        results.exp4 = await runExp4(hyt, parent)
    }
    if (mode === 'exp5' || mode === 'all') {
        resetTree()
        results.exp5 = await runExp5(hyt, parent)
    }
    if (mode === 'graph') {
        const graph = createSampleGraph()
        const bundle = await createGraphHypertree(hyt, parent, graph, 'app', () => graph.edges)
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
        bundle.layer.update.transformation()
        window.spikeGraphDemo = { bundle }
        results.graph = {
            vertices: graph.vertices.length,
            edges: graph.edges.length,
            focus: 'app',
        }
    }

    window.spikeResults = results
    document.body.setAttribute('data-spike-done', '1')
}

window.spikeReady = main().catch(e => {
    console.error(e)
    window.spikeResults = { error: String(e) }
    document.body.setAttribute('data-spike-error', '1')
    throw e
})