import { createSampleGraph } from '../graph/sample-graph.js'
import { projectFocusTree } from '../graph/focus-projection.js'
import { createGraphHypertree } from './graph-hypertree.js'

export interface Exp4IdentityRecord {
    graphId: string
    mergeIdBefore: number
    pathBefore: number[]
    mergeIdAfter: number
    pathAfter: number[]
    sameMergeId: boolean
    samePath: boolean
}

export interface Exp4Result {
    vertexCount: number
    edgeCount: number
    projectionNotes: string[]
    rebuildFocusFrom: string
    rebuildFocusTo: string
    records: Exp4IdentityRecord[]
    transitionAfterRebuildMs: number | null
    smoothTransition: boolean
    graphPayloadSeparate: boolean
}

function settle(): Promise<void> {
    return new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok())))
}

export async function runExp4(hyt: typeof import('d3-hypertree'), parent: HTMLElement): Promise<Exp4Result> {
    const graph = createSampleGraph()
    const from = 'app'
    const to = 'worker'
    const bundle = await createGraphHypertree(hyt, parent, graph, from, () => graph.edges)

    const sampleIds = ['api', 'worker', 'queue', 'hub', 'sink']
    const recordsBefore = new Map<string, { mergeId: number, path: number[] }>()
    for (const id of sampleIds) {
        const n = bundle.nodeByGraphId(id)
        if (n) recordsBefore.set(id, { mergeId: n.mergeId, path: bundle.ht.api.pathOf(n) })
    }

    const proj = projectFocusTree(graph, from)

    await bundle.reloadFocus(to)

    const records: Exp4IdentityRecord[] = []
    for (const id of sampleIds) {
        const b = recordsBefore.get(id)
        const n = bundle.nodeByGraphId(id)
        if (!b || !n) continue
        const pathAfter = bundle.ht.api.pathOf(n)
        records.push({
            graphId: id,
            mergeIdBefore: b.mergeId,
            pathBefore: b.path,
            mergeIdAfter: n.mergeId,
            pathAfter,
            sameMergeId: b.mergeId === n.mergeId,
            samePath: JSON.stringify(b.path) === JSON.stringify(pathAfter),
        })
    }

    const hub = bundle.nodeByGraphId('hub')
    let transitionAfterRebuildMs: number | null = null
    let smoothTransition = false
    if (hub) {
        const t0 = performance.now()
        await bundle.ht.api.gotoNode(hub)
        await settle()
        transitionAfterRebuildMs = performance.now() - t0
        smoothTransition = transitionAfterRebuildMs > 5
    }

    return {
        vertexCount: graph.vertices.length,
        edgeCount: graph.edges.length,
        projectionNotes: proj.notes,
        rebuildFocusFrom: from,
        rebuildFocusTo: to,
        records,
        transitionAfterRebuildMs,
        smoothTransition,
        graphPayloadSeparate: graph.vertices.every(v => v.id && !('parent' in v)),
    }
}