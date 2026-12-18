import { isTreeParentChild } from '../graph/persistent-spanning-projection.js';
import { graphIdOfNode, renderedCenterDistance, directNeighborIds, labeledGraphIdsFromDom, visibleGraphIdsFromDom, nodeCircleForGraphId, RENDERED_CENTER_THRESHOLD, } from './focus-semantics.js';
export { RENDERED_CENTER_THRESHOLD };
function circleScreenPx(treeParent, ht, graphId) {
    const svg = treeParent.querySelector('svg');
    if (!svg)
        return null;
    const circle = nodeCircleForGraphId(svg, ht, graphId);
    if (!circle)
        return null;
    const lb = circle.getBoundingClientRect();
    return { x: lb.x + lb.width / 2, y: lb.y + lb.height / 2 };
}
export function captureContextSnapshot(ht, treeParent) {
    const visible = [...visibleGraphIdsFromDom(treeParent, ht)];
    const labeled = [...labeledGraphIdsFromDom(treeParent, ht)];
    const positions = {};
    const unmeasurableIds = [];
    const svg = treeParent.querySelector('svg');
    if (svg && ht?.data) {
        ht.data.each((n) => {
            const id = graphIdOfNode(n);
            if (!id)
                return;
            const pos = circleScreenPx(treeParent, ht, id);
            if (pos)
                positions[id] = pos;
            else
                unmeasurableIds.push(id);
        });
    }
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
export function analyzeDirectNeighbors(graph, focusId, ht, treeParent, persistent) {
    const ids = directNeighborIds(graph, focusId);
    const labeled = new Set(labeledGraphIdsFromDom(treeParent, ht));
    const tree = emptyBuckets();
    const crossLink = emptyBuckets();
    const neighbors = ids.map(id => {
        const dist = renderedCenterDistance(ht, treeParent, id);
        const linkKind = isTreeParentChild(persistent.parentMap, focusId, id) ? 'tree' : 'cross-link';
        const visibilityClass = classifyNeighbor(dist, labeled.has(id));
        const buckets = linkKind === 'tree' ? tree : crossLink;
        bump(buckets, visibilityClass);
        return { id, linkKind, renderedDistance: dist, visibilityClass };
    });
    return {
        total: neighbors.length,
        tree,
        crossLink,
        neighbors,
    };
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
    const neighborVisibleRatio = vis / neighbors.length;
    const neighborLabeledRatio = lab / neighbors.length;
    return {
        wouldRebuildByVisibility: neighborVisibleRatio < 1,
        neighborVisibleRatio,
        neighborLabeledRatio,
    };
}
/** Mechanisms that replace or reload the hypertree model (honest rebuild accounting). */
export function isRebuildMechanism(mechanism) {
    if (mechanism === 'a')
        return true;
    if (mechanism === 'a-fallback')
        return true;
    if (mechanism === 'b-rebuild')
        return true;
    if (mechanism.startsWith('c-rebuild') || mechanism === 'c-rebuild')
        return true;
    if (mechanism === 'c-fallback')
        return true;
    return false;
}
