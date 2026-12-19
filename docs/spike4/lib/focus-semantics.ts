import type { Graph } from '../graph/types.js'
import type { GraphNodeIndex } from './node-index.js'

export const RENDERED_CENTER_THRESHOLD = 0.05

export type NavMechanism = 'c-goto' | 'c-rebuild' | 'c-fallback'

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

function labelPrefix(role: string): string {
    if (role === 'caller') return '← '
    if (role === 'callee') return '→ '
    if (role === 'both') return '↔ '
    return ''
}

function neighborRoleMap(graph: Graph, focusId: string): Map<string, string> {
    const callers = new Set<string>()
    const callees = new Set<string>()
    for (const e of graph.edges) {
        if (e.kind !== 'calls' || !e.directed) continue
        if (e.from === focusId) callees.add(e.to)
        if (e.to === focusId) callers.add(e.from)
    }
    const roles = new Map<string, string>()
    for (const id of callers) {
        roles.set(id, callees.has(id) ? 'both' : 'caller')
    }
    for (const id of callees) {
        if (!roles.has(id)) roles.set(id, 'callee')
    }
    return roles
}

export function applyFocusSemantics(ht: any, graph: Graph, focusId: string): void {
    const byId = new Map(graph.vertices.map(v => [v.id, v]))
    const roles = neighborRoleMap(graph, focusId)
    if (!ht.data) return
    ht.data.each((n: any) => {
        const id = graphIdOfNode(n)
        if (!id) return
        const role = id === focusId ? 'focus' : (roles.get(id) ?? 'other')
        const short = byId.get(id)?.label || id
        const label = role === 'focus' || role === 'other' ? short : labelPrefix(role) + short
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

export function isNeighborShownInView(
    treeParent: HTMLElement,
    index: GraphNodeIndex,
    neighborId: string,
): boolean {
    return isCaptionVisible(treeParent, index, neighborId)
        || isNodeDiskVisible(treeParent, index, neighborId)
}

export function countMissingNeighborsInView(
    graph: Graph,
    focusId: string,
    treeParent: HTMLElement,
    index: GraphNodeIndex,
): number {
    let missing = 0
    for (const id of directNeighborIds(graph, focusId)) {
        if (!isNeighborShownInView(treeParent, index, id)) missing++
    }
    return missing
}

function captionTextSet(svg: SVGSVGElement): Set<string> {
    return new Set([...svg.querySelectorAll('text.caption')].map(t => t.textContent || ''))
}

export function visibleGraphIdsFromDom(
    treeRoot: HTMLElement,
    ht: any,
    index: GraphNodeIndex,
): Set<string> {
    const internal = visibleGraphIds(ht)
    const out = new Set<string>()
    const svg = treeRoot.querySelector('svg')
    if (!svg) return internal
    const captions = captionTextSet(svg as SVGSVGElement)
    const idToLabel = new Map<string, string>()
    index.forEach((n, id) => {
        const lab = n.precalc?.label
        if (lab) idToLabel.set(id, lab)
    })
    for (const id of internal) {
        const label = idToLabel.get(id)
        if (!label || captions.has(label)) out.add(id)
    }
    return out
}

export function labeledGraphIdsFromDom(
    treeRoot: HTMLElement,
    index: GraphNodeIndex,
): Set<string> {
    const svg = treeRoot.querySelector('svg')
    const captions = captionTextSet(svg as SVGSVGElement)
    const out = new Set<string>()
    index.forEach((n, id) => {
        const lab = n.precalc?.label
        if (lab && captions.has(lab)) out.add(id)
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

export function nodeCircleForGraphId(
    svg: SVGSVGElement,
    index: GraphNodeIndex,
    targetGraphId: string,
): SVGCircleElement | null {
    lastCircleResolveMethod = null
    const n = index.get(targetGraphId)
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
            lastCircleResolveMethod = 'mergeIndex'
            return circles[mergeId - 1]
        }
    }

    const label = n.precalc?.label
    if (!label) return null
    const labelEl = [...svg.querySelectorAll('text.caption')].find(t => t.textContent === label)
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
    if (best) lastCircleResolveMethod = 'labelProximity'
    return best
}

export async function settleRenderedLayout(
    treeRoot: HTMLElement,
    ht: any,
    index: GraphNodeIndex,
    targetGraphId: string,
    rounds = 3,
): Promise<void> {
    for (let i = 0; i < rounds; i++) {
        ht.update?.transformation?.()
        ht.unitdisk?.frame?.()
        await waitHypertreeIdle(ht)
        await new Promise(r => setTimeout(r, 80))
    }
}

function circleScreenPx(treeParent: HTMLElement, index: GraphNodeIndex, graphId: string): { x: number, y: number } | null {
    const svg = treeParent.querySelector('svg') as SVGSVGElement | null
    if (!svg) return null
    const circle = nodeCircleForGraphId(svg, index, graphId)
    takeCircleResolveMethod()
    if (!circle) return null
    const lb = circle.getBoundingClientRect()
    return { x: lb.x + lb.width / 2, y: lb.y + lb.height / 2 }
}

export function renderedCenterDistance(
    ht: any,
    treeRoot: HTMLElement | null,
    index: GraphNodeIndex,
    targetGraphId: string,
): number | null {
    if (!treeRoot) return null
    const svg = treeRoot.querySelector('svg')
    if (!svg) return null
    const circle = nodeCircleForGraphId(svg as SVGSVGElement, index, targetGraphId)
    takeCircleResolveMethod()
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

export function centerMeasuredByFromResolve(m: CircleResolveMethod): 'direct' | 'fallback' | null {
    if (m === null) return null
    return (m === 'mergeIndex' || m === 'labelProximity') ? 'fallback' : 'direct'
}

export interface RenderedFocusCheck {
    centerGraphId: string | null
    targetGraphId: string
    centerDistance: number | null
    centerMeasuredBy: 'direct' | 'fallback' | null
}

export function measureRenderedFocus(
    ht: any,
    treeRoot: HTMLElement,
    index: GraphNodeIndex,
    targetGraphId: string,
): RenderedFocusCheck {
    const centerDistance = renderedCenterDistance(ht, treeRoot, index, targetGraphId)
    const resolveMethod = takeCircleResolveMethod()
    return {
        centerGraphId: centerGraphId(ht),
        targetGraphId,
        centerDistance,
        centerMeasuredBy: centerMeasuredByFromResolve(resolveMethod),
    }
}

export function isCaptionVisible(treeRoot: HTMLElement, index: GraphNodeIndex, graphId: string): boolean {
    const svg = treeRoot.querySelector('svg')
    if (!svg) return false
    const n = index.get(graphId)
    const label = n?.precalc?.label
    if (!label) return false
    return [...svg.querySelectorAll('text.caption')].some(t => t.textContent === label)
}

export function nodeDiskDiameterPx(
    treeRoot: HTMLElement,
    index: GraphNodeIndex,
    graphId: string,
): number | null {
    const svg = treeRoot.querySelector('svg')
    if (!svg) return null
    const circle = nodeCircleForGraphId(svg as SVGSVGElement, index, graphId)
    takeCircleResolveMethod()
    if (!circle) return null
    const b = circle.getBoundingClientRect()
    return Math.min(b.width, b.height)
}

export function isNodeDiskVisible(treeRoot: HTMLElement, index: GraphNodeIndex, graphId: string): boolean {
    const d = nodeDiskDiameterPx(treeRoot, index, graphId)
    return d !== null && d >= MIN_SHOWN_DISK_PX
}