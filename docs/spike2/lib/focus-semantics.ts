import type { Graph } from '../graph/types.js'
import { projectCodeFocus, type NeighborRole } from '../graph/code-focus-projection.js'
export const SESSION_TREE_ROOT = 'org.apache.commons.lang3.builder.ToStringBuilder'

/** Normalized distance of target circle from SVG center; strict gate for centering. */
export const RENDERED_CENTER_THRESHOLD = 0.05

export type NavMechanism =
    | 'a'
    | 'b-goto'
    | 'b-rebuild'
    | 'a-fallback'
    | 'c-goto'
    | 'c-rebuild'
    | 'c-fallback'

export type NavMode = 'a' | 'b' | 'ab' | 'c'

export function graphIdOfNode(n: any): string | null {
    if (!n) return null
    const d = n.data || {}
    return (d.data && d.data.graphId) || d.name || null
}

export function visibleGraphIds(ht: any): Set<string> {
    const out = new Set<string>()
    if (!ht?.data) return out
    ht.data.each((n: any) => {
        const id = graphIdOfNode(n)
        if (id) out.add(id)
    })
    return out
}

export function centerGraphId(ht: any): string | null {
    const n = ht?.unitdisk?.cache?.centerNode ?? ht?.state?.transformation?.cache?.centerNode
    return graphIdOfNode(n)
}

function labelPrefix(role: NeighborRole): string {
    if (role === 'caller') return '← '
    if (role === 'callee') return '→ '
    if (role === 'both') return '↔ '
    return ''
}

function neighborRole(graph: Graph, focusId: string, id: string): NeighborRole | 'other' {
    if (id === focusId) return 'focus'
    let out = false
    let inn = false
    for (const e of graph.edges) {
        if (e.kind !== 'calls' || !e.directed) continue
        if (e.from === focusId && e.to === id) out = true
        if (e.from === id && e.to === focusId) inn = true
    }
    if (out && inn) return 'both'
    if (inn) return 'caller'
    if (out) return 'callee'
    return 'other'
}

/** Relabel visible nodes relative to logical focus (no hierarchy change). */
export function applyFocusSemantics(ht: any, graph: Graph, focusId: string): void {
    const byId = new Map(graph.vertices.map(v => [v.id, v]))
    if (!ht.data) return
    ht.data.each((n: any) => {
        const id = graphIdOfNode(n)
        if (!id) return
        const role = neighborRole(graph, focusId, id)
        const short = byId.get(id)?.label || id
        const label = role === 'focus' ? short
            : role === 'other' ? short
            : labelPrefix(role) + short
        n.precalc.label = label
        const d = n.data || {}
        if (!d.data) d.data = {}
        d.data.neighborRole = role === 'other' ? undefined : role
        d.data.graphId = id
    })
    ht.update?.data?.()
}

export function directNeighborIds(graph: Graph, focusId: string): string[] {
    const s = new Set<string>()
    for (const e of graph.edges) {
        if (e.kind !== 'calls' || !e.directed) continue
        if (e.from === focusId) s.add(e.to)
        if (e.to === focusId) s.add(e.from)
    }
    return [...s].sort()
}

const MIN_SHOWN_DISK_PX = 2

export type CircleResolveMethod = 'datum' | 'mergeId' | 'mergeIndex' | 'labelProximity' | null

let lastCircleResolveMethod: CircleResolveMethod = null

export function takeCircleResolveMethod(): CircleResolveMethod {
    const m = lastCircleResolveMethod
    lastCircleResolveMethod = null
    return m
}

/** Direct neighbor lacks visible caption and lacks a disk ≥ 2 px on screen. */
export function isNeighborShownInView(treeParent: HTMLElement, ht: any, neighborId: string): boolean {
    return isCaptionVisible(treeParent, ht, neighborId) || isNodeDiskVisible(treeParent, ht, neighborId)
}

export function countMissingNeighborsInView(
    graph: Graph,
    focusId: string,
    treeParent: HTMLElement,
    ht: any,
    mode: NavMode,
): number {
    if (mode === 'c' || mode === 'b') {
        let missing = 0
        for (const id of directNeighborIds(graph, focusId)) {
            if (!isNeighborShownInView(treeParent, ht, id)) missing++
        }
        return missing
    }
    return countMissingNeighbors(graph, focusId, visibleGraphIdsFromDom(treeParent, ht), mode)
}

