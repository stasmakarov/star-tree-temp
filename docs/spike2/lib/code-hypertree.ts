import type { Graph } from '../graph/types.js'
import { projectCodeFocus, edgesForProjection, edgeRoleRelativeToFocus } from '../graph/code-focus-projection.js'
import { createGraphEdgeLayer, type GraphEdgeLayerState, type ResolvedGraphEdge } from '@spike/graph-edge-layer'
import { ensureSpike2EdgeMarkers } from './graph-edge-markers.js'
import {
    applyFocusSemantics,
    type NavMechanism,
    verifyCenterOnTarget,
    waitHypertreeIdle,
    renderedCenterDistance,
} from './focus-semantics.js'

const ROLE_STROKE = {
    outgoing: '#2a9d8f',
    incoming: '#e76f51',
    internal: '#888888',
}

export interface NavStepResult {
    mechanism: NavMechanism
    ms: number
    centerMatchesTarget: boolean | null
    renderedCenterDistance: number | null
}

export interface CodeHypertreeBundle {
    ht: any
    graph: Graph
    parent: HTMLElement
    getFocusId(): string
    layer: ReturnType<typeof createGraphEdgeLayer>
    reloadFocusA(focusId: string): Promise<NavStepResult>
    gotoPureB(graphId: string): Promise<NavStepResult>
    gotoHybridAb(graphId: string): Promise<NavStepResult>
    nodeByGraphId(id: string): any | null
    syncGraphEdges(): void
    setNodeClickHandler(h: NodeClickHandler): void
}

export type NodeClickHandler = (graphId: string) => void

function stepResult(
    mechanism: NavMechanism,
    ms: number,
    ht: any,
    treeParent: HTMLElement,
    targetId: string,
): NavStepResult {
    return {
        mechanism,
        ms,
        centerMatchesTarget: verifyCenterOnTarget(ht, targetId),
        renderedCenterDistance: renderedCenterDistance(ht, treeParent, targetId),
    }
}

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
            return edgeRoleRelativeToFocus(currentFocus, fromId, toId) === 'internal' ? 0.004 : 0.007
        },
    }

    const layer = createGraphEdgeLayer(edgeState)
    const stack: any[] = (hyt.defaultLayers().slice() as any[])
        .filter(s => !(typeof s === 'object' && s && (s as any).name === 'stem-arc'))
        .map(s => {
            if (typeof s === 'object' && s && (s as any).name === 'center-node') {
                return {
                    ...s,
                    options: { ...(s as any).options, hidden: false, hideOnDrag: false },
                }
            }
            return s
        })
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
        navigation: { start: { type: 'fit' as const }, origin: 'center' as const },
        interaction: {
            click: {
                action: 'none',
                onClick: (node: any) => {
                    const id = graphIdOf(node)
                    if (!id || !nodeClickHandler) return
                    void Promise.resolve().then(() => nodeClickHandler!(id))
                },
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
    if (svg) ensureSpike2EdgeMarkers(svg as SVGSVGElement)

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

    const flushView = () => {
        ht.update?.transformation?.()
        ht.unitdisk?.frame?.()
    }

    const syncGraphEdges = () => {
        flushView()
        layer.update.data()
        layer.update.transformation()
        layer.update.style()
    }

    const afterPointerFrame = () => {
        requestAnimationFrame(() => {
            syncGraphEdges()
        })
    }

    parent.addEventListener('pointerup', afterPointerFrame)
    parent.addEventListener('pointerleave', afterPointerFrame)

    syncGraphEdges()

    const reloadFocusA = async (fid: string): Promise<NavStepResult> => {
        currentFocus = fid
        const t0 = performance.now()
        ht.api.clearSelection()
        await ht.api.setModel(makeModel(fid) as any)
        ht.update?.data?.()
        syncGraphEdges()
        await waitHypertreeIdle(ht)
        flushView()
        await new Promise(r => setTimeout(r, 100))
        flushView()
        return stepResult('a', performance.now() - t0, ht, parent, fid)
    }

    const runGotoOnly = async (graphId: string): Promise<void> => {
        const n = nodeByGraphId(graphId)
        if (!n) throw new Error('node missing')
        ht.api.clearSelection()
        await ht.api.gotoNode(n)
        await waitHypertreeIdle(ht)
        flushView()
    }

    const applySemanticsAndSync = (graphId: string) => {
        currentFocus = graphId
        applyFocusSemantics(ht, graph, graphId)
        flushView()
        syncGraphEdges()
        requestAnimationFrame(() => syncGraphEdges())
    }

    const gotoPureB = async (graphId: string): Promise<NavStepResult> => {
        const t0 = performance.now()
        const n = nodeByGraphId(graphId)
        if (!n) {
            await reloadFocusA(graphId)
            return { ...stepResult('a-fallback', performance.now() - t0, ht, parent, graphId), mechanism: 'a-fallback' }
        }
        if (graphId === currentFocus) {
            return stepResult('b-goto', 0, ht, parent, graphId)
        }
        await runGotoOnly(graphId)
        applySemanticsAndSync(graphId)
        return stepResult('b-goto', performance.now() - t0, ht, parent, graphId)
    }

    const gotoHybridAb = async (graphId: string): Promise<NavStepResult> => {
        const t0 = performance.now()
        const n = nodeByGraphId(graphId)
        if (!n) {
            await reloadFocusA(graphId)
            return { ...stepResult('a-fallback', performance.now() - t0, ht, parent, graphId), mechanism: 'a-fallback' }
        }
        if (graphId === currentFocus) {
            return stepResult('b-goto', 0, ht, parent, graphId)
        }
        await runGotoOnly(graphId)
        ht.api.clearSelection()
        await ht.api.setModel(makeModel(graphId) as any)
        currentFocus = graphId
        ht.update?.data?.()
        syncGraphEdges()
        await waitHypertreeIdle(ht)
        return stepResult('b-rebuild', performance.now() - t0, ht, parent, graphId)
    }

    const setNodeClickHandler = (h: NodeClickHandler) => { nodeClickHandler = h }

    return {
        ht,
        graph,
        parent,
        getFocusId: () => currentFocus,
        layer,
        reloadFocusA,
        gotoPureB,
        gotoHybridAb,
        nodeByGraphId,
        syncGraphEdges,
        setNodeClickHandler,
    }
}