import type { Graph } from '../graph/types.js'
import type { DatasetMeta } from './load-java-graph.js'
import {
    createCodeHypertree,
    type CodeHypertreeBundle,
    type DiagnosticOptions,
    type NavStepResult,
} from './code-hypertree.js'
import { measureDom, type DomSnapshot } from './dom-metrics.js'
import {
    analyzeDirectNeighbors,
    captureContextSnapshot,
    continuityBetween,
    probeVisibilityRebuild,
} from './context-metrics.js'
import {
    centerGraphId,
    countMissingNeighborsInView,
    labeledGraphIdsFromDom,
    measureRenderedFocus,
    visibleGraphIdsFromDom,
} from './focus-semantics.js'

export interface MountMetrics {
    modeCMountMs: number | null
    dataNodeCount: number
    dom: DomSnapshot
    visibleNodes: number
    visibleLabels: number
    visibleEdgePaths: number
}

export interface StressStepSample {
    targetId: string
    mechanism: string
    ms: number
    gotoSettleMs: number | null
    renderedCenterDistance: number | null
    missingNeighbors: number
    rebuildCount: number
    visibleRetention: number | null
    meanDisplacementPx: number | null
    unmeasurableCount: number | null
    neighborBuckets: ReturnType<typeof analyzeDirectNeighbors> | null
}

function measureView(ht: any) {
    const cache = ht.unitdisk?.cache ?? ht.state?.transformation?.cache
    const nodes = cache?.unculledNodes?.filter((n: any) => !n.isOut) || []
    const center = cache?.centerNode
    const labels = nodes.filter((n: any) => n.precalc?.label && n.flags).length
    const edges = document.querySelectorAll('#graph-edges path').length
    return { visibleNodes: nodes.length, visibleLabels: labels, visibleEdgePaths: edges, center }
}

export async function initStressApp(
    hyt: typeof import('d3-hypertree'),
    parent: HTMLElement,
    graph: Graph,
    meta: DatasetMeta,
    diagnostics: DiagnosticOptions,
) {
    const start = meta.sessionTreeRoot
    const bundle = await createCodeHypertree(hyt, parent, graph, start, start, diagnostics)

    const mountMetrics = (): MountMetrics => {
        const v = measureView(bundle.ht)
        return {
            modeCMountMs: bundle.getInitialMountMs(),
            dataNodeCount: bundle.index.size,
            dom: measureDom(parent),
            visibleNodes: v.visibleNodes,
            visibleLabels: v.visibleLabels,
            visibleEdgePaths: v.visibleEdgePaths,
        }
    }

    let snapshotBefore = captureContextSnapshot(bundle.ht, parent, bundle.index)

    const buildStepSample = (
        targetId: string,
        result: Pick<NavStepResult, 'mechanism' | 'ms' | 'gotoSettleMs' | 'renderedCenterDistance'>,
    ): StressStepSample => {
        const snapshotAfter = captureContextSnapshot(bundle.ht, parent, bundle.index)
        const continuity = continuityBetween(snapshotBefore, snapshotAfter)
        const neighbors = analyzeDirectNeighbors(
            graph, targetId, bundle.ht, parent, bundle.index, bundle.getPersistent(),
        )
        const missing = countMissingNeighborsInView(graph, targetId, parent, bundle.index)
        const sample: StressStepSample = {
            targetId,
            mechanism: result.mechanism,
            ms: result.ms,
            gotoSettleMs: result.gotoSettleMs ?? null,
            renderedCenterDistance: result.renderedCenterDistance,
            missingNeighbors: missing,
            rebuildCount: bundle.getRebuildCount(),
            visibleRetention: continuity.visibleRetention,
            meanDisplacementPx: continuity.meanDisplacementPx,
            unmeasurableCount: continuity.unmeasurableCount,
            neighborBuckets: neighbors,
        }
        snapshotBefore = snapshotAfter
        return sample
    }

    const beginStepCapture = () => {
        snapshotBefore = captureContextSnapshot(bundle.ht, parent, bundle.index)
    }

    const finishStepCapture = (targetId: string): StressStepSample => {
        const rendered = measureRenderedFocus(bundle.ht, parent, bundle.index, targetId)
        return buildStepSample(targetId, {
            mechanism: 'c-goto',
            ms: 0,
            gotoSettleMs: null,
            renderedCenterDistance: rendered.centerDistance,
        })
    }

    const navigate = async (targetId: string): Promise<StressStepSample> => {
        const t0 = performance.now()
        const result: NavStepResult = await bundle.gotoPersistentC(targetId)
        await new Promise(r => setTimeout(r, 200))
        return buildStepSample(targetId, {
            ...result,
            ms: result.ms || (performance.now() - t0),
        })
    }

    return {
        graph,
        meta,
        bundle,
        mountMetrics,
        navigate,
        beginStepCapture,
        finishStepCapture,
        measureRenderedFocus: (id: string) => measureRenderedFocus(bundle.ht, parent, bundle.index, id),
        getCenterGraphId: () => centerGraphId(bundle.ht),
        getFocusId: () => bundle.getFocusId(),
    }
}

export type StressApp = Awaited<ReturnType<typeof initStressApp>>