import type { Graph } from '../graph/types.js'
import { projectFocusTree } from '../graph/focus-projection.js'
import { createGraphEdgeLayer, ensureGraphEdgeMarker, type GraphEdgeLayerState } from '../layers/graph-edge-layer.js'

export interface GraphHypertreeBundle {
    ht: any
    hyt: typeof import('d3-hypertree')
    graph: Graph
    edgeState: GraphEdgeLayerState
    layer: ReturnType<typeof createGraphEdgeLayer>
    focusId: string
    reloadFocus(focusId: string): Promise<void>
    nodeByGraphId(id: string): any | null
}

export async function createGraphHypertree(
    hyt: typeof import('d3-hypertree'),
    parent: HTMLElement,
    graph: Graph,
    focusId: string,
    graphEdges: () => Graph['edges'],
): Promise<GraphHypertreeBundle> {
    const edgeState: GraphEdgeLayerState = {
        getGraphEdges: graphEdges,
        resolveNode: () => null,
        selected: new Set(),
        highlighted: new Set(),
        strokeForKind: kind => ({ depends: '#4a90d9', relates: '#7b68a6', blocks: '#c44', calls: '#2a9d8f', imports: '#e9c46a' }[kind] || '#888'),
    }

    const layer = createGraphEdgeLayer(edgeState)
    let ht: any

    const stack: any[] = hyt.defaultLayers().slice() as any[]
    const linkIdx = stack.findIndex(s => typeof s === 'object' && s && (s as any).name === 'link-arcs')
    const insertAt = linkIdx >= 0 ? linkIdx + 1 : stack.length
    stack.splice(insertAt, 0, (ctx: any) => {
        layer.bindView(ctx)
        return layer
    })

    const buildLoader = (fid: string) => {
        const proj = projectFocusTree(graph, fid)
        return hyt.fromData(proj.d3Root)
    }

    const makeModel = (fid: string) => ({
        view: { renderer: 'svg' as const },
        navigation: { start: { type: 'fit' as const } },
        data: {
            loader: buildLoader(fid),
            initBFS: (_ht: any, n: any) => {
                const d = n.data || {}
                const meta = d.data || {}
                n.precalc.label = meta.label || d.name || meta.graphId || ''
                n.precalc.clickable = true
            },
        },
        lang: { initBFS: (_ht: any, n: any) => {
            const d = n.data || {}
            const meta = d.data || {}
            n.precalc.label = meta.label || d.name || ''
        } },
        layers: { stack },
    })

    ht = new hyt.Hypertree({ parent }, makeModel(focusId))
    await ht.initPromise
    const svg = parent.querySelector('svg')
    if (svg) ensureGraphEdgeMarker(svg as SVGSVGElement)
    ht.update?.data?.()

    const nodeByGraphId = (id: string): any | null => {
        if (!ht.data) return null
        let found: any = null
        ht.data.each((n: any) => {
            const d = n.data || {}
            const gid = (d.data && d.data.graphId) || d.name
            if (!found && gid === id) found = n
        })
        return found
    }
    edgeState.resolveNode = nodeByGraphId
    const syncGraphEdges = () => {
        ht.unitdisk?.frame?.('transform')
        layer.update.data()
        layer.update.transformation()
    }
    syncGraphEdges()

    const reloadFocus = async (fid: string) => {
        await ht.api.setModel(makeModel(fid))
        ht.update?.data?.()
        syncGraphEdges()
    }

    return { ht, hyt, graph, edgeState, layer, focusId, reloadFocus, nodeByGraphId }
}