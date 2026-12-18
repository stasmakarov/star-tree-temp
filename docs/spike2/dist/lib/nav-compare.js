import { countMissingNeighbors, visibleGraphIds, measureRenderedFocus, } from './focus-semantics.js';
export function measureView(ht) {
    const cache = ht.unitdisk?.cache ?? ht.state?.transformation?.cache;
    const nodes = cache?.unculledNodes?.filter((n) => !n.isOut) || [];
    const center = cache?.centerNode;
    const labels = nodes.filter((n) => n.precalc?.label && n.flags).length;
    const edges = document.querySelectorAll('#graph-edges path').length;
    const d = center?.data || {};
    const centerLabel = center?.precalc?.label ?? null;
    const centerGraphId = (d.data && d.data.graphId) || d.name || null;
    return {
        centerPos: center?.cache ? { x: center.cache.re, y: center.cache.im } : null,
        centerGraphId,
        centerLabel,
        visibleEdgePaths: edges,
        visibleLabels: labels,
        visibleNodes: nodes.length,
    };
}
export function jumpPx(before, after, svg) {
    if (!before || !after || !svg)
        return null;
    const vb = svg.viewBox.baseVal;
    const w = svg.clientWidth || 900;
    const scale = w / (vb.width || 1000);
    return Math.hypot((after.x - before.x) * scale, (after.y - before.y) * scale);
}
export async function runCompareSequence(runNavStep, ht, graph, treeParent, sequence, mode, initialFocus) {
    const samples = [];
    const svg = treeParent.querySelector('svg');
    for (let i = 0; i < sequence.length; i++) {
        const step = sequence[i];
        const focusFrom = samples.length ? samples[samples.length - 1].focusTo : initialFocus;
        const before = measureView(ht);
        const centerBefore = before.centerPos;
        const result = await runNavStep(step);
        await new Promise(r => setTimeout(r, 450));
        const after = measureView(ht);
        const rendered = measureRenderedFocus(ht, treeParent, step);
        const jump = centerBefore && after.centerPos
            ? jumpPx(centerBefore, after.centerPos, svg)
            : null;
        const missing = countMissingNeighbors(graph, step, visibleGraphIds(ht));
        samples.push({
            step: `nav-${i}-${step}`,
            navMode: mode,
            mechanism: result.mechanism,
            focusFrom,
            focusTo: step,
            ms: result.ms,
            visibleEdgePaths: after.visibleEdgePaths,
            visibleLabels: after.visibleLabels,
            centerJumpPx: jump,
            centerGraphId: after.centerGraphId,
            centerMatchesTarget: result.centerMatchesTarget === true,
            renderedCenterDistance: result.renderedCenterDistance,
            starNearTarget: rendered.starNearTarget,
            missingNeighbors: missing,
            centerLabel: after.centerLabel,
        });
    }
    return samples;
}
