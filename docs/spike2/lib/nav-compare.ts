import type { Graph } from '../graph/types.js'
import type { CodeHypertreeBundle } from './code-hypertree.js'
import {
    centerGraphId,
    countMissingNeighbors,
    type NavMechanism,
    type NavMode,
    visibleGraphIds,
    graphIdOfNode,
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
    missingNeighbors: number
    centerLabel: string | null
}

export function measureView(ht: any) {
    const cache = ht.unitdisk?.cache ?? ht.state?.transformation?.cache
    const nodes = cache?.unculledNodes?.filter((n: any) => !n.isOut) || []
    const center = cache?.centerNode
    const labels = nodes.filter((n: any) => n.precalc?.label && n.flags).length
    const edges = document.querySelectorAll('#graph-edges path').length
    return {
        centerPos: center?.cache ? { x: center.cache.re, y: center.cache.im } : null,
        centerGraphId: graphIdOfNode(center),
        centerLabel: center?.precalc?.label ?? null,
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

async function runStep(
    bundle: CodeHypertreeBundle,
    graph: Graph,
    ht: any,
    step: string,
    mode: NavMode,
): Promise<{ mechanism: NavMechanism, ms: number, centerMatchesTarget: boolean | null }> {
    if (mode === 'a') {
        const r = await bundle.reloadFocusA(step)
        return r
    }
    if (mode === 'ab') {
        return bundle.gotoHybridAb(step)
    }
    return bundle.gotoPureB(step)
}

export async function runCompareSequence(
    bundle: CodeHypertreeBundle,
    graph: Graph,
    ht: any,
    sequence: string[],
    mode: NavMode,
    initialFocus: string,
): Promise<NavSample[]> {
    const samples: NavSample[] = []
    const svg = document.querySelector('#tree svg') as SVGSVGElement | null

    for (let i = 0; i < sequence.length; i++) {
        const step = sequence[i]
        const focusFrom = samples.length ? samples[samples.length - 1].focusTo : initialFocus
        const before = measureView(ht)
        const centerBefore = before.centerPos

        const { mechanism, ms, centerMatchesTarget } = await runStep(bundle, graph, ht, step, mode)

        await new Promise(r => setTimeout(r, 200))
        const after = measureView(ht)
        const jump = centerBefore && after.centerPos
            ? jumpPx(centerBefore, after.centerPos, svg)
            : null

        const missing = countMissingNeighbors(graph, step, visibleGraphIds(ht))

        samples.push({
            step: `nav-${i}-${step}`,
            navMode: mode,
            mechanism,
            focusFrom,
            focusTo: step,
            ms,
            visibleEdgePaths: after.visibleEdgePaths,
            visibleLabels: after.visibleLabels,
            centerJumpPx: jump,
            centerGraphId: after.centerGraphId,
            centerMatchesTarget: centerMatchesTarget === true,
            missingNeighbors: missing,
            centerLabel: after.centerLabel,
        })
    }
    return samples
}