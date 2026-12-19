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
    countMissingNeighborsInView,
    measureRenderedFocus,
} from './focus-semantics.js'

export interface MountMetrics {
    modeCMountMs: number | null
    dataNodeCount: number
    mountedVertexCount: number
    dom: DomSnapshot
    visibleNodes: number
    visibleLabels: number
    visibleEdgePaths: number
}

export interface UxStepSample {
    targetId: string
    mechanism: string
    ms: number
    gotoSettleMs: number | null
    renderedCenterDistance: number | null
    missingNeighbors: number
    rebuildCount: number
}

function measureView(ht: any) {
    const cache = ht.unitdisk?.cache ?? ht.state?.transformation?.cache
    const nodes = cache?.unculledNodes?.filter((n: any) => !n.isOut) || []
    const labels = nodes.filter((n: any) => n.precalc?.label && n.flags).length
    const edges = document.querySelectorAll('#graph-edges path').length
    return { visibleNodes: nodes.length, visibleLabels: labels, visibleEdgePaths: edges }
}

export async function initUxApp(
    hyt: typeof import('d3-hypertree'),
    parent: HTMLElement,
    fullGraph: Graph,
    meta: DatasetMeta,
    diagnostics: DiagnosticOptions,
    hubsMode: import('../graph/hub-filter.js').HubsMode,
) {
    const start = meta.sessionTreeRoot
    const bundle = await createCodeHypertree(
        hyt, parent, fullGraph, start, start, diagnostics, hubsMode,
    )

    const mountMetrics = (): MountMetrics => {
        const v = measureView(bundle.ht)
        return {
            modeCMountMs: bundle.getInitialMountMs(),
            dataNodeCount: bundle.index.size,
            mountedVertexCount: bundle.getMountGraph().vertices.length,
            dom: measureDom(parent),
            visibleNodes: v.visibleNodes,
            visibleLabels: v.visibleLabels,
            visibleEdgePaths: v.visibleEdgePaths,
        }
    }

    const buildStepSample = (
        targetId: string,
        result: Pick<NavStepResult, 'mechanism' | 'ms' | 'gotoSettleMs' | 'renderedCenterDistance'>,
    ): UxStepSample => ({
        targetId,
        mechanism: result.mechanism,
        ms: result.ms,
        gotoSettleMs: result.gotoSettleMs ?? null,
        renderedCenterDistance: result.renderedCenterDistance,
        missingNeighbors: countMissingNeighborsInView(bundle.fullGraph, targetId, parent, bundle.index),
        rebuildCount: bundle.getRebuildCount(),
    })

    return {
        fullGraph,
        meta,
        bundle,
        mountMetrics,
        buildStepSample,
        measureRenderedFocus: (id: string) => measureRenderedFocus(bundle.ht, parent, bundle.index, id),
        getMountedSet: (): Set<string> => new Set(bundle.getMountGraph().vertices.map(v => v.id)),
    }
}

export type UxApp = Awaited<ReturnType<typeof initUxApp>>