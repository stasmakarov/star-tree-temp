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
function neighborRoleMap(graph, focusId) {
    const callers = new Set();
    const callees = new Set();
    for (const e of graph.edges) {
        if (e.kind !== 'calls' || !e.directed)
            continue;
        if (e.from === focusId)
            callees.add(e.to);
        if (e.to === focusId)
            callers.add(e.from);
    }
    const roles = new Map();
    for (const id of callers) {
        roles.set(id, callees.has(id) ? 'both' : 'caller');
    }
    for (const id of callees) {
        if (!roles.has(id))
            roles.set(id, 'callee');
    }
    return roles;
}
export function applyFocusSemantics(ht, graph, focusId) {
    const byId = new Map(graph.vertices.map(v => [v.id, v]));
    const roles = neighborRoleMap(graph, focusId);
    if (!ht.data)
        return;
    ht.data.each((n) => {
        const id = graphIdOfNode(n);
        if (!id)
            return;
        const role = id === focusId ? 'focus' : (roles.get(id) ?? 'other');
        const short = byId.get(id)?.label || id;
        const label = role === 'focus' || role === 'other' ? short : labelPrefix(role) + short;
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
export function isNeighborShownInView(treeParent, index, neighborId) {
    return isCaptionVisible(treeParent, index, neighborId)
        || isNodeDiskVisible(treeParent, index, neighborId);
}
export function countMissingNeighborsInView(graph, focusId, treeParent, index) {
    let missing = 0;
    for (const id of directNeighborIds(graph, focusId)) {
        if (!isNeighborShownInView(treeParent, index, id))
            missing++;
    }
    return missing;
}
function captionTextSet(svg) {
    return new Set([...svg.querySelectorAll('text.caption')].map(t => t.textContent || ''));
}
export function visibleGraphIdsFromDom(treeRoot, ht, index) {
    const internal = visibleGraphIds(ht);
    const out = new Set();
    const svg = treeRoot.querySelector('svg');
    if (!svg)
        return internal;
    const captions = captionTextSet(svg);
    const idToLabel = new Map();
    index.forEach((n, id) => {
        const lab = n.precalc?.label;
        if (lab)
            idToLabel.set(id, lab);
    });
    for (const id of internal) {
        const label = idToLabel.get(id);
        if (!label || captions.has(label))
            out.add(id);
    }
    return out;
}
export function labeledGraphIdsFromDom(treeRoot, index) {
    const svg = treeRoot.querySelector('svg');
    const captions = captionTextSet(svg);
    const out = new Set();
    index.forEach((n, id) => {
        const lab = n.precalc?.label;
        if (lab && captions.has(lab))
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
export function nodeCircleForGraphId(svg, index, targetGraphId) {
    lastCircleResolveMethod = null;
    const n = index.get(targetGraphId);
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
            lastCircleResolveMethod = 'mergeIndex';
            return circles[mergeId - 1];
        }
    }
    const label = n.precalc?.label;
    if (!label)
        return null;
    const labelEl = [...svg.querySelectorAll('text.caption')].find(t => t.textContent === label);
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
    if (best)
        lastCircleResolveMethod = 'labelProximity';
    return best;
}
export async function settleRenderedLayout(treeRoot, ht, index, targetGraphId, rounds = 3) {
    for (let i = 0; i < rounds; i++) {
        ht.update?.transformation?.();
        ht.unitdisk?.frame?.();
        await waitHypertreeIdle(ht);
        await new Promise(r => setTimeout(r, 80));
    }
}
function circleScreenPx(treeParent, index, graphId) {
    const svg = treeParent.querySelector('svg');
    if (!svg)
        return null;
    const circle = nodeCircleForGraphId(svg, index, graphId);
    takeCircleResolveMethod();
    if (!circle)
        return null;
    const lb = circle.getBoundingClientRect();
    return { x: lb.x + lb.width / 2, y: lb.y + lb.height / 2 };
}
export function renderedCenterDistance(ht, treeRoot, index, targetGraphId) {
    if (!treeRoot)
        return null;
    const svg = treeRoot.querySelector('svg');
    if (!svg)
        return null;
    const circle = nodeCircleForGraphId(svg, index, targetGraphId);
    takeCircleResolveMethod();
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
export function centerMeasuredByFromResolve(m) {
    if (m === null)
        return null;
    return (m === 'mergeIndex' || m === 'labelProximity') ? 'fallback' : 'direct';
}
export function measureRenderedFocus(ht, treeRoot, index, targetGraphId) {
    const centerDistance = renderedCenterDistance(ht, treeRoot, index, targetGraphId);
    const resolveMethod = takeCircleResolveMethod();
    return {
        centerGraphId: centerGraphId(ht),
        targetGraphId,
        centerDistance,
        centerMeasuredBy: centerMeasuredByFromResolve(resolveMethod),
    };
}
export function isCaptionVisible(treeRoot, index, graphId) {
    const svg = treeRoot.querySelector('svg');
    if (!svg)
        return false;
    const n = index.get(graphId);
    const label = n?.precalc?.label;
    if (!label)
        return false;
    return [...svg.querySelectorAll('text.caption')].some(t => t.textContent === label);
}
export function nodeDiskDiameterPx(treeRoot, index, graphId) {
    const svg = treeRoot.querySelector('svg');
    if (!svg)
        return null;
    const circle = nodeCircleForGraphId(svg, index, graphId);
    takeCircleResolveMethod();
    if (!circle)
        return null;
    const b = circle.getBoundingClientRect();
    return Math.min(b.width, b.height);
}
export function isNodeDiskVisible(treeRoot, index, graphId) {
    const d = nodeDiskDiameterPx(treeRoot, index, graphId);
    return d !== null && d >= MIN_SHOWN_DISK_PX;
}