export function countMissingNeighbors(
    graph: Graph,
    focusId: string,
    visible: Set<string>,
    mode: NavMode = 'b',
): number {
    if (mode === 'c') {
        let missing = 0
        for (const id of directNeighborIds(graph, focusId)) if (!visible.has(id)) missing++
        return missing
    }
    const needed = new Set(projectCodeFocus(graph, focusId).vertexIds)
    needed.delete(focusId)
    let missing = 0
    for (const id of needed) if (!visible.has(id)) missing++
    return missing
}

/** Visible node circles in the hypertree (DOM). */
export function visibleGraphIdsFromDom(treeRoot: HTMLElement, ht: any): Set<string> {
    const internal = visibleGraphIds(ht)
    const out = new Set<string>()
    const svg = treeRoot.querySelector('svg')
    if (!svg) return internal
    const captions = new Set([...svg.querySelectorAll('text.caption')].map(t => t.textContent))
    internal.forEach(id => {
        if (!ht?.data) { out.add(id); return }
        let label: string | null = null
        ht.data.each((n: any) => {
            if (graphIdOfNode(n) === id) label = n.precalc?.label ?? null
        })
        if (!label || captions.has(label)) out.add(id)
    })
    return out
}

export function labeledGraphIdsFromDom(treeRoot: HTMLElement, ht: any): Set<string> {
    const svg = treeRoot.querySelector('svg')
    const captions = new Set(
        [...(svg?.querySelectorAll('text.caption') || [])].map(t => t.textContent),
    )
    const out = new Set<string>()
    if (!ht?.data) return out
    ht.data.each((n: any) => {
        const id = graphIdOfNode(n)
        const lab = n.precalc?.label
        if (id && lab && captions.has(lab)) out.add(id)
    })
    return out
}

export async function waitHypertreeIdle(ht: any, timeoutMs = 12_000): Promise<void> {
    const t0 = performance.now()
    while (ht.isAnimationRunning?.()) {
        if (performance.now() - t0 > timeoutMs) {
            ht.stopAnimation?.()
            break
        }
        await new Promise(r => requestAnimationFrame(r))
    }
    ht.stopAnimation?.()
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))
}

export function verifyCenterOnTarget(ht: any, targetId: string): boolean {
    return centerGraphId(ht) === targetId
}

export function nodeByGraphId(ht: any, id: string): any | null {
    if (!ht?.data) return null
    let found: any = null
    ht.data.each((n: any) => {
        const gid = graphIdOfNode(n)
        if (!found && gid === id) found = n
    })
    return found
}

/** Circle for a graphId: `__data__` match → `mergeId` on datum → optional weak fallbacks (logged). */
export function nodeCircleForGraphId(svg: SVGSVGElement, ht: any, targetGraphId: string): SVGCircleElement | null {
    lastCircleResolveMethod = null
    const n = nodeByGraphId(ht, targetGraphId)
    if (!n) return null
    const circles = [...svg.querySelectorAll('#nodes circle')] as SVGCircleElement[]
    if (!circles.length) return null

    const byDatum = circles.find(c => {
        const datum: any = (c as any).__data__
        if (!datum) return false
        if (datum === n) return true
        return graphIdOfNode(datum) === targetGraphId
    })
    if (byDatum) {
        lastCircleResolveMethod = 'datum'
        return byDatum
    }

    const mergeId = n.mergeId
    if (typeof mergeId === 'number') {
        const byMerge = circles.find(c => (c as any).__data__?.mergeId === mergeId)
        if (byMerge) {
            lastCircleResolveMethod = 'mergeId'
            return byMerge
        }
        if (mergeId >= 1 && mergeId <= circles.length) {
            console.warn('[spike2] circle resolve mergeIndex fallback for', targetGraphId)
            lastCircleResolveMethod = 'mergeIndex'
            return circles[mergeId - 1]
        }
    }

    if (!n.precalc?.label) return null
    const labelEl = [...svg.querySelectorAll('text.caption')].find(t => t.textContent === n.precalc.label)
    if (!labelEl) return null
    const lb = labelEl.getBoundingClientRect()
    const lcx = lb.x + lb.width / 2
    const lcy = lb.y + lb.height / 2
    let best: SVGCircleElement | null = null
    let bestD = Infinity
    for (const c of circles) {
        const b = c.getBoundingClientRect()
        const d = Math.hypot(b.x + b.width / 2 - lcx, b.y + b.height / 2 - lcy)
        if (d < bestD) { bestD = d; best = c }
    }
    if (best) {
        console.warn('[spike2] circle resolve labelProximity fallback for', targetGraphId)
        lastCircleResolveMethod = 'labelProximity'
    }
    return best
}

