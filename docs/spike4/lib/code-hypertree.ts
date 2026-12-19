import type { Graph } from '../graph/types.js'
import { edgeRoleRelativeToFocus } from '../graph/code-focus-projection.js'
import {
    buildPersistentSpanningTree,
    canonicalSpanningTreeRoot,
    type PersistentSpanningProjection,
} from '../graph/persistent-spanning-projection.js'
import type { HubsMode } from '../graph/hub-filter.js'
import { buildMountGraph } from '../graph/hub-filter.js'
import { createGraphEdgeLayer, type GraphEdgeLayerState, type ResolvedGraphEdge } from '@spike/graph-edge-layer'
import { ensureSpike3EdgeMarkers } from './graph-edge-markers.js'
import {
    applyFocusSemantics,
    centerGraphId,
    directNeighborIds,
    verifyCenterOnTarget,
    waitHypertreeIdle,
    renderedCenterDistance,
    settleRenderedLayout,
    takeCircleResolveMethod,
    centerMeasuredByFromResolve,
    graphIdOfNode,
    type NavMechanism,
} from './focus-semantics.js'
import { RENDERED_CENTER_THRESHOLD } from './context-metrics.js'
import { GraphNodeIndex } from './node-index.js'

const ROLE_STROKE = {
    outgoing: '#2a9d8f',
    incoming: '#e76f51',
    internal: '#888888',
}

const FADED_STROKE = '#c8c8c8'

export type EdgesDiagnostic = 'all' | 'focus' | 'tree' | 'none'
export type NodesDiagnostic = 'all' | 'culled'
export type LabelsDiagnostic = 'priority' | 'default' | 'off'

export interface DiagnosticOptions {
    edges: EdgesDiagnostic
    nodes: NodesDiagnostic
    labels: LabelsDiagnostic
}

export interface NavStepResult {
    mechanism: NavMechanism
    ms: number
    gotoSettleMs?: number
    centerMatchesTarget: boolean | null
    renderedCenterDistance: number | null
    rebuildReason?: string
    centerMeasuredBy?: 'direct' | 'fallback' | null
}

export interface CodeHypertreeBundle {
    ht: any
    fullGraph: Graph
    getMountGraph(): Graph
    parent: HTMLElement
    index: GraphNodeIndex
    sessionTreeRoot: string
    getInitialMountMs(): number | null
    getFocusId(): string
    getPersistent(): PersistentSpanningProjection
    getRebuildCount(): number
    getDiagnostics(): DiagnosticOptions
    getHubsMode(): HubsMode
    getMountStats(): ReturnType<typeof buildMountGraph>['stats']
    getDisconnectedAfterFilter(): string[]
    gotoPersistentC(graphId: string): Promise<NavStepResult>
    setHubsMode(mode: HubsMode): Promise<void>
    setDiagnostics(partial: Partial<DiagnosticOptions>): Promise<void>
    nodeByGraphId(id: string): any | null
    syncGraphEdges(): void
    rebuildNodeIndex(): void
    setNodeClickHandler(h: NodeClickHandler): void
    isClassMounted(fqcn: string): boolean
}

export type NodeClickHandler = (graphId: string) => void

function remainingDirectedDegree(graph: Graph, focusId: string, id: string): number {
    let n = 0
    for (const e of graph.edges) {
        if (e.kind !== 'calls' || !e.directed) continue
        if (e.from === id || e.to === id) {
            const other = e.from === id ? e.to : e.from
            if (other !== focusId) n++
        }
    }
    return n
}

function stepResult(
    mechanism: NavMechanism,
    ms: number,
    ht: any,
    treeParent: HTMLElement,
    index: GraphNodeIndex,
    targetId: string,
    extra?: { rebuildReason?: string, gotoSettleMs?: number },
): NavStepResult {
    const renderedCenterDistanceVal = renderedCenterDistance(ht, treeParent, index, targetId)
    const centerMeasuredBy = centerMeasuredByFromResolve(takeCircleResolveMethod())
    return {
        mechanism,
        ms,
        centerMatchesTarget: verifyCenterOnTarget(ht, targetId),
        renderedCenterDistance: renderedCenterDistanceVal,
        centerMeasuredBy,
        ...extra,
    }
}

export async function createCodeHypertree(
    hyt: typeof import('d3-hypertree'),
    parent: HTMLElement,
    fullGraph: Graph,
    sessionTreeRoot: string,
    focusId: string,
    diagnostics: DiagnosticOptions,
    hubsMode: HubsMode,
    onNodeClick?: NodeClickHandler,
): Promise<CodeHypertreeBundle> {
    let currentFocus = focusId
    let currentDiagnostics = { ...diagnostics }
    let currentHubsMode = hubsMode
    let nodeClickHandler = onNodeClick
    let deferGraphEdges = false

    let mountPack = buildMountGraph(fullGraph, hubsMode, sessionTreeRoot)
    let mountGraph = mountPack.mountGraph
    let persistent = buildPersistentSpanningTree(mountGraph, sessionTreeRoot)
    let loadedVertexSet = new Set(persistent.vertexIds)
    let rebuildCount = 0
    let initialMountMs: number | null = null
    const index = new GraphNodeIndex()

    const graphIdOf = graphIdOfNode

    let currentFocusNeighborSet = new Set<string>()

    const recomputeFocusNeighborSet = () => {
        currentFocusNeighborSet = new Set(directNeighborIds(fullGraph, currentFocus))
    }

    recomputeFocusNeighborSet()

    const isFocusOrDirectNeighbor = (n: any): boolean => {
        const id = graphIdOf(n)
        if (!id) return false
        if (id === currentFocus) return true
        return currentFocusNeighborSet.has(id)
    }

    const pinnedFocusNeighbors = (candidates: any[]): any[] => {
        const focus = currentFocus
        const parentId = persistent.parentMap.get(focus) || ''
        const treeChildren: string[] = []
        for (const [id, p] of persistent.parentMap) {
            if (p === focus) treeChildren.push(id)
        }
        treeChildren.sort()
        const neighborSet = currentFocusNeighborSet
        const ordered: string[] = []
        if (parentId) ordered.push(parentId)
        ordered.push(...treeChildren)
        const remaining = [...neighborSet].filter(id => !ordered.includes(id))
        remaining.sort((a, b) =>
            remainingDirectedDegree(mountGraph, focus, a) - remainingDirectedDegree(mountGraph, focus, b),
        )
        ordered.push(...remaining)
        const byId = new Map<string, any>()
        for (const n of candidates) {
            const id = graphIdOf(n)
            if (id) byId.set(id, n)
        }
        const out: any[] = []
        for (const id of ordered) {
            const n = byId.get(id)
            if (n) out.push(n)
        }
        return out
    }

    const filterEdges = (): typeof mountGraph.edges => {
        const base = mountGraph.edges.filter(e => loadedVertexSet.has(e.from) && loadedVertexSet.has(e.to))
        if (currentDiagnostics.edges === 'none') return []
        if (currentDiagnostics.edges === 'tree') {
            return base.filter(e => persistent.treeEdgeIds.has(e.id))
        }
        if (currentDiagnostics.edges === 'focus') {
            return base.filter(e => e.from === currentFocus || e.to === currentFocus)
        }
        return base
    }

    const edgeState: GraphEdgeLayerState = {
        getGraphEdges: () => {
            if (deferGraphEdges) return []
            return filterEdges()
        },
        resolveNode: (id: string) => index.get(id),
        selected: new Set(),
        highlighted: new Set(),
        strokeForKind: (_kind, edge: ResolvedGraphEdge) => {
            const fromId = edge.source?.data?.data?.graphId || edge.source?.data?.name || ''
            const toId = edge.target?.data?.data?.graphId || edge.target?.data?.name || ''
            const role = edgeRoleRelativeToFocus(currentFocus, fromId, toId)
            if (role === 'internal') return FADED_STROKE
            return ROLE_STROKE[role]
        },
        strokeWidth: (edge: ResolvedGraphEdge) => {
            const fromId = edge.source?.data?.data?.graphId || ''
            const toId = edge.target?.data?.data?.graphId || ''
            const role = edgeRoleRelativeToFocus(currentFocus, fromId, toId)
            return role === 'internal' ? 0.0025 : 0.008
        },
    }

    const layer = createGraphEdgeLayer(edgeState)
    const stackBase: any[] = (hyt.defaultLayers().slice() as any[])
        .filter(s => !(typeof s === 'object' && s && (s as any).name === 'stem-arc'))

    const stackPersistent: any[] = stackBase.filter(s =>
        !(typeof s === 'object' && s && ((s as any).name === 'labels-force' || (s as any).name === 'cells')),
    )

    const initBFS = (_ht: any, n: any) => {
        const d = n.data || {}
        const meta = d.data || {}
        n.precalc.label = meta.label || meta.shortLabel || d.name || ''
        n.precalc.clickable = true
    }

    const labelFilterConfig = () => {
        if (currentDiagnostics.labels === 'default' || currentDiagnostics.labels === 'off') return {}
        return {
            weights: {
                importance: (n: any) => (isFocusOrDirectNeighbor(n) ? 1 : 0.15),
            },
            labels: {
                filters: {
                    importance: { on: true, weight: 2 },
                },
                spacing: { on: true, em: 1.6 },
                quotas: {
                    root: { max: 1, show: 'evenIfNotVisible' },
                    highlighted: { max: 1, show: 'ifVisible' },
                    pinned: { max: 32, show: 'ifVisible', nodes: pinnedFocusNeighbors },
                    areas: { type: 'rings', bounds: [], max: [8], unusedTo: null },
                },
            },
        }
    }

    const patchStack = (s: any[]): any[] => {
        const linkIdx = s.findIndex(x => typeof x === 'object' && x && (x as any).name === 'link-arcs')
        const withEdges = s.slice()
        withEdges.splice(linkIdx >= 0 ? linkIdx + 1 : withEdges.length, 0, (ctx: any) => {
            layer.bindView(ctx)
            return layer
        })
        return withEdges.map(item => {
            if (typeof item !== 'object' || !item) return item
            const name = (item as any).name
            if (name === 'center-node') {
                return { ...item, options: { ...(item as any).options, hidden: false, hideOnDrag: false } }
            }
            if (name === 'nodes' && currentDiagnostics.nodes === 'all') {
                return { ...item, options: { ...(item as any).options, show: 'all' } }
            }
            if (name === 'labels' && currentDiagnostics.labels === 'off') {
                return { ...item, options: { ...(item as any).options, hidden: true } }
            }
            return item
        })
    }

    const stackPersistentWithEdges = patchStack(stackPersistent)

    const makeModelPersistent = () => ({
        view: { renderer: 'svg' as const, transition: false },
        navigation: { start: { type: 'fit' as const }, origin: 'center' as const },
        interaction: {
            animation: { duration: 350, far: 'geodesic' as const, speed: null },
            highlight: {
                node: currentDiagnostics.labels === 'priority' ? 'center' as const : 'mousehover' as const,
                update: 'live' as const,
                delay: 0,
            },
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
            loader: hyt.fromData(persistent.d3Root),
            initBFS,
        },
        lang: { initBFS: (_ht: any, n: any) => initBFS(_ht, n) },
        filter: labelFilterConfig(),
        layers: { stack: stackPersistentWithEdges },
    })

    const flushView = (ht: any) => {
        ht.update?.transformation?.()
        ht.unitdisk?.frame?.()
    }

    const rebuildNodeIndex = (ht: any) => {
        index.rebuild(ht, graphIdOf)
    }

    let ht: any
    const mountT0 = performance.now()
    deferGraphEdges = true
    ht = new hyt.Hypertree({ parent }, makeModelPersistent() as any)
    await ht.initPromise
    ht.stopAnimation?.()
    deferGraphEdges = false
    initialMountMs = performance.now() - mountT0

    const svg = parent.querySelector('svg')
    if (svg) ensureSpike3EdgeMarkers(svg as SVGSVGElement)

    rebuildNodeIndex(ht)

    const syncGraphEdges = () => {
        flushView(ht)
        layer.update.data()
        layer.update.transformation()
        layer.update.style()
    }

    parent.addEventListener('pointerup', () => requestAnimationFrame(() => syncGraphEdges()))
    parent.addEventListener('pointerleave', () => requestAnimationFrame(() => syncGraphEdges()))

    const applySemanticsAndSync = (graphId: string) => {
        currentFocus = graphId
        recomputeFocusNeighborSet()
        applyFocusSemantics(ht, fullGraph, graphId)
        ht.api.refreshNodeFlags()
        flushView(ht)
        syncGraphEdges()
        requestAnimationFrame(() => syncGraphEdges())
    }

    applySemanticsAndSync(focusId)
    const startNode = index.get(focusId)
    if (startNode && focusId !== sessionTreeRoot) {
        ht.api.clearSelection()
        await ht.api.gotoNode(startNode)
        await waitHypertreeIdle(ht)
        flushView(ht)
    }
    syncGraphEdges()

    const countDataNodes = (): number => index.size

    const swapModel = async (): Promise<void> => {
        deferGraphEdges = true
        ht.api.clearSelection()
        await ht.api.setModel(makeModelPersistent() as any)
        await ht.initPromise
        ht.stopAnimation?.()
        deferGraphEdges = false
        ht.update?.data?.()
        flushView(ht)
        await waitHypertreeIdle(ht, 12_000)
        rebuildNodeIndex(ht)
        applySemanticsAndSync(currentFocus)
        syncGraphEdges()
    }

    const isPersistentModelLoaded = (expectedRootId: string): boolean => {
        if (persistent.treeRootId !== expectedRootId) return false
        return countDataNodes() === persistent.vertexIds.length
    }

    const reloadPersistentModel = async (rootId: string, countRebuild = true): Promise<void> => {
        persistent = buildPersistentSpanningTree(mountGraph, rootId)
        loadedVertexSet = new Set(persistent.vertexIds)
        await swapModel()
        const nodes = countDataNodes()
        const expected = persistent.vertexIds.length
        if (nodes < 2 || nodes !== expected) {
            throw new Error(`[spike4 mode C] persistent load failed at ${rootId}: ${nodes} nodes, expected ${expected}`)
        }
        if (countRebuild) rebuildCount++
    }

    const remountForHubs = async (mode: HubsMode) => {
        const focusBefore = currentFocus
        currentHubsMode = mode
        mountPack = buildMountGraph(fullGraph, mode, sessionTreeRoot)
        mountGraph = mountPack.mountGraph
        const allowed = new Set(mountGraph.vertices.map(v => v.id))
        const focusStill = allowed.has(focusBefore) ? focusBefore : sessionTreeRoot
        if (!allowed.has(currentFocus)) {
            currentFocus = sessionTreeRoot
            recomputeFocusNeighborSet()
        }
        await reloadPersistentModel(sessionTreeRoot, true)
        if (focusStill !== currentFocus || centerGraphId(ht) !== focusStill) {
            await runGotoOnly(focusStill)
            applySemanticsAndSync(focusStill)
        }
    }

    const runGotoOnly = async (graphId: string): Promise<boolean> => {
        const n = index.get(graphId)
        if (!n) return false
        ht.api.clearSelection()
        await ht.api.gotoNode(n)
        await waitHypertreeIdle(ht)
        flushView(ht)
        return true
    }

    const measureCenter = async (targetId: string) => {
        await settleRenderedLayout(parent, ht, index, targetId, 2)
        return renderedCenterDistance(ht, parent, index, targetId)
    }

    const finishCenteringCheck = async (
        graphId: string,
        t0: number,
        gotoSettleMs: number,
    ): Promise<NavStepResult> => {
        let dist = await measureCenter(graphId)
        if (dist !== null && dist > RENDERED_CENTER_THRESHOLD) {
            const retryT0 = performance.now()
            ht.api.clearSelection()
            await runGotoOnly(graphId)
            applySemanticsAndSync(graphId)
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
            gotoSettleMs = performance.now() - retryT0
            dist = await measureCenter(graphId)
        }
        if (dist !== null && dist > RENDERED_CENTER_THRESHOLD) {
            await reloadPersistentModel(sessionTreeRoot, true)
            const recenterT0 = performance.now()
            await runGotoOnly(graphId)
            applySemanticsAndSync(graphId)
            await settleRenderedLayout(parent, ht, index, graphId, 2)
            gotoSettleMs = performance.now() - recenterT0
            return stepResult('c-rebuild', performance.now() - t0, ht, parent, index, graphId, {
                rebuildReason: 'centering-failure-after-retry',
                gotoSettleMs,
            })
        }
        return stepResult('c-goto', performance.now() - t0, ht, parent, index, graphId, { gotoSettleMs })
    }

    const gotoPersistentC = async (graphId: string): Promise<NavStepResult> => {
        if (!loadedVertexSet.has(graphId)) {
            return stepResult('c-fallback', 0, ht, parent, index, graphId, {
                rebuildReason: 'target-not-mounted',
            })
        }
        const t0 = performance.now()
        const requiredRoot = canonicalSpanningTreeRoot(mountGraph, graphId, sessionTreeRoot)

        if (!isPersistentModelLoaded(requiredRoot)) {
            const outside = persistent.treeRootId !== requiredRoot || !loadedVertexSet.has(graphId)
            await reloadPersistentModel(requiredRoot, outside)
            if (outside) {
                const gotoT0 = performance.now()
                if (!(await runGotoOnly(graphId))) {
                    return stepResult('c-fallback', performance.now() - t0, ht, parent, index, graphId, {
                        rebuildReason: 'goto-failed-after-outside-component-rebuild',
                    })
                }
                applySemanticsAndSync(graphId)
                await settleRenderedLayout(parent, ht, index, graphId, 2)
                const gotoSettleMs = performance.now() - gotoT0
                return stepResult('c-rebuild', performance.now() - t0, ht, parent, index, graphId, {
                    rebuildReason: 'target-outside-component',
                    gotoSettleMs,
                })
            }
        }

        const n = index.get(graphId)
        if (!n) {
            return stepResult('c-fallback', performance.now() - t0, ht, parent, index, graphId, {
                rebuildReason: 'node-missing-in-persistent-data',
            })
        }

        const gotoT0 = performance.now()
        if (graphId !== currentFocus) {
            if (!(await runGotoOnly(graphId))) {
                return stepResult('c-fallback', performance.now() - t0, ht, parent, index, graphId, {
                    rebuildReason: 'goto-failed',
                })
            }
            applySemanticsAndSync(graphId)
        } else {
            await runGotoOnly(graphId)
            applySemanticsAndSync(graphId)
        }
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
        const gotoSettleMs = performance.now() - gotoT0
        return finishCenteringCheck(graphId, t0, gotoSettleMs)
    }

    const setNodeClickHandler = (h: NodeClickHandler) => { nodeClickHandler = h }

    return {
        ht,
        fullGraph,
        getMountGraph: () => mountGraph,
        parent,
        index,
        sessionTreeRoot,
        getInitialMountMs: () => initialMountMs,
        getFocusId: () => currentFocus,
        getPersistent: () => persistent,
        getRebuildCount: () => rebuildCount,
        getDiagnostics: () => ({ ...currentDiagnostics }),
        getHubsMode: () => currentHubsMode,
        getMountStats: () => mountPack.stats,
        getDisconnectedAfterFilter: () => mountPack.disconnectedAfterFilter,
        gotoPersistentC,
        setHubsMode: remountForHubs,
        setDiagnostics: async (partial: Partial<DiagnosticOptions>) => {
            const next = { ...currentDiagnostics, ...partial }
            const needRemount = next.labels !== currentDiagnostics.labels
                || next.nodes !== currentDiagnostics.nodes
            currentDiagnostics = next
            if (needRemount) await swapModel()
            else {
                applySemanticsAndSync(currentFocus)
                syncGraphEdges()
            }
        },
        nodeByGraphId: (id: string) => index.get(id),
        syncGraphEdges,
        rebuildNodeIndex: () => rebuildNodeIndex(ht),
        setNodeClickHandler,
        isClassMounted: (fqcn: string) => loadedVertexSet.has(fqcn),
    }
}