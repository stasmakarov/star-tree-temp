import type { Graph } from '../graph/types.js'
import type { NavStepResult } from './code-hypertree.js'
import {
    countMissingNeighbors,
    type NavMechanism,
    type NavMode,
    visibleGraphIds,
    measureRenderedFocus,
} from './focus-semantics.js'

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
    starNearTarget: boolean
    missingNeighbors: number
    centerLabel: string | null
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
): Promise<NavSample[]> {
    const samples: NavSample[] = []
    const svg = treeParent.querySelector('svg') as SVGSVGElement | null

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

        const missing = countMissingNeighbors(graph, step, visibleGraphIds(ht))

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
            starNearTarget: rendered.starNearTarget,
            missingNeighbors: missing,
            centerLabel: after.centerLabel,
        })
    }
    return samples
}