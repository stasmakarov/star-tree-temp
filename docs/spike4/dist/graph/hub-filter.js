import { buildPersistentSpanningTree } from './persistent-spanning-projection.js';
/** Unique undirected neighbors per vertex (calls edges treated as undirected for degree). */
export function computeUndirectedDegrees(graph) {
    const neighbors = new Map();
    for (const v of graph.vertices)
        neighbors.set(v.id, new Set());
    for (const e of graph.edges) {
        if (e.kind !== 'calls')
            continue;
        neighbors.get(e.from)?.add(e.to);
        neighbors.get(e.to)?.add(e.from);
    }
    const out = new Map();
    for (const [id, set] of neighbors)
        out.set(id, set.size);
    return out;
}
export function vertexDroppedByHubRule(id, degree, mode) {
    if (mode === 'show')
        return false;
    if (id.startsWith('org.springframework.lang.'))
        return true;
    if (degree >= 150)
        return true;
    if (mode === 'hide-plus' && id.startsWith('org.springframework.util.') && degree >= 50)
        return true;
    return false;
}
function weakComponentContaining(graph, rootId, allowed) {
    const adj = new Map();
    for (const id of allowed)
        adj.set(id, []);
    for (const e of graph.edges) {
        if (e.kind !== 'calls')
            continue;
        if (!allowed.has(e.from) || !allowed.has(e.to))
            continue;
        adj.get(e.from).push(e.to);
        adj.get(e.to).push(e.from);
    }
    const seen = new Set();
    const q = [rootId];
    seen.add(rootId);
    while (q.length) {
        const u = q.shift();
        for (const v of adj.get(u) || []) {
            if (!seen.has(v)) {
                seen.add(v);
                q.push(v);
            }
        }
    }
    return seen;
}
function spanningTreeDepthStats(mountGraph, rootId) {
    const p = buildPersistentSpanningTree(mountGraph, rootId);
    let maxD = 0;
    const hist = {};
    for (const d of p.depth.values()) {
        if (d > maxD)
            maxD = d;
        const k = String(d);
        hist[k] = (hist[k] || 0) + 1;
    }
    return { bfsMaxDepth: maxD, depthHistogram: hist };
}
function subgraph(graph, keep) {
    const vertices = graph.vertices.filter(v => keep.has(v.id));
    const edges = graph.edges.filter(e => keep.has(e.from) && keep.has(e.to));
    return { vertices, edges };
}
export function buildMountGraph(fullGraph, mode, canonicalRoot, degrees) {
    const deg = degrees ?? computeUndirectedDegrees(fullGraph);
    const droppedVertexIds = [];
    const kept = new Set();
    for (const v of fullGraph.vertices) {
        const d = deg.get(v.id) ?? 0;
        if (vertexDroppedByHubRule(v.id, d, mode)) {
            droppedVertexIds.push(v.id);
        }
        else {
            kept.add(v.id);
        }
    }
    droppedVertexIds.sort();
    let mountIds;
    let disconnectedAfterFilter = [];
    if (mode === 'show') {
        mountIds = kept;
    }
    else {
        if (!kept.has(canonicalRoot)) {
            throw new Error(`canonical root ${canonicalRoot} dropped by hub filter (${mode})`);
        }
        mountIds = weakComponentContaining(fullGraph, canonicalRoot, kept);
        for (const id of kept) {
            if (!mountIds.has(id))
                disconnectedAfterFilter.push(id);
        }
        disconnectedAfterFilter.sort();
    }
    const mountGraph = subgraph(fullGraph, mountIds);
    const directedEdgeCount = mountGraph.edges.filter(e => e.kind === 'calls' && e.directed).length;
    const depthPart = spanningTreeDepthStats(mountGraph, canonicalRoot);
    return {
        mountGraph,
        droppedVertexIds,
        disconnectedAfterFilter,
        stats: {
            vertexCount: mountGraph.vertices.length,
            directedEdgeCount,
            ...depthPart,
        },
    };
}
function mountStatsForRule(fullGraph, degrees, rule, root) {
    const dropped = [];
    const kept = new Set();
    for (const v of fullGraph.vertices) {
        const d = degrees.get(v.id) ?? 0;
        if (rule(v.id, d))
            dropped.push(v.id);
        else
            kept.add(v.id);
    }
    const wcc = weakComponentContaining(fullGraph, root, kept);
    const g = subgraph(fullGraph, wcc);
    const directedEdgeCount = g.edges.filter(e => e.kind === 'calls' && e.directed).length;
    const { bfsMaxDepth, depthHistogram } = spanningTreeDepthStats(g, root);
    dropped.sort();
    return {
        rule: '',
        droppedCount: dropped.length,
        wccSize: g.vertices.length,
        directedEdges: directedEdgeCount,
        bfsMaxDepth,
        depthHistogram,
        droppedSample: dropped.slice(0, 24),
    };
}
/** Full comparison table for observations.json hub analysis. */
export function hubFilterComparisonTable(fullGraph, canonicalRoot) {
    const degrees = computeUndirectedDegrees(fullGraph);
    const rows = [];
    const push = (label, rule) => {
        const r = mountStatsForRule(fullGraph, degrees, rule, canonicalRoot);
        r.rule = label;
        rows.push(r);
    };
    push('unfiltered', () => false);
    push('lang.*', id => id.startsWith('org.springframework.lang.'));
    push('deg>=150', (_id, d) => d >= 150);
    push('deg>=100', (_id, d) => d >= 100);
    push('deg>=75', (_id, d) => d >= 75);
    push('deg>=50', (_id, d) => d >= 50);
    const sorted = [...fullGraph.vertices].sort((a, b) => (degrees.get(b.id) ?? 0) - (degrees.get(a.id) ?? 0));
    for (const n of [5, 10, 15, 20]) {
        const top = new Set(sorted.slice(0, n).map(v => v.id));
        push(`top-${n}`, id => top.has(id));
    }
    push('H4', (id, d) => vertexDroppedByHubRule(id, d, 'hide'));
    push('H4+', (id, d) => vertexDroppedByHubRule(id, d, 'hide-plus'));
    push('util.* deg>=50', (id, d) => id.startsWith('org.springframework.util.') && d >= 50);
    push('lang ∪ util.*', (id, d) => id.startsWith('org.springframework.lang.')
        || (id.startsWith('org.springframework.util.') && d >= 50));
    return rows;
}
