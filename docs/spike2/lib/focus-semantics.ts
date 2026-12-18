import type { Graph } from '../graph/types.js'
import { projectCodeFocus, type NeighborRole } from '../graph/code-focus-projection.js'

export type NavMechanism = 'a' | 'b-goto' | 'b-rebuild' | 'a-fallback'
export type NavMode = 'a' | 'b' | 'ab'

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

export function countMissingNeighbors(graph: Graph, focusId: string, visible: Set<string>): number {
    const needed = new Set(projectCodeFocus(graph, focusId).vertexIds)
    needed.delete(focusId)
    let missing = 0
    for (const id of needed) if (!visible.has(id)) missing++
    return missing
}

export async function waitHypertreeIdle(ht: any, timeoutMs = 30_000): Promise<void> {
    const t0 = performance.now()
    while (ht.isAnimationRunning?.()) {
        if (performance.now() - t0 > timeoutMs) throw new Error('waitHypertreeIdle timeout')
        await new Promise(r => requestAnimationFrame(r))
    }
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

function targetNodeCircle(svg: SVGSVGElement, ht: any, targetGraphId: string): SVGCircleElement | null {
    const n = nodeByGraphId(ht, targetGraphId)
    if (!n?.precalc?.label) return null
    const labelEl = [...svg.querySelectorAll('text.caption')].find(t => t.textContent === n.precalc.label)
    if (!labelEl) return null
    const lb = labelEl.getBoundingClientRect()
    const lcx = lb.x + lb.width / 2
    const lcy = lb.y + lb.height / 2
    const circles = [...svg.querySelectorAll('#nodes circle')]
    if (!circles.length) return null
    let best = circles[0]
    let bestD = Infinity
    for (const c of circles) {
        const b = c.getBoundingClientRect()
        const d = Math.hypot(b.x + b.width / 2 - lcx, b.y + b.height / 2 - lcy)
        if (d < bestD) { bestD = d; best = c }
    }
    return best as SVGCircleElement
}

/** Normalized screen distance of target node from SVG center (0 = at center). */
export function renderedCenterDistance(ht: any, treeRoot: HTMLElement | null, targetGraphId: string): number | null {
    if (!treeRoot) return null
    const svg = treeRoot.querySelector('svg')
    if (!svg) return null
    const circle = targetNodeCircle(svg, ht, targetGraphId)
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
    centerNodeDist: number | null
    starNearTarget: boolean
}

/** DOM + projection check — what the user actually sees. */
export function measureRenderedFocus(ht: any, treeRoot: HTMLElement, targetGraphId: string): RenderedFocusCheck {
    const centerDistance = renderedCenterDistance(ht, treeRoot, targetGraphId)
    const centerNodeDist = renderedCenterDistance(ht, treeRoot, centerGraphId(ht) || '')
    const svg = treeRoot.querySelector('svg')
    const starNearTarget = centerDistance !== null && centerDistance < 0.15
    return {
        centerGraphId: centerGraphId(ht),
        targetGraphId,
        centerDistance,
        centerNodeDist,
        starNearTarget,
    }
}