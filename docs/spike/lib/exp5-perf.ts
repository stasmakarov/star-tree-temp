import { createSampleGraph, scaleGraphEdges } from '../graph/sample-graph.js'
import { createGraphHypertree } from './graph-hypertree.js'

export interface Exp5EdgeCounts {
    target: number
    visibleEdges: number
    transformFrameMs: number
}

export interface Exp5Result {
    scenarios: Exp5EdgeCounts[]
    selectionWorks: boolean
    highlightWorks: boolean
    typesDistinct: boolean
    transitionFrameMs: number
}

async function measureTransformFrame(ht: any): Promise<number> {
    const ud = ht.unitdisk
    const t0 = performance.now()
    ud.frame('transform')
    return performance.now() - t0
}

export async function runExp5(hyt: typeof import('d3-hypertree'), parent: HTMLElement): Promise<Exp5Result> {
    const base = createSampleGraph()
    const targets = [50, 100, 200, 500]
    const scenarios: Exp5EdgeCounts[] = []

    const graph = scaleGraphEdges(base, 500)
    const bundle = await createGraphHypertree(hyt, parent, graph, 'app', () => graph.edges)

    for (const target of targets) {
        const g = scaleGraphEdges(base, target)
        bundle.edgeState.getGraphEdges = () => g.edges
        bundle.layer.update.data()
        bundle.layer.update.transformation()
        const visible = parent.querySelectorAll('#graph-edges path').length
        const transformFrameMs = await measureTransformFrame(bundle.ht)
        scenarios.push({ target, visibleEdges: visible, transformFrameMs })
    }

    const e0 = graph.edges[0]
    bundle.edgeState.selected.clear()
    bundle.edgeState.selected.add(e0.id)
    bundle.edgeState.highlighted.add(graph.edges[1]?.id || e0.id)
    bundle.layer.update.data()
    bundle.layer.update.style()
    const selectedWorks = parent.querySelector('#graph-edges path.selected') !== null
    const highlightWorks = parent.querySelector('#graph-edges path.highlighted') !== null

    const strokes = new Set<string>()
    parent.querySelectorAll('#graph-edges path').forEach(p => strokes.add(p.getAttribute('stroke') || ''))
    const typesDistinct = strokes.size >= 2

    const mid = bundle.nodeByGraphId('worker')
    const t0 = performance.now()
    if (mid) await bundle.ht.api.gotoNode(mid)
    bundle.layer.update.transformation()
    const transitionFrameMs = performance.now() - t0

    return {
        scenarios,
        selectionWorks: selectedWorks,
        highlightWorks: highlightWorks,
        typesDistinct,
        transitionFrameMs,
    }
}