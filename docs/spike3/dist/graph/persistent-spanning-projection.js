function adjacency(graph) {
    const m = new Map();
    const add = (a, b, edgeId, directed, forward) => {
        if (!m.has(a))
            m.set(a, []);
        m.get(a).push({ neighbor: b, edgeId, directed, forward });
    };
    for (const e of graph.edges) {
        add(e.from, e.to, e.id, e.directed, true);
        if (!e.directed)
            add(e.to, e.from, e.id, false, false);
        else
            add(e.to, e.from, e.id, true, false);
    }
    return m;
}
export function buildPersistentSpanningTree(graph, treeRootId) {
    const notes = [];
    const byId = new Map(graph.vertices.map(v => [v.id, v]));
    if (!byId.has(treeRootId))
        throw new Error(`tree vertex ${treeRootId} not in graph`);
    const adj = adjacency(graph);
    const parent = new Map();
    const parentEdge = new Map();
    const depth = new Map();
    const queue = [treeRootId];
    parent.set(treeRootId, '');
    depth.set(treeRootId, 0);
    while (queue.length) {
        const u = queue.shift();
        for (const { neighbor, edgeId, directed, forward } of adj.get(u) || []) {
            if (parent.has(neighbor)) {
                if (neighbor !== parent.get(u))
                    notes.push(`cycle/back-edge: ${u}↔${neighbor} via ${edgeId}`);
                continue;
            }
            parent.set(neighbor, u);
            parentEdge.set(neighbor, edgeId);
            depth.set(neighbor, (depth.get(u) || 0) + 1);
            if (directed && !forward)
                notes.push(`undirected reach against arrow ${edgeId} to ${neighbor}`);
            queue.push(neighbor);
        }
    }
    for (const v of graph.vertices) {
        if (!parent.has(v.id))
            notes.push(`unreachable from tree root ${treeRootId}: ${v.id}`);
    }
    const childrenOf = new Map();
    for (const [id, p] of parent) {
        if (!p)
            continue;
        if (!childrenOf.has(p))
            childrenOf.set(p, []);
        childrenOf.get(p).push(id);
    }
    const treeEdgeIds = new Set(parentEdge.values());
    function build(id) {
        const v = byId.get(id);
        const kids = (childrenOf.get(id) || []).sort().map(build);
        return {
            name: id,
            data: { graphId: id, label: v.label },
            children: kids.length ? kids : undefined,
        };
    }
    return {
        treeRootId,
        d3Root: build(treeRootId),
        vertexIds: [...parent.keys()],
        treeEdgeIds,
        parentMap: parent,
        depth,
        notes,
    };
}
export function isTreeParentChild(parentMap, a, b) {
    return parentMap.get(a) === b || parentMap.get(b) === a;
}
export function treePathToward(parentMap, focusId, targetId) {
    if (focusId === targetId)
        return [focusId];
    const up = (id) => {
        const path = [id];
        let cur = id;
        while (parentMap.get(cur)) {
            cur = parentMap.get(cur);
            path.push(cur);
        }
        return path;
    };
    const fromFocus = new Set(up(focusId));
    const fromTarget = up(targetId);
    let meet = null;
    for (const id of fromTarget) {
        if (fromFocus.has(id)) {
            meet = id;
            break;
        }
    }
    if (!meet)
        return [];
    const toLca = [];
    let c = focusId;
    while (c !== meet) {
        toLca.push(c);
        c = parentMap.get(c);
    }
    const fromLca = [];
    c = targetId;
    while (c !== meet) {
        fromLca.push(c);
        c = parentMap.get(c);
    }
    fromLca.reverse();
    return [...toLca, meet, ...fromLca];
}
export function weakComponentVertexIds(graph, seed) {
    const byId = new Set(graph.vertices.map(v => v.id));
    if (!byId.has(seed))
        return [];
    const adj = adjacency(graph);
    const seen = new Set();
    const queue = [seed];
    seen.add(seed);
    while (queue.length) {
        const u = queue.shift();
        for (const { neighbor } of adj.get(u) || []) {
            if (!seen.has(neighbor)) {
                seen.add(neighbor);
                queue.push(neighbor);
            }
        }
    }
    return [...seen].sort();
}
export function deterministicWeakComponentRoot(graph, targetId) {
    const ids = weakComponentVertexIds(graph, targetId);
    if (!ids.length)
        throw new Error(`vertex ${targetId} not in graph`);
    return ids[0];
}
/** Canonical BFS root for a target's weak component (main component → fixed session root). */
export function canonicalSpanningTreeRoot(graph, targetId, sessionTreeRoot) {
    const main = new Set(weakComponentVertexIds(graph, sessionTreeRoot));
    if (main.has(targetId))
        return sessionTreeRoot;
    return deterministicWeakComponentRoot(graph, targetId);
}
/** Pick first tree child at depth+1, then walk to max depth. */
export function navigationChainFromRoot(parentMap, rootId, depthMap, maxDepth) {
    const childrenOf = new Map();
    for (const [id, p] of parentMap) {
        if (!p)
            continue;
        if (!childrenOf.has(p))
            childrenOf.set(p, []);
        childrenOf.get(p).push(id);
    }
    for (const [, kids] of childrenOf)
        kids.sort();
    const chain = [rootId];
    let cur = rootId;
    for (let d = 1; d <= maxDepth; d++) {
        const kids = (childrenOf.get(cur) || []).filter(id => depthMap.get(id) === d);
        if (!kids.length)
            break;
        cur = kids[0];
        chain.push(cur);
    }
    return chain;
}
