import type { Graph } from '../graph/types.js'
import { projectCodeFocus, edgesForProjection, edgeRoleRelativeToFocus } from '../graph/code-focus-projection.js'
import {
    buildPersistentSpanningTree,
    type PersistentSpanningProjection,
} from '../graph/persistent-spanning-projection.js'
import { createGraphEdgeLayer, type GraphEdgeLayerState, type ResolvedGraphEdge } from '@spike/graph-edge-layer'
import { ensureSpike2EdgeMarkers } from './graph-edge-markers.js'
import {
    applyFocusSemantics,
    type NavMechanism,
    verifyCenterOnTarget,
    waitHypertreeIdle,
    renderedCenterDistance,
    settleRenderedLayout,
    SESSION_TREE_ROOT,
} from './focus-semantics.js'
import { RENDERED_CENTER_THRESHOLD } from './context-metrics.js'

const ROLE_STROKE = {
    outgoing: '#2a9d8f',
    incoming: '#e76f51',
    internal: '#888888',
}

const FADED_STROKE = '#c8c8c8'

export interface NavStepResult {
    mechanism: NavMechanism
    ms: number
    centerMatchesTarget: boolean | null
    renderedCenterDistance: number | null
    rebuildReason?: string
}

export interface CodeHypertreeBundle {
    ht: any
    graph: Graph
    parent: HTMLElement
    getFocusId(): string
    getPersistent(): PersistentSpanningProjection
    getRebuildCount(): number
    layer: ReturnType<typeof createGraphEdgeLayer>
    reloadFocusA(focusId: string): Promise<NavStepResult>
    gotoPureB(graphId: string): Promise<NavStepResult>
    gotoHybridAb(graphId: string): Promise<NavStepResult>
    gotoPersistentC(graphId: string): Promise<NavStepResult>
    ensurePersistentLoaded(): Promise<void>
    resetModeCForCompare(focusId: string): Promise<void>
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
    extra?: { rebuildReason?: string },
): NavStepResult {
    return {
        mechanism,
        ms,
        centerMatchesTarget: verifyCenterOnTarget(ht, targetId),
        renderedCenterDistance: renderedCenterDistance(ht, treeParent, targetId),
        ...extra,
    }
}

export type CodeHypertreeOptions = {
    /** `persistent` = full spanning tree on first mount (mode C). Default `hop` for A/B/AB. */
    startLayout?: 'hop' | 'persistent'
}

export async function createCodeHypertree(
    hyt: typeof import('d3-hypertree'),
    parent: HTMLElement,
    graph: Graph,
    focusId: string,
    onNodeClick?: NodeClickHandler,
    options: CodeHypertreeOptions = {},
): Promise<CodeHypertreeBundle> {
    const startLayout = options.startLayout ?? 'hop'
    let currentFocus = focusId
    let nodeClickHandler = onNodeClick
    let edgeProjectionMode: 'focus-hop' | 'persistent' = 'focus-hop'
    /** Avoid resolving full call-graph edges during Hypertree init (can block initPromise). */
    let deferGraphEdges = false
    let persistent = buildPersistentSpanningTree(graph, SESSION_TREE_ROOT)
    let loadedVertexSet = new Set(persistent.vertexIds)
    let rebuildCount = 0

    const edgeState: GraphEdgeLayerState = {
        getGraphEdges: () => {
            if (deferGraphEdges) return []
            if (edgeProjectionMode === 'persistent') {
                return graph.edges.filter(e => loadedVertexSet.has(e.from) && loadedVertexSet.has(e.to))
            }
            const proj = projectCodeFocus(graph, currentFocus)
            return edgesForProjection(graph, proj.vertexIds)
        },
        resolveNode: () => null,
        selected: new Set(),
        highlighted: new Set(),
        strokeForKind: (_kind, edge: ResolvedGraphEdge) => {
            const fromId = edge.source?.data?.data?.graphId || edge.source?.data?.name || ''
            const toId = edge.target?.data?.data?.graphId || edge.target?.data?.name || ''
            if (edgeProjectionMode === 'persistent') {
                const role = edgeRoleRelativeToFocus(currentFocus, fromId, toId)
                if (role === 'internal') return FADED_STROKE
                return ROLE_STROKE[role]
            }
            return ROLE_STROKE[edgeRoleRelativeToFocus(currentFocus, fromId, toId)] || '#888'
        },
        strokeWidth: (edge: ResolvedGraphEdge) => {
            const fromId = edge.source?.data?.data?.graphId || ''
            const toId = edge.target?.data?.data?.graphId || ''
            const role = edgeRoleRelativeToFocus(currentFocus, fromId, toId)
            if (edgeProjectionMode === 'persistent') {
                return role === 'internal' ? 0.0025 : 0.008
            }
            return role === 'internal' ? 0.004 : 0.007
        },
    }

    const layer = createGraphEdgeLayer(edgeState)
    const stackBase: any[] = (hyt.defaultLayers().slice() as any[])
        .filter(s => !(typeof s === 'object' && s && (s as any).name === 'stem-arc'))

    /** labels-force never settles on ~36-node Java graphs (blocks initPromise). */
    const stackPersistent: any[] = stackBase.filter(s =>
        !(typeof s === 'object' && s && ((s as any).name === 'labels-force' || (s as any).name === 'cells')),
    )

    const buildLoaderHop = (fid: string) => hyt.fromData(projectCodeFocus(graph, fid).d3Root)
    const buildLoaderPersistent = () => hyt.fromData(persistent.d3HypertreeRoot)

    const graphIdOf = (node: any): string | null => {
        if (!node) return null
        const d = node.data || {}
        return (d.data && d.data.graphId) || d.name || null
    }

    const initBFS = (_ht: any, n: any) => {
        const d = n.data || {}
        const meta = d.data || {}
        n.precalc.label = meta.label || meta.shortLabel || d.name || ''
        n.precalc.clickable = true
    }

    const stackHopWithEdges: any[] = (() => {
        const s = stackBase.slice()
        const linkIdx = s.findIndex(x => typeof x === 'object' && x && (x as any).name === 'link-arcs')
        s.splice(linkIdx >= 0 ? linkIdx + 1 : s.length, 0, (ctx: any) => {
            layer.bindView(ctx)
            return layer
        })
        return s.map(item => {
            if (typeof item === 'object' && item && (item as any).name === 'center-node') {
                return { ...item, options: { ...(item as any).options, hidden: false, hideOnDrag: false } }
            }
            return item
        })
    })()

    const stackPersistentWithEdges: any[] = (() => {
        const s = stackPersistent.slice()
        const linkIdx = s.findIndex(x => typeof x === 'object' && x && (x as any).name === 'link-arcs')
        s.splice(linkIdx >= 0 ? linkIdx + 1 : s.length, 0, (ctx: any) => {
            layer.bindView(ctx)
            return layer
        })
        return s.map(item => {
            if (typeof item === 'object' && item && (item as any).name === 'center-node') {
                return { ...item, options: { ...(item as any).options, hidden: false, hideOnDrag: false } }
            }
            return item
        })
    })()

    const makeModelHop = (fid: string) => ({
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
            loader: buildLoaderHop(fid),
            initBFS,
        },
        lang: { initBFS: (_ht: any, n: any) => initBFS(_ht, n) },
        layers: { stack: stackHopWithEdges },
    })

    const makeModelPersistent = () => ({
        view: { renderer: 'svg' as const, transition: false },
        navigation: { start: { type: 'root' as const, name: persistent.treeRootId }, origin: 'center' as const },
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
            loader: buildLoaderPersistent,
            initBFS,
        },
        lang: { initBFS: (_ht: any, n: any) => initBFS(_ht, n) },
        layers: { stack: stackPersistentWithEdges },
    })

    if (startLayout === 'persistent') {
        edgeProjectionMode = 'persistent'
    }

    const swapModel = async (model: any): Promise<void> => {
        deferGraphEdges = true
        ht.api.clearSelection()
        try {
            await Promise.race([
                ht.api.setModel(model as any),
                new Promise<void>(r => setTimeout(r, 3500)),
            ])
        } catch {
            /* spike: setModel can reject on large trees */
        }
        ht.stopAnimation?.()
        deferGraphEdges = false
        ht.update?.data?.()
        flushView()
        await waitHypertreeIdle(ht, 6000)
        syncGraphEdges()
    }

    let ht: any = new hyt.Hypertree({ parent }, makeModelHop(focusId) as any)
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
        requestAnimationFrame(() => syncGraphEdges())
    }

    parent.addEventListener('pointerup', afterPointerFrame)
    parent.addEventListener('pointerleave', afterPointerFrame)

    syncGraphEdges()

    const measureCenter = async (targetId: string) => {
        await settleRenderedLayout(parent, ht, targetId, 2)
        return renderedCenterDistance(ht, parent, targetId)
    }

    const countDataNodes = (): number => {
        let c = 0
        ht.data?.each?.(() => { c++ })
        return c
    }

    const reloadPersistentModel = async (rootId: string, reason: string, countRebuild = true): Promise<void> => {
        persistent = buildPersistentSpanningTree(graph, rootId)
        loadedVertexSet = new Set(persistent.vertexIds)
        edgeProjectionMode = 'persistent'
        await swapModel({
            ...makeModelHop(rootId),
            data: {
                loader: buildLoaderPersistent,
                initBFS,
            },
        })
        if (countDataNodes() < 2) {
            console.warn('[spike2 mode C] spanning layout swap produced no data; hop star fallback at', rootId)
            await swapModel(makeModelHop(rootId))
        }
        if (countRebuild) rebuildCount++
        console.info('[spike2 mode C] rebuild', reason, 'treeRoot=', rootId)
    }

    const ensurePersistentLoaded = async (): Promise<void> => {
        if (edgeProjectionMode === 'persistent') return
        await reloadPersistentModel(SESSION_TREE_ROOT, 'initial-persistent-load', false)
    }

    if (startLayout === 'persistent') {
        await ensurePersistentLoaded()
    }

    const resetModeCForCompare = async (focusId: string): Promise<void> => {
        rebuildCount = 0
        if (edgeProjectionMode !== 'persistent') {
            await reloadPersistentModel(SESSION_TREE_ROOT, 'compare-reset', false)
        }
        currentFocus = focusId
        applyFocusSemantics(ht, graph, focusId)
        const n = nodeByGraphId(focusId)
        if (n) {
            ht.api.clearSelection()
            await ht.api.gotoNode(n)
            await waitHypertreeIdle(ht)
            flushView()
        }
        syncGraphEdges()
    }

    const reloadFocusA = async (fid: string): Promise<NavStepResult> => {
        edgeProjectionMode = 'focus-hop'
        currentFocus = fid
        const t0 = performance.now()
        await swapModel(makeModelHop(fid))
        await settleRenderedLayout(parent, ht, fid, 2)
        return stepResult('a', performance.now() - t0, ht, parent, fid)
    }

    const runGotoOnly = async (graphId: string): Promise<boolean> => {
        const n = nodeByGraphId(graphId)
        if (!n) return false
        ht.api.clearSelection()
        await ht.api.gotoNode(n)
        await waitHypertreeIdle(ht)
        flushView()
        return true
    }

    const applySemanticsAndSync = (graphId: string) => {
        currentFocus = graphId
        applyFocusSemantics(ht, graph, graphId)
        flushView()
        syncGraphEdges()
        requestAnimationFrame(() => syncGraphEdges())
    }

    const gotoPureB = async (graphId: string): Promise<NavStepResult> => {
        edgeProjectionMode = 'focus-hop'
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
        await settleRenderedLayout(parent, ht, graphId, 1)
        return stepResult('b-goto', performance.now() - t0, ht, parent, graphId)
    }

    const gotoHybridAb = async (graphId: string): Promise<NavStepResult> => {
        edgeProjectionMode = 'focus-hop'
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
        currentFocus = graphId
        await swapModel(makeModelHop(graphId))
        await settleRenderedLayout(parent, ht, graphId, 2)
        return stepResult('b-rebuild', performance.now() - t0, ht, parent, graphId)
    }

    const gotoPersistentC = async (graphId: string): Promise<NavStepResult> => {
        const t0 = performance.now()
        edgeProjectionMode = 'persistent'

        if (!loadedVertexSet.has(graphId)) {
            await reloadPersistentModel(graphId, 'target-not-in-loaded-component', true)
            applySemanticsAndSync(graphId)
            const n0 = nodeByGraphId(graphId)
            if (n0) {
                await runGotoOnly(graphId)
                applySemanticsAndSync(graphId)
            }
            await settleRenderedLayout(parent, ht, graphId, 2)
            return stepResult('c-rebuild', performance.now() - t0, ht, parent, graphId, {
                rebuildReason: 'target-not-in-loaded-component',
            })
        }

        await ensurePersistentLoaded()

        let n = nodeByGraphId(graphId)
        if (!n) {
            await reloadFocusA(graphId)
            applySemanticsAndSync(graphId)
            n = nodeByGraphId(graphId)
            if (!n) {
                return stepResult('c-fallback', performance.now() - t0, ht, parent, graphId, {
                    rebuildReason: 'node-missing-after-load',
                })
            }
        }

        if (graphId === currentFocus) {
            return stepResult('c-goto', 0, ht, parent, graphId)
        }

        if (!(await runGotoOnly(graphId))) {
            await reloadFocusA(graphId)
        }
        applySemanticsAndSync(graphId)
        let dist = await measureCenter(graphId)

        if (dist !== null && dist > RENDERED_CENTER_THRESHOLD) {
            ht.api.clearSelection()
            await runGotoOnly(graphId)
            applySemanticsAndSync(graphId)
            dist = await measureCenter(graphId)
        }

        if (dist !== null && dist > RENDERED_CENTER_THRESHOLD) {
            await reloadPersistentModel(SESSION_TREE_ROOT, 'centering-failure-after-retry', true)
            await runGotoOnly(graphId)
            applySemanticsAndSync(graphId)
            await settleRenderedLayout(parent, ht, graphId, 2)
            return stepResult('c-rebuild', performance.now() - t0, ht, parent, graphId, {
                rebuildReason: 'centering-failure-after-retry',
            })
        }

        return stepResult('c-goto', performance.now() - t0, ht, parent, graphId)
    }

    const setNodeClickHandler = (h: NodeClickHandler) => { nodeClickHandler = h }

    return {
        ht,
        graph,
        parent,
        getFocusId: () => currentFocus,
        getPersistent: () => persistent,
        getRebuildCount: () => rebuildCount,
        layer,
        reloadFocusA,
        gotoPureB,
        gotoHybridAb,
        gotoPersistentC,
        ensurePersistentLoaded,
        resetModeCForCompare,
        nodeByGraphId,
        syncGraphEdges,
        setNodeClickHandler,
    }
}