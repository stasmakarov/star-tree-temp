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
function neighborRole(graph, focusId, id) {
    if (id === focusId)
        return 'focus';
    let out = false;
    let inn = false;
    for (const e of graph.edges) {
        if (e.kind !== 'calls' || !e.directed)
            continue;
        if (e.from === focusId && e.to === id)
            out = true;
        if (e.from === id && e.to === focusId)
            inn = true;
    }
    if (out && inn)
        return 'both';
    if (inn)
        return 'caller';
    if (out)
        return 'callee';
    return 'other';
}
/** Relabel visible nodes relative to logical focus (no hierarchy change). */
export function applyFocusSemantics(ht, graph, focusId) {
    const byId = new Map(graph.vertices.map(v => [v.id, v]));
    if (!ht.data)
        return;
    ht.data.each((n) => {
        const id = graphIdOfNode(n);
        if (!id)
            return;
        const role = neighborRole(graph, focusId, id);
        const short = byId.get(id)?.label || id;
        const label = role === 'focus' ? short
            : role === 'other' ? short
                : labelPrefix(role) + short;
        n.precalc.label = label;
        const d = n.data || {};
        if (!d.data)
            d.data = {};
        d.data.neighborRole = role === 'other' ? undefined : role;
        d.data.graphId = id;
    });
    ht.update?.data?.();
}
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
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
}
export function verifyCenterOnTarget(ht, targetId) {
    return centerGraphId(ht) === targetId;
}
export function nodeByGraphId(ht, id) {
    if (!ht?.data)
        return null;
    let found = null;
    ht.data.each((n) => {
        const gid = graphIdOfNode(n);
        if (!found && gid === id)
            found = n;
    });
    return found;
}
function targetNodeCircle(svg, ht, targetGraphId) {
    const n = nodeByGraphId(ht, targetGraphId);
    if (!n?.precalc?.label)
        return null;
    const labelEl = [...svg.querySelectorAll('text.caption')].find(t => t.textContent === n.precalc.label);
    if (!labelEl)
        return null;
    const lb = labelEl.getBoundingClientRect();
    const lcx = lb.x + lb.width / 2;
    const lcy = lb.y + lb.height / 2;
    const circles = [...svg.querySelectorAll('#nodes circle')];
    if (!circles.length)
        return null;
    let best = circles[0];
    let bestD = Infinity;
    for (const c of circles) {
        const b = c.getBoundingClientRect();
        const d = Math.hypot(b.x + b.width / 2 - lcx, b.y + b.height / 2 - lcy);
        if (d < bestD) {
            bestD = d;
            best = c;
        }
    }
    return best;
}
/** Normalized screen distance of target node from SVG center (0 = at center). */
export function renderedCenterDistance(ht, treeRoot, targetGraphId) {
    if (!treeRoot)
        return null;
    const svg = treeRoot.querySelector('svg');
    if (!svg)
        return null;
    const circle = targetNodeCircle(svg, ht, targetGraphId);
    if (!circle)
        return null;
    const svgRect = svg.getBoundingClientRect();
    const cx = svgRect.x + svgRect.width / 2;
    const cy = svgRect.y + svgRect.height / 2;
    const b = circle.getBoundingClientRect();
    const nx = b.x + b.width / 2;
    const ny = b.y + b.height / 2;
    const norm = Math.min(svgRect.width, svgRect.height) || 1;
    return Math.hypot(nx - cx, ny - cy) / norm;
}
/** DOM + projection check — what the user actually sees. */
export function measureRenderedFocus(ht, treeRoot, targetGraphId) {
    const centerDistance = renderedCenterDistance(ht, treeRoot, targetGraphId);
    const centerNodeDist = renderedCenterDistance(ht, treeRoot, centerGraphId(ht) || '');
    const svg = treeRoot.querySelector('svg');
    const starNearTarget = centerDistance !== null && centerDistance < 0.15;
    return {
        centerGraphId: centerGraphId(ht),
        targetGraphId,
        centerDistance,
        centerNodeDist,
        starNearTarget,
    };
}
