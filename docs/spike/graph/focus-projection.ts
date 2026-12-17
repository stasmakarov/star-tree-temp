import type { Graph, FocusTreeProjection } from './types.js'

function adjacency(graph: Graph): Map<string, { neighbor: string, edgeId: string, directed: boolean, forward: boolean }[]> {
    const m = new Map<string, { neighbor: string, edgeId: string, directed: boolean, forward: boolean }[]>()
    const add = (a: string, b: string, edgeId: string, directed: boolean, forward: boolean) => {
        if (!m.has(a)) m.set(a, [])
        m.get(a)!.push({ neighbor: b, edgeId, directed, forward })
    }
    for (const e of graph.edges) {
        add(e.from, e.to, e.id, e.directed, true)
        if (!e.directed) add(e.to, e.from, e.id, false, false)
        else add(e.to, e.from, e.id, true, false)
    }
    return m
}

/**
 * BFS spanning tree rooted at `focusId` on the undirected reachability graph.
 * Each graph vertex appears at most once in the projection; back-edges (cycles) stay in graph only.
 */
export function projectFocusTree(graph: Graph, focusId: string): FocusTreeProjection {
    const notes: string[] = []
    const byId = new Map(graph.vertices.map(v => [v.id, v]))
    if (!byId.has(focusId)) throw new Error(`focus vertex ${focusId} not in graph`)

    const adj = adjacency(graph)
    const parent = new Map<string, string>()
    const parentEdge = new Map<string, string>()
    const depth = new Map<string, number>()
    const queue: string[] = [focusId]
    parent.set(focusId, '')
    depth.set(focusId, 0)

    while (queue.length) {
        const u = queue.shift()!
        for (const { neighbor, edgeId, directed, forward } of adj.get(u) || []) {
            if (parent.has(neighbor)) {
                if (neighbor !== parent.get(u)) notes.push(`cycle/back-edge: ${u}↔${neighbor} via ${edgeId} (not in tree)`)
                continue
            }
            parent.set(neighbor, u)
            parentEdge.set(neighbor, edgeId)
            depth.set(neighbor, (depth.get(u) || 0) + 1)
            if (directed && !forward) notes.push(`undirected traversal against arrow ${edgeId} to reach ${neighbor}`)
            queue.push(neighbor)
        }
    }

  for (const v of graph.vertices) {
        if (!parent.has(v.id)) notes.push(`unreachable from focus ${focusId}: ${v.id}`)
    }

    const multiIn = new Map<string, number>()
    for (const e of graph.edges) multiIn.set(e.to, (multiIn.get(e.to) || 0) + 1)
    for (const [id, c] of multiIn) if (c > 1) notes.push(`vertex ${id} has ${c} incoming graph edges; tree keeps one parent`)

    const childrenOf = new Map<string, string[]>()
    for (const [id, p] of parent) {
        if (!p) continue
        if (!childrenOf.has(p)) childrenOf.set(p, [])
        childrenOf.get(p)!.push(id)
    }

    const treeEdgeIds = new Set<string>(parentEdge.values())

    function build(id: string): { name: string, data: Record<string, unknown>, children?: any[] } {
        const v = byId.get(id)!
        const kids = (childrenOf.get(id) || []).sort().map(build)
        return {
            name: id,
            data: { graphId: id, label: v.label },
            children: kids.length ? kids : undefined,
        }
    }

    const d3Root = build(focusId)
    const vertexIds = [...parent.keys()]

    return { d3Root, focusId, vertexIds, treeEdgeIds, notes }
}