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

/** Relabel visible nodes relative to logical focus (no hierarchy change). */
export function applyFocusSemantics(ht: any, graph: Graph, focusId: string): void {
    const proj = projectCodeFocus(graph, focusId)
    const byId = new Map(graph.vertices.map(v => [v.id, v]))
    const meta = new Map<string, { role: NeighborRole, label: string }>()
    meta.set(focusId, { role: 'focus', label: byId.get(focusId)?.label || focusId })

    const walk = (node: { name: string, data?: { graphId?: string, neighborRole?: NeighborRole, shortLabel?: string }, children?: any[] }) => {
        const id = node.data?.graphId || node.name
        const role = (node.data?.neighborRole as NeighborRole) || 'callee'
        const short = node.data?.shortLabel || byId.get(id)?.label || id
        if (id !== focusId) meta.set(id, { role, label: labelPrefix(role) + short })
        node.children?.forEach(walk)
    }
    if (proj.d3Root.children) proj.d3Root.children.forEach(walk)

    if (!ht.data) return
    ht.data.each((n: any) => {
        const id = graphIdOfNode(n)
        const m = id ? meta.get(id) : null
        if (!m) return
        n.precalc.label = m.label
        const d = n.data || {}
        if (!d.data) d.data = {}
        d.data.neighborRole = m.role
        d.data.graphId = id
    })
    ht.update?.labels?.()
}

/** Direct neighbors of focus not present in the current tree. */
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
    await new Promise(r => setTimeout(r, 50))
}

export function verifyCenterOnTarget(ht: any, targetId: string): boolean {
    return centerGraphId(ht) === targetId
}