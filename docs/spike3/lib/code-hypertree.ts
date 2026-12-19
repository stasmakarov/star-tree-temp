import type { Graph } from '../graph/types.js'
import { edgeRoleRelativeToFocus } from '../graph/code-focus-projection.js'
import {
    buildPersistentSpanningTree,
    canonicalSpanningTreeRoot,
    type PersistentSpanningProjection,
} from '../graph/persistent-spanning-projection.js'
import { createGraphEdgeLayer, type GraphEdgeLayerState, type ResolvedGraphEdge } from '@spike/graph-edge-layer'
import { ensureSpike3EdgeMarkers } from './graph-edge-markers.js'
import {
    applyFocusSemantics,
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
export type LabelsDiagnostic = 'on' | 'off'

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
    graph: Graph
    parent: HTMLElement
    index: GraphNodeIndex
    sessionTreeRoot: string
    getInitialMountMs(): number | null
    getFocusId(): string
    getPersistent(): PersistentSpanningProjection
    getRebuildCount(): number
    getDiagnostics(): DiagnosticOptions
    gotoPersistentC(graphId: string): Promise<NavStepResult>
    nodeByGraphId(id: string): any | null
    syncGraphEdges(): void
    rebuildNodeIndex(): void
    setNodeClickHandler(h: NodeClickHandler): void
}

export type NodeClickHandler = (graphId: string) => void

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
    graph: Graph,
    sessionTreeRoot: string,
    focusId: string,
    diagnostics: DiagnosticOptions,
    onNodeClick?: NodeClickHandler,
): Promise<CodeHypertreeBundle> {
    let currentFocus = focusId
    let nodeClickHandler = onNodeClick
    let deferGraphEdges = false
    let persistent = buildPersistentSpanningTree(graph, sessionTreeRoot)
    let loadedVertexSet = new Set(persistent.vertexIds)
    let rebuildCount = 0
    let initialMountMs: number | null = null
    const index = new GraphNodeIndex()

    const graphIdOf = graphIdOfNode

    const filterEdges = (): typeof graph.edges => {
        const base = graph.edges.filter(e => loadedVertexSet.has(e.from) && loadedVertexSet.has(e.to))
        if (diagnostics.edges === 'none') return []
        if (diagnostics.edges === 'tree') {
            return base.filter(e => persistent.treeEdgeIds.has(e.id))
        }
        if (diagnostics.edges === 'focus') {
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
            if (name === 'nodes' && diagnostics.nodes === 'all') {
                return { ...item, options: { ...(item as any).options, show: 'all' } }
            }
            if (name === 'labels' && diagnostics.labels === 'off') {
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

    applyFocusSemantics(ht, graph, focusId)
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
        syncGraphEdges()
    }

    const isPersistentModelLoaded = (expectedRootId: string): boolean => {
        if (persistent.treeRootId !== expectedRootId) return false
        return countDataNodes() === persistent.vertexIds.length
    }

    const reloadPersistentModel = async (rootId: string, countRebuild = true): Promise<void> => {
        persistent = buildPersistentSpanningTree(graph, rootId)
        loadedVertexSet = new Set(persistent.vertexIds)
        await swapModel()
        const nodes = countDataNodes()
        const expected = persistent.vertexIds.length
        if (nodes < 2 || nodes !== expected) {
            throw new Error(`[spike3 mode C] persistent load failed at ${rootId}: ${nodes} nodes, expected ${expected}`)
        }
        if (countRebuild) rebuildCount++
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

    const applySemanticsAndSync = (graphId: string) => {
        currentFocus = graphId
        applyFocusSemantics(ht, graph, graphId)
        flushView(ht)
        syncGraphEdges()
        requestAnimationFrame(() => syncGraphEdges())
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
        const t0 = performance.now()
        const requiredRoot = canonicalSpanningTreeRoot(graph, graphId, sessionTreeRoot)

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
        graph,
        parent,
        index,
        sessionTreeRoot,
        getInitialMountMs: () => initialMountMs,
        getFocusId: () => currentFocus,
        getPersistent: () => persistent,
        getRebuildCount: () => rebuildCount,
        getDiagnostics: () => diagnostics,
        gotoPersistentC,
        nodeByGraphId: (id: string) => index.get(id),
        syncGraphEdges,
        rebuildNodeIndex: () => rebuildNodeIndex(ht),
        setNodeClickHandler,
    }
}