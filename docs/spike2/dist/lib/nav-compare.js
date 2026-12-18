export function measureView(ht) {
    const cache = ht.unitdisk?.cache;
    const nodes = cache?.unculledNodes?.filter((n) => !n.isOut) || [];
    const center = cache?.centerNode;
    const labels = nodes.filter((n) => n.precalc?.label && n.flags).length;
    const edges = document.querySelectorAll('#graph-edges path').length;
    return {
        centerPos: center?.cache ? { x: center.cache.re, y: center.cache.im } : null,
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
export async function runCompareSequence(bundle, ht, sequence, mode, initialFocus) {
    const samples = [];
    const svg = document.querySelector('#tree svg');
    let lastCenter = null;
    for (let i = 0; i < sequence.length; i++) {
        const step = sequence[i];
        const focusFrom = samples.length ? samples[samples.length - 1].focusTo : initialFocus;
        const before = measureView(ht);
        const centerBefore = before.centerPos;
        let focusTo = step;
        let ms = 0;
        let used = mode;
        if (mode === 'a') {
            ms = await bundle.reloadFocusA(step);
        }
        else {
            const r = await bundle.gotoFocusB(step);
            ms = r.ms;
            used = r.mode === 'b' ? 'b' : 'a-fallback';
        }
        await new Promise(r => setTimeout(r, 400));
        const after = measureView(ht);
        const jump = centerBefore && after.centerPos
            ? jumpPx(centerBefore, after.centerPos, svg)
            : jumpPx(lastCenter, after.centerPos, svg);
        samples.push({
            step: `nav-${i}-${step}`,
            mode: used,
            focusFrom,
            focusTo,
            ms,
            visibleEdgePaths: after.visibleEdgePaths,
            visibleLabels: after.visibleLabels,
            centerJumpPx: jump,
        });
        lastCenter = after.centerPos;
    }
    return samples;
}
