import { projectCodeFocus } from '../graph/code-focus-projection.js';
export const SESSION_TREE_ROOT = 'org.apache.commons.lang3.builder.ToStringBuilder';
/** Normalized distance of target circle from SVG center; strict gate for centering. */
export const RENDERED_CENTER_THRESHOLD = 0.05;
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
export function directNeighborIds(graph, focusId) {
    const s = new Set();
    for (const e of graph.edges) {
        if (e.kind !== 'calls' || !e.directed)
            continue;
        if (e.from === focusId)
            s.add(e.to);
        if (e.to === focusId)
            s.add(e.from);
    }
    return [...s].sort();
}
const MIN_SHOWN_DISK_PX = 2;
let lastCircleResolveMethod = null;
export function takeCircleResolveMethod() {
    const m = lastCircleResolveMethod;
    lastCircleResolveMethod = null;
    return m;
}
/** Direct neighbor lacks visible caption and lacks a disk ≥ 2 px on screen. */
export function isNeighborShownInView(treeParent, ht, neighborId) {
    return isCaptionVisible(treeParent, ht, neighborId) || isNodeDiskVisible(treeParent, ht, neighborId);
}
export function countMissingNeighborsInView(graph, focusId, treeParent, ht, mode) {
    if (mode === 'c' || mode === 'b') {
        let missing = 0;
        for (const id of directNeighborIds(graph, focusId)) {
            if (!isNeighborShownInView(treeParent, ht, id))
                missing++;
        }
        return missing;
    }
    return countMissingNeighbors(graph, focusId, visibleGraphIdsFromDom(treeParent, ht), mode);
}
export function countMissingNeighbors(graph, focusId, visible, mode = 'b') {
    if (mode === 'c') {
        let missing = 0;
        for (const id of directNeighborIds(graph, focusId))
            if (!visible.has(id))
                missing++;
        return missing;
    }
    const needed = new Set(projectCodeFocus(graph, focusId).vertexIds);
    needed.delete(focusId);
    let missing = 0;
    for (const id of needed)
        if (!visible.has(id))
            missing++;
    return missing;
}
/** Visible node circles in the hypertree (DOM). */
export function visibleGraphIdsFromDom(treeRoot, ht) {
    const internal = visibleGraphIds(ht);
    const out = new Set();
    const svg = treeRoot.querySelector('svg');
    if (!svg)
        return internal;
    const captions = new Set([...svg.querySelectorAll('text.caption')].map(t => t.textContent));
    internal.forEach(id => {
        if (!ht?.data) {
            out.add(id);
            return;
        }
        let label = null;
        ht.data.each((n) => {
            if (graphIdOfNode(n) === id)
                label = n.precalc?.label ?? null;
        });
        if (!label || captions.has(label))
            out.add(id);
    });
    return out;
}
export function labeledGraphIdsFromDom(treeRoot, ht) {
    const svg = treeRoot.querySelector('svg');
    const captions = new Set([...(svg?.querySelectorAll('text.caption') || [])].map(t => t.textContent));
    const out = new Set();
    if (!ht?.data)
        return out;
    ht.data.each((n) => {
        const id = graphIdOfNode(n);
        const lab = n.precalc?.label;
        if (id && lab && captions.has(lab))
            out.add(id);
    });
    return out;
}
export async function waitHypertreeIdle(ht, timeoutMs = 12000) {
    const t0 = performance.now();
    while (ht.isAnimationRunning?.()) {
        if (performance.now() - t0 > timeoutMs) {
            ht.stopAnimation?.();
            break;
        }
        await new Promise(r => requestAnimationFrame(r));
    }
    ht.stopAnimation?.();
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
/** Circle for a graphId: `__data__` match → `mergeId` on datum → optional weak fallbacks (logged). */
export function nodeCircleForGraphId(svg, ht, targetGraphId) {
    lastCircleResolveMethod = null;
    const n = nodeByGraphId(ht, targetGraphId);
    if (!n)
        return null;
    const circles = [...svg.querySelectorAll('#nodes circle')];
    if (!circles.length)
        return null;
    const byDatum = circles.find(c => {
        const datum = c.__data__;
        if (!datum)
            return false;
        if (datum === n)
            return true;
        return graphIdOfNode(datum) === targetGraphId;
    });
    if (byDatum) {
        lastCircleResolveMethod = 'datum';
        return byDatum;
    }
    const mergeId = n.mergeId;
    if (typeof mergeId === 'number') {
        const byMerge = circles.find(c => c.__data__?.mergeId === mergeId);
        if (byMerge) {
            lastCircleResolveMethod = 'mergeId';
            return byMerge;
        }
        if (mergeId >= 1 && mergeId <= circles.length) {
            console.warn('[spike2] circle resolve mergeIndex fallback for', targetGraphId);
            lastCircleResolveMethod = 'mergeIndex';
            return circles[mergeId - 1];
        }
    }
    if (!n.precalc?.label)
        return null;
    const labelEl = [...svg.querySelectorAll('text.caption')].find(t => t.textContent === n.precalc.label);
    if (!labelEl)
        return null;
    const lb = labelEl.getBoundingClientRect();
    const lcx = lb.x + lb.width / 2;
    const lcy = lb.y + lb.height / 2;
    let best = null;
    let bestD = Infinity;
    for (const c of circles) {
        const b = c.getBoundingClientRect();
        const d = Math.hypot(b.x + b.width / 2 - lcx, b.y + b.height / 2 - lcy);
        if (d < bestD) {
            bestD = d;
            best = c;
        }
    }
    if (best) {
        console.warn('[spike2] circle resolve labelProximity fallback for', targetGraphId);
        lastCircleResolveMethod = 'labelProximity';
    }
    return best;
}
export async function settleRenderedLayout(treeRoot, ht, targetGraphId, rounds = 3) {
    for (let i = 0; i < rounds; i++) {
        ht.update?.transformation?.();
        ht.unitdisk?.frame?.();
        await waitHypertreeIdle(ht);
        await new Promise(r => setTimeout(r, 80));
    }
}
/** Normalized screen distance of target node from SVG center (0 = at center). */
export function renderedCenterDistance(ht, treeRoot, targetGraphId) {
    if (!treeRoot)
        return null;
    const svg = treeRoot.querySelector('svg');
    if (!svg)
        return null;
    const circle = nodeCircleForGraphId(svg, ht, targetGraphId);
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
/** DOM check after layout settles (measurement uses circle+label association). */
export function centerMeasuredByFromResolve(m) {
    if (m === null)
        return null;
    return (m === 'mergeIndex' || m === 'labelProximity') ? 'fallback' : 'direct';
}
export function measureRenderedFocus(ht, treeRoot, targetGraphId) {
    const centerDistance = renderedCenterDistance(ht, treeRoot, targetGraphId);
    const resolveMethod = takeCircleResolveMethod();
    return {
        centerGraphId: centerGraphId(ht),
        targetGraphId,
        centerDistance,
        centerMeasuredBy: centerMeasuredByFromResolve(resolveMethod),
        starNearTarget: centerDistance !== null && centerDistance < RENDERED_CENTER_THRESHOLD,
    };
}
export function isCaptionVisible(treeRoot, ht, graphId) {
    const svg = treeRoot.querySelector('svg');
    if (!svg || !ht?.data)
        return false;
    let label = null;
    ht.data.each((n) => {
        if (graphIdOfNode(n) === graphId)
            label = n.precalc?.label ?? null;
    });
    if (!label)
        return false;
    return [...svg.querySelectorAll('text.caption')].some(t => t.textContent === label);
}
export function nodeDiskDiameterPx(treeRoot, ht, graphId) {
    const svg = treeRoot.querySelector('svg');
    if (!svg)
        return null;
    const circle = nodeCircleForGraphId(svg, ht, graphId);
    takeCircleResolveMethod();
    if (!circle)
        return null;
    const b = circle.getBoundingClientRect();
    return Math.min(b.width, b.height);
}
export function isNodeDiskVisible(treeRoot, ht, graphId) {
    const d = nodeDiskDiameterPx(treeRoot, ht, graphId);
    return d !== null && d >= MIN_SHOWN_DISK_PX;
}
