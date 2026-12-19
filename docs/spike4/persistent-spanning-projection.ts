import type { Graph } from './types.js'

export interface PersistentSpanningProjection {
    treeRootId: string
    d3Root: { name: string, data: Record<string, unknown>, children?: any[] }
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

export function buildPersistentSpanningTree(graph: Graph, treeRootId: string): PersistentSpanningProjection {
    const notes: string[] = []
    const byId = new Map(graph.vertices.map(v => [v.id, v]))
    if (!byId.has(treeRootId)) throw new Error(`tree vertex ${treeRootId} not in graph`)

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

    return {
        treeRootId,
        d3Root: build(treeRootId),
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

export function treePathToward(parentMap: Map<string, string>, focusId: string, targetId: string): string[] {
    if (focusId === targetId) return [focusId]
    const up = (id: string): string[] => {
        const path: string[] = [id]
        let cur = id
        while (parentMap.get(cur)) {
            cur = parentMap.get(cur)!
            path.push(cur)
        }
        return path
    }
    const fromFocus = new Set(up(focusId))
    const fromTarget = up(targetId)
    let meet: string | null = null
    for (const id of fromTarget) {
        if (fromFocus.has(id)) { meet = id; break }
    }
    if (!meet) return []
    const toLca: string[] = []
    let c = focusId
    while (c !== meet) {
        toLca.push(c)
        c = parentMap.get(c)!
    }
    const fromLca: string[] = []
    c = targetId
    while (c !== meet) {
        fromLca.push(c)
        c = parentMap.get(c)!
    }
    fromLca.reverse()
    return [...toLca, meet, ...fromLca]
}

export function weakComponentVertexIds(graph: Graph, seed: string): string[] {
    const byId = new Set(graph.vertices.map(v => v.id))
    if (!byId.has(seed)) return []
    const adj = adjacency(graph)
    const seen = new Set<string>()
    const queue = [seed]
    seen.add(seed)
    while (queue.length) {
        const u = queue.shift()!
        for (const { neighbor } of adj.get(u) || []) {
            if (!seen.has(neighbor)) {
                seen.add(neighbor)
                queue.push(neighbor)
            }
        }
    }
    return [...seen].sort()
}

export function deterministicWeakComponentRoot(graph: Graph, targetId: string): string {
    const ids = weakComponentVertexIds(graph, targetId)
    if (!ids.length) throw new Error(`vertex ${targetId} not in graph`)
    return ids[0]
}

/** Canonical BFS root for a target's weak component (main component → fixed session root). */
export function canonicalSpanningTreeRoot(graph: Graph, targetId: string, sessionTreeRoot: string): string {
    const main = new Set(weakComponentVertexIds(graph, sessionTreeRoot))
    if (main.has(targetId)) return sessionTreeRoot
    return deterministicWeakComponentRoot(graph, targetId)
}

/** Pick first tree child at depth+1, then walk to max depth. */
export function navigationChainFromRoot(
    parentMap: Map<string, string>,
    rootId: string,
    depthMap: Map<string, number>,
    maxDepth: number,
): string[] {
    const childrenOf = new Map<string, string[]>()
    for (const [id, p] of parentMap) {
        if (!p) continue
        if (!childrenOf.has(p)) childrenOf.set(p, [])
        childrenOf.get(p)!.push(id)
    }
    for (const [, kids] of childrenOf) kids.sort()

    const chain: string[] = [rootId]
    let cur = rootId
    for (let d = 1; d <= maxDepth; d++) {
        const kids = (childrenOf.get(cur) || []).filter(id => depthMap.get(id) === d)
        if (!kids.length) break
        cur = kids[0]
        chain.push(cur)
    }
    return chain
}