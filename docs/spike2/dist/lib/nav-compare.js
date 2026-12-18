import { countMissingNeighbors, visibleGraphIds, graphIdOfNode, } from './focus-semantics.js';
export function measureView(ht) {
    const cache = ht.unitdisk?.cache ?? ht.state?.transformation?.cache;
    const nodes = cache?.unculledNodes?.filter((n) => !n.isOut) || [];
    const center = cache?.centerNode;
    const labels = nodes.filter((n) => n.precalc?.label && n.flags).length;
    const edges = document.querySelectorAll('#graph-edges path').length;
    return {
        centerPos: center?.cache ? { x: center.cache.re, y: center.cache.im } : null,
        centerGraphId: graphIdOfNode(center),
        centerLabel: center?.precalc?.label ?? null,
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
async function runStep(bundle, graph, ht, step, mode) {
    if (mode === 'a') {
        const r = await bundle.reloadFocusA(step);
        return r;
    }
    if (mode === 'ab') {
        return bundle.gotoHybridAb(step);
    }
    return bundle.gotoPureB(step);
}
export async function runCompareSequence(bundle, graph, ht, sequence, mode, initialFocus) {
    const samples = [];
    const svg = document.querySelector('#tree svg');
    for (let i = 0; i < sequence.length; i++) {
        const step = sequence[i];
        const focusFrom = samples.length ? samples[samples.length - 1].focusTo : initialFocus;
        const before = measureView(ht);
        const centerBefore = before.centerPos;
        const { mechanism, ms, centerMatchesTarget } = await runStep(bundle, graph, ht, step, mode);
        await new Promise(r => setTimeout(r, 200));
        const after = measureView(ht);
        const jump = centerBefore && after.centerPos
            ? jumpPx(centerBefore, after.centerPos, svg)
            : null;
        const missing = countMissingNeighbors(graph, step, visibleGraphIds(ht));
        samples.push({
            step: `nav-${i}-${step}`,
            navMode: mode,
            mechanism,
            focusFrom,
            focusTo: step,
            ms,
            visibleEdgePaths: after.visibleEdgePaths,
            visibleLabels: after.visibleLabels,
            centerJumpPx: jump,
            centerGraphId: after.centerGraphId,
            centerMatchesTarget: centerMatchesTarget === true,
            missingNeighbors: missing,
            centerLabel: after.centerLabel,
        });
    }
    return samples;
}
