import { isTreeParentChild } from '../graph/persistent-spanning-projection.js';
import { renderedCenterDistance, directNeighborIds, labeledGraphIdsFromDom, visibleGraphIdsFromDom, nodeCircleForGraphId, } from './focus-semantics.js';
export { RENDERED_CENTER_THRESHOLD } from './focus-semantics.js';
function circleScreenPx(treeParent, index, graphId) {
    const svg = treeParent.querySelector('svg');
    if (!svg)
        return null;
    const circle = nodeCircleForGraphId(svg, index, graphId);
    if (!circle)
        return null;
    const lb = circle.getBoundingClientRect();
    return { x: lb.x + lb.width / 2, y: lb.y + lb.height / 2 };
}
export function captureContextSnapshot(ht, treeParent, index) {
    const visible = [...visibleGraphIdsFromDom(treeParent, ht, index)];
    const labeled = [...labeledGraphIdsFromDom(treeParent, index)];
    const positions = {};
    const unmeasurableIds = [];
    index.forEach((_n, id) => {
        const pos = circleScreenPx(treeParent, index, id);
        if (pos)
            positions[id] = pos;
        else
            unmeasurableIds.push(id);
    });
    return {
        visibleGraphIds: visible,
        labeledGraphIds: labeled,
        visibleLabelCount: labeled.length,
        positions,
        unmeasurableIds,
    };
}
function classifyNeighbor(dist, labeled) {
    if (dist === null)
        return 'unmeasurable';
    if (!labeled)
        return 'unlabeled';
    if (dist < 0.2)
        return 'near';
    return 'peripheral';
}
function emptyBuckets() {
    return { near: 0, peripheral: 0, unlabeled: 0, unmeasurable: 0 };
}
function bump(b, c) {
    b[c]++;
}
export function analyzeDirectNeighbors(graph, focusId, ht, treeParent, index, persistent) {
    const ids = directNeighborIds(graph, focusId);
    const labeled = labeledGraphIdsFromDom(treeParent, index);
    const tree = emptyBuckets();
    const crossLink = emptyBuckets();
    const neighbors = ids.map(id => {
        const dist = renderedCenterDistance(ht, treeParent, index, id);
        const linkKind = isTreeParentChild(persistent.parentMap, focusId, id) ? 'tree' : 'cross-link';
        const visibilityClass = classifyNeighbor(dist, labeled.has(id));
        bump(linkKind === 'tree' ? tree : crossLink, visibilityClass);
        return { id, linkKind, renderedDistance: dist, visibilityClass };
    });
    return { total: neighbors.length, tree, crossLink, neighbors };
}
export function continuityBetween(before, after) {
    const b = new Set(before.visibleGraphIds);
    const a = new Set(after.visibleGraphIds);
    const inter = [...b].filter(id => a.has(id));
    const visibleRetention = b.size ? inter.length / b.size : 1;
    let sum = 0;
    let cnt = 0;
    for (const id of inter) {
        const p0 = before.positions[id];
        const p1 = after.positions[id];
        if (p0 && p1) {
            sum += Math.hypot(p1.x - p0.x, p1.y - p0.y);
            cnt++;
        }
    }
    const unmeasurableCount = new Set([...before.unmeasurableIds, ...after.unmeasurableIds]).size;
    return {
        visibleRetention,
        meanDisplacementPx: cnt ? sum / cnt : null,
        displacementSampleCount: cnt,
        unmeasurableCount,
        visibleCountBefore: b.size,
        visibleCountAfter: a.size,
    };
}
export function probeVisibilityRebuild(graph, focusId, labeled, visible) {
    const neighbors = directNeighborIds(graph, focusId);
    if (!neighbors.length)
        return { wouldRebuildByVisibility: false, neighborVisibleRatio: 1, neighborLabeledRatio: 1 };
    let vis = 0;
    let lab = 0;
    for (const id of neighbors) {
        if (visible.has(id))
            vis++;
        if (labeled.has(id))
            lab++;
    }
    return {
        wouldRebuildByVisibility: vis / neighbors.length < 1,
        neighborVisibleRatio: vis / neighbors.length,
        neighborLabeledRatio: lab / neighbors.length,
    };
}
