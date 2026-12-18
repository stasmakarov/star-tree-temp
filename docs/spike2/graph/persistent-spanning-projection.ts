import type { Graph } from './types.js'

export interface PersistentSpanningProjection {
    treeRootId: string
    d3Root: { name: string, data: Record<string, unknown>, children?: any[] }
    d3HypertreeRoot: { name: string, data: Record<string, unknown>, children?: any[] }
    vertexIds: string[]
    treeEdgeIds: Set<string>
    parentMap: Map<string, string>
    depth: Map<string, number>
    notes: string[]
}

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

/** BFS spanning tree on undirected reachability, fixed root (Spike 1 logic, duplicated). */
export function buildPersistentSpanningTree(graph: Graph, treeRootId: string): PersistentSpanningProjection {
    const notes: string[] = []
    const byId = new Map(graph.vertices.map(v => [v.id, v]))
    if (!byId.has(treeRootId)) throw new Error(`tree root ${treeRootId} not in graph`)

    const adj = adjacency(graph)
    const parent = new Map<string, string>()
    const parentEdge = new Map<string, string>()
    const depth = new Map<string, number>()
    const queue: string[] = [treeRootId]
    parent.set(treeRootId, '')
    depth.set(treeRootId, 0)

    while (queue.length) {
        const u = queue.shift()!
        for (const { neighbor, edgeId, directed, forward } of adj.get(u) || []) {
            if (parent.has(neighbor)) {
                if (neighbor !== parent.get(u)) notes.push(`cycle/back-edge: ${u}↔${neighbor} via ${edgeId}`)
                continue
            }
            parent.set(neighbor, u)
            parentEdge.set(neighbor, edgeId)
            depth.set(neighbor, (depth.get(u) || 0) + 1)
            if (directed && !forward) notes.push(`undirected reach against arrow ${edgeId} to ${neighbor}`)
            queue.push(neighbor)
        }
    }

    for (const v of graph.vertices) {
        if (!parent.has(v.id)) notes.push(`unreachable from tree root ${treeRootId}: ${v.id}`)
    }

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

    const d3Tree = build(treeRootId)
    /** Shallow star for Hypertree: deep BFS trees block setModel/init on this spike graph (~36 nodes). */
    const d3HypertreeRoot = {
        name: treeRootId,
        data: { graphId: treeRootId, label: byId.get(treeRootId)!.label },
        children: [...parent.keys()].filter(id => id !== treeRootId).sort().map(id => ({
            name: id,
            data: { graphId: id, label: byId.get(id)!.label },
        })),
    }

    return {
        treeRootId,
        d3Root: d3Tree,
        d3HypertreeRoot,
        vertexIds: [...parent.keys()],
        treeEdgeIds,
        parentMap: parent,
        depth,
        notes,
    }
}

export function isTreeParentChild(parentMap: Map<string, string>, a: string, b: string): boolean {
    return parentMap.get(a) === b || parentMap.get(b) === a
}