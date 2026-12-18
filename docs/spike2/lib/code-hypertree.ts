import type { Graph } from '../graph/types.js'
import { projectCodeFocus, edgesForProjection, edgeRoleRelativeToFocus } from '../graph/code-focus-projection.js'
import { createGraphEdgeLayer, ensureGraphEdgeMarker, type GraphEdgeLayerState, type ResolvedGraphEdge } from '@spike/graph-edge-layer'

const ROLE_STROKE = {
    outgoing: '#2a9d8f',
    incoming: '#e76f51',
    internal: '#888888',
}

export interface CodeHypertreeBundle {
    ht: any
    graph: Graph
    focusId: string
    layer: ReturnType<typeof createGraphEdgeLayer>
    reloadFocusA(focusId: string): Promise<number>
    gotoFocusB(graphId: string): Promise<{ mode: 'b' | 'a-fallback', ms: number }>
    nodeByGraphId(id: string): any | null
    syncGraphEdges(): void
    setNodeClickHandler(h: NodeClickHandler): void
}

export type NodeClickHandler = (graphId: string) => void

export async function createCodeHypertree(
    hyt: typeof import('d3-hypertree'),
    parent: HTMLElement,
    graph: Graph,
    focusId: string,
    onNodeClick?: NodeClickHandler,
): Promise<CodeHypertreeBundle> {
    let currentFocus = focusId
    let nodeClickHandler = onNodeClick

    const edgeState: GraphEdgeLayerState = {
        getGraphEdges: () => {
            const proj = projectCodeFocus(graph, currentFocus)
            return edgesForProjection(graph, proj.vertexIds)
        },
        resolveNode: () => null,
        selected: new Set(),
        highlighted: new Set(),
        strokeForKind: (_kind, edge: ResolvedGraphEdge) => {
            const fromId = edge.source?.data?.data?.graphId || edge.source?.data?.name || ''
            const toId = edge.target?.data?.data?.graphId || edge.target?.data?.name || ''
            return ROLE_STROKE[edgeRoleRelativeToFocus(currentFocus, fromId, toId)] || '#888'
        },
        strokeWidth: (edge: ResolvedGraphEdge) => {
            const fromId = edge.source?.data?.data?.graphId || ''
            const toId = edge.target?.data?.data?.graphId || ''
            return edgeRoleRelativeToFocus(currentFocus, fromId, toId) === 'internal' ? 0.003 : 0.005
        },
    }

    const layer = createGraphEdgeLayer(edgeState)
    const stack: any[] = hyt.defaultLayers().slice() as any[]
    const linkIdx = stack.findIndex(s => typeof s === 'object' && s && (s as any).name === 'link-arcs')
    stack.splice(linkIdx >= 0 ? linkIdx + 1 : stack.length, 0, (ctx: any) => {
        layer.bindView(ctx)
        return layer
    })

    const buildLoader = (fid: string) => hyt.fromData(projectCodeFocus(graph, fid).d3Root)

    const graphIdOf = (node: any): string | null => {
        if (!node) return null
        const d = node.data || {}
        return (d.data && d.data.graphId) || d.name || null
    }

    const makeModel = (fid: string) => ({
        view: { renderer: 'svg' as const },
        navigation: { start: { type: 'fit' as const } },
        interaction: {
            click: { action: 'select' },
            onClick: (node: any) => {
                const id = graphIdOf(node)
                if (id && nodeClickHandler) nodeClickHandler(id)
            },
        },
        data: {
            loader: buildLoader(fid),
            initBFS: (_ht: any, n: any) => {
                const d = n.data || {}
                const meta = d.data || {}
                n.precalc.label = meta.label || meta.shortLabel || d.name || ''
                n.precalc.clickable = true
            },
        },
        lang: { initBFS: (_ht: any, n: any) => {
            const d = n.data || {}
            const meta = d.data || {}
            n.precalc.label = meta.label || meta.shortLabel || d.name || ''
        } },
        layers: { stack },
    })

    let ht: any = new hyt.Hypertree({ parent }, makeModel(focusId) as any)
    await ht.initPromise
    const svg = parent.querySelector('svg')
    if (svg) ensureGraphEdgeMarker(svg as SVGSVGElement)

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
    edgeState.resolveNode = id => nodeByGraphId(id)

    const syncGraphEdges = () => {
        ht.unitdisk?.frame?.('transform')
        layer.update.data()
        layer.update.transformation()
    }
    syncGraphEdges()

    const reloadFocusA = async (fid: string): Promise<number> => {
        currentFocus = fid
        const t0 = performance.now()
        await ht.api.setModel(makeModel(fid) as any)
        ht.update?.data?.()
        syncGraphEdges()
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
        const ms = performance.now() - t0
        return ms
    }

    const gotoFocusB = async (graphId: string): Promise<{ mode: 'b' | 'a-fallback', ms: number }> => {
        const t0 = performance.now()
        const n = nodeByGraphId(graphId)
        const inProjection = !!n
        if (inProjection && graphId !== currentFocus) {
            await ht.api.gotoNode(n)
            currentFocus = graphId
            syncGraphEdges()
            return { mode: 'b', ms: performance.now() - t0 }
        }
        await reloadFocusA(graphId)
        return { mode: 'a-fallback', ms: performance.now() - t0 }
    }

    const setNodeClickHandler = (h: NodeClickHandler) => { nodeClickHandler = h }

    return { ht, graph, focusId: currentFocus, layer, reloadFocusA, gotoFocusB, nodeByGraphId, syncGraphEdges, setNodeClickHandler }
}