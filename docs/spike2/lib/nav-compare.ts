import type { Graph } from '../graph/types.js'
import type { CodeHypertreeBundle, NavStepResult } from './code-hypertree.js'
import {
    countMissingNeighborsInView,
    type NavMechanism,
    type NavMode,
    measureRenderedFocus,
    labeledGraphIdsFromDom,
    visibleGraphIdsFromDom,
} from './focus-semantics.js'
import {
    analyzeDirectNeighbors,
    captureContextSnapshot,
    continuityBetween,
    probeVisibilityRebuild,
    RENDERED_CENTER_THRESHOLD,
    type DirectNeighborSummary,
    type VisibilityRebuildProbe,
} from './context-metrics.js'

export interface NavSample {
    step: string
    navMode: NavMode
    mechanism: NavMechanism
    focusFrom: string
    focusTo: string
    ms: number
    visibleEdgePaths: number
    visibleLabels: number
    centerJumpPx: number | null
    centerGraphId: string | null
    centerMatchesTarget: boolean
    renderedCenterDistance: number | null
    renderedCenterThreshold: number
    starNearTarget: boolean
    missingNeighbors: number
    centerLabel: string | null
    rebuildReason?: string
    visibleRetention: number | null
    meanDisplacementPx: number | null
    wouldRebuildByVisibility: boolean
    neighborVisibleRatio: number
    neighborLabeledRatio: number
    directNeighbors: DirectNeighborSummary | null
    rebuildCountAfterStep: number | null
    gotoSettleMs: number | null
    unmeasurableCount: number | null
    centerMeasuredBy: 'direct' | 'fallback' | null
}

export function measureView(ht: any) {
    const cache = ht.unitdisk?.cache ?? ht.state?.transformation?.cache
    const nodes = cache?.unculledNodes?.filter((n: any) => !n.isOut) || []
    const center = cache?.centerNode
    const labels = nodes.filter((n: any) => n.precalc?.label && n.flags).length
    const edges = document.querySelectorAll('#graph-edges path').length
    const d = center?.data || {}
    const centerLabel = center?.precalc?.label ?? null
    const centerGraphId = (d.data && d.data.graphId) || d.name || null
    return {
        centerPos: center?.cache ? { x: center.cache.re, y: center.cache.im } : null,
        centerGraphId,
        centerLabel,
        visibleEdgePaths: edges,
        visibleLabels: labels,
        visibleNodes: nodes.length,
    }
}

export function jumpPx(before: { x: number, y: number } | null, after: { x: number, y: number } | null, svg: SVGSVGElement | null) {
    if (!before || !after || !svg) return null
    const vb = svg.viewBox.baseVal
    const w = svg.clientWidth || 900
    const scale = w / (vb.width || 1000)
    return Math.hypot((after.x - before.x) * scale, (after.y - before.y) * scale)
}

export async function runCompareSequence(
    runNavStep: (targetId: string) => Promise<NavStepResult>,
    ht: any,
    graph: Graph,
    treeParent: HTMLElement,
    sequence: string[],
    mode: NavMode,
    initialFocus: string,
    bundle?: CodeHypertreeBundle,
): Promise<NavSample[]> {
    const samples: NavSample[] = []
    const svg = treeParent.querySelector('svg') as SVGSVGElement | null
    let snapshotBefore = captureContextSnapshot(ht, treeParent)

    for (let i = 0; i < sequence.length; i++) {
        const step = sequence[i]
        const focusFrom = samples.length ? samples[samples.length - 1].focusTo : initialFocus
        const before = measureView(ht)
        const centerBefore = before.centerPos

        const result = await runNavStep(step)

        await new Promise(r => setTimeout(r, 450))
        const after = measureView(ht)
        const rendered = measureRenderedFocus(ht, treeParent, step)
        const jump = centerBefore && after.centerPos
            ? jumpPx(centerBefore, after.centerPos, svg)
            : null

        const visible = visibleGraphIdsFromDom(treeParent, ht)
        const labeled = labeledGraphIdsFromDom(treeParent, ht)
        const missing = countMissingNeighborsInView(graph, step, treeParent, ht, mode)
        const snapshotAfter = captureContextSnapshot(ht, treeParent)
        const continuity = continuityBetween(snapshotBefore, snapshotAfter)
        const visibilityProbe: VisibilityRebuildProbe = probeVisibilityRebuild(graph, step, labeled, visible)

        let directNeighbors: DirectNeighborSummary | null = null
        if (mode === 'c' && bundle) {
            directNeighbors = analyzeDirectNeighbors(graph, step, ht, treeParent, bundle.getPersistent())
        }

        samples.push({
            step: `nav-${i}-${step}`,
            navMode: mode,
            mechanism: result.mechanism,
            focusFrom,
            focusTo: step,
            ms: result.ms,
            visibleEdgePaths: after.visibleEdgePaths,
            visibleLabels: after.visibleLabels,
            centerJumpPx: jump,
            centerGraphId: after.centerGraphId,
            centerMatchesTarget: result.centerMatchesTarget === true,
            renderedCenterDistance: result.renderedCenterDistance,
            renderedCenterThreshold: RENDERED_CENTER_THRESHOLD,
            starNearTarget: rendered.starNearTarget,
            missingNeighbors: missing,
            centerLabel: after.centerLabel,
            rebuildReason: result.rebuildReason,
            visibleRetention: continuity.visibleRetention,
            meanDisplacementPx: continuity.meanDisplacementPx,
            wouldRebuildByVisibility: visibilityProbe.wouldRebuildByVisibility,
            neighborVisibleRatio: visibilityProbe.neighborVisibleRatio,
            neighborLabeledRatio: visibilityProbe.neighborLabeledRatio,
            directNeighbors,
            rebuildCountAfterStep: mode === 'c' && bundle ? bundle.getRebuildCount() : null,
            gotoSettleMs: result.gotoSettleMs ?? null,
            unmeasurableCount: continuity.unmeasurableCount,
            centerMeasuredBy: result.centerMeasuredBy ?? null,
        })
        snapshotBefore = snapshotAfter
    }
    return samples
}