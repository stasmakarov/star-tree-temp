import { projectCodeFocus } from '../graph/code-focus-projection.js';
export function graphIdOfNode(n) {
    if (!n)
        return null;
    const d = n.data || {};
    return (d.data && d.data.graphId) || d.name || null;
}
export function visibleGraphIds(ht) {
    const out = new Set();
    if (!ht?.data)
        return out;
    ht.data.each((n) => {
        const id = graphIdOfNode(n);
        if (id)
            out.add(id);
    });
    return out;
}
export function centerGraphId(ht) {
    const n = ht?.unitdisk?.cache?.centerNode ?? ht?.state?.transformation?.cache?.centerNode;
    return graphIdOfNode(n);
}
function labelPrefix(role) {
    if (role === 'caller')
        return '← ';
    if (role === 'callee')
        return '→ ';
    if (role === 'both')
        return '↔ ';
    return '';
}
/** Relabel visible nodes relative to logical focus (no hierarchy change). */
export function applyFocusSemantics(ht, graph, focusId) {
    const proj = projectCodeFocus(graph, focusId);
    const byId = new Map(graph.vertices.map(v => [v.id, v]));
    const meta = new Map();
    meta.set(focusId, { role: 'focus', label: byId.get(focusId)?.label || focusId });
    const walk = (node) => {
        const id = node.data?.graphId || node.name;
        const role = node.data?.neighborRole || 'callee';
        const short = node.data?.shortLabel || byId.get(id)?.label || id;
        if (id !== focusId)
            meta.set(id, { role, label: labelPrefix(role) + short });
        node.children?.forEach(walk);
    };
    if (proj.d3Root.children)
        proj.d3Root.children.forEach(walk);
    if (!ht.data)
        return;
    ht.data.each((n) => {
        const id = graphIdOfNode(n);
        const m = id ? meta.get(id) : null;
        if (!m)
            return;
        n.precalc.label = m.label;
        const d = n.data || {};
        if (!d.data)
            d.data = {};
        d.data.neighborRole = m.role;
        d.data.graphId = id;
    });
    ht.update?.labels?.();
}
/** Direct neighbors of focus not present in the current tree. */
export function countMissingNeighbors(graph, focusId, visible) {
    const needed = new Set(projectCodeFocus(graph, focusId).vertexIds);
    needed.delete(focusId);
    let missing = 0;
    for (const id of needed)
        if (!visible.has(id))
            missing++;
    return missing;
}
export async function waitHypertreeIdle(ht, timeoutMs = 30000) {
    const t0 = performance.now();
    while (ht.isAnimationRunning?.()) {
        if (performance.now() - t0 > timeoutMs)
            throw new Error('waitHypertreeIdle timeout');
        await new Promise(r => requestAnimationFrame(r));
    }
    await new Promise(r => setTimeout(r, 50));
}
export function verifyCenterOnTarget(ht, targetId) {
    return centerGraphId(ht) === targetId;
}