export async function settleRenderedLayout(treeRoot: HTMLElement, ht: any, targetGraphId: string, rounds = 3): Promise<void> {
    for (let i = 0; i < rounds; i++) {
        ht.update?.transformation?.()
        ht.unitdisk?.frame?.()
        await waitHypertreeIdle(ht)
        await new Promise(r => setTimeout(r, 80))
    }
}

/** Normalized screen distance of target node from SVG center (0 = at center). */
export function renderedCenterDistance(ht: any, treeRoot: HTMLElement | null, targetGraphId: string): number | null {
    if (!treeRoot) return null
    const svg = treeRoot.querySelector('svg')
    if (!svg) return null
    const circle = nodeCircleForGraphId(svg, ht, targetGraphId)
    if (!circle) return null
    const svgRect = svg.getBoundingClientRect()
    const cx = svgRect.x + svgRect.width / 2
    const cy = svgRect.y + svgRect.height / 2
    const b = circle.getBoundingClientRect()
    const nx = b.x + b.width / 2
    const ny = b.y + b.height / 2
    const norm = Math.min(svgRect.width, svgRect.height) || 1
    return Math.hypot(nx - cx, ny - cy) / norm
}

export interface RenderedFocusCheck {
    centerGraphId: string | null
    targetGraphId: string
    centerDistance: number | null
    centerMeasuredBy: 'direct' | 'fallback' | null
    /** Legacy alias kept for harness — use centerDistance vs threshold in reports. */
    starNearTarget: boolean
}

/** DOM check after layout settles (measurement uses circle+label association). */
export function centerMeasuredByFromResolve(m: CircleResolveMethod): 'direct' | 'fallback' | null {
    if (m === null) return null
    return (m === 'mergeIndex' || m === 'labelProximity') ? 'fallback' : 'direct'
}

export function measureRenderedFocus(ht: any, treeRoot: HTMLElement, targetGraphId: string): RenderedFocusCheck {
    const centerDistance = renderedCenterDistance(ht, treeRoot, targetGraphId)
    const resolveMethod = takeCircleResolveMethod()
    return {
        centerGraphId: centerGraphId(ht),
        targetGraphId,
        centerDistance,
        centerMeasuredBy: centerMeasuredByFromResolve(resolveMethod),
        starNearTarget: centerDistance !== null && centerDistance < RENDERED_CENTER_THRESHOLD,
    }
}

export function isCaptionVisible(treeRoot: HTMLElement, ht: any, graphId: string): boolean {
    const svg = treeRoot.querySelector('svg')
    if (!svg || !ht?.data) return false
    let label: string | null = null
    ht.data.each((n: any) => {
        if (graphIdOfNode(n) === graphId) label = n.precalc?.label ?? null
    })
    if (!label) return false
    return [...svg.querySelectorAll('text.caption')].some(t => t.textContent === label)
}

export function nodeDiskDiameterPx(treeRoot: HTMLElement, ht: any, graphId: string): number | null {
    const svg = treeRoot.querySelector('svg')
    if (!svg) return null
    const circle = nodeCircleForGraphId(svg as SVGSVGElement, ht, graphId)
    takeCircleResolveMethod()
    if (!circle) return null
    const b = circle.getBoundingClientRect()
    return Math.min(b.width, b.height)
}

export function isNodeDiskVisible(treeRoot: HTMLElement, ht: any, graphId: string): boolean {
    const d = nodeDiskDiameterPx(treeRoot, ht, graphId)
    return d !== null && d >= MIN_SHOWN_DISK_PX
}