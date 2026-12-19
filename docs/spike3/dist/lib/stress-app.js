import { createCodeHypertree, } from './code-hypertree.js';
import { measureDom } from './dom-metrics.js';
import { analyzeDirectNeighbors, captureContextSnapshot, continuityBetween, } from './context-metrics.js';
import { centerGraphId, countMissingNeighborsInView, measureRenderedFocus, } from './focus-semantics.js';
function measureView(ht) {
    const cache = ht.unitdisk?.cache ?? ht.state?.transformation?.cache;
    const nodes = cache?.unculledNodes?.filter((n) => !n.isOut) || [];
    const center = cache?.centerNode;
    const labels = nodes.filter((n) => n.precalc?.label && n.flags).length;
    const edges = document.querySelectorAll('#graph-edges path').length;
    return { visibleNodes: nodes.length, visibleLabels: labels, visibleEdgePaths: edges, center };
}
export async function initStressApp(hyt, parent, graph, meta, diagnostics) {
    const start = meta.sessionTreeRoot;
    const bundle = await createCodeHypertree(hyt, parent, graph, start, start, diagnostics);
    const mountMetrics = () => {
        const v = measureView(bundle.ht);
        return {
            modeCMountMs: bundle.getInitialMountMs(),
            dataNodeCount: bundle.index.size,
            dom: measureDom(parent),
            visibleNodes: v.visibleNodes,
            visibleLabels: v.visibleLabels,
            visibleEdgePaths: v.visibleEdgePaths,
        };
    };
    let snapshotBefore = captureContextSnapshot(bundle.ht, parent, bundle.index);
    const buildStepSample = (targetId, result) => {
        const snapshotAfter = captureContextSnapshot(bundle.ht, parent, bundle.index);
        const continuity = continuityBetween(snapshotBefore, snapshotAfter);
        const neighbors = analyzeDirectNeighbors(graph, targetId, bundle.ht, parent, bundle.index, bundle.getPersistent());
        const missing = countMissingNeighborsInView(graph, targetId, parent, bundle.index);
        const sample = {
            targetId,
            mechanism: result.mechanism,
            ms: result.ms,
            gotoSettleMs: result.gotoSettleMs ?? null,
            renderedCenterDistance: result.renderedCenterDistance,
            missingNeighbors: missing,
            rebuildCount: bundle.getRebuildCount(),
            visibleRetention: continuity.visibleRetention,
            meanDisplacementPx: continuity.meanDisplacementPx,
            unmeasurableCount: continuity.unmeasurableCount,
            neighborBuckets: neighbors,
        };
        snapshotBefore = snapshotAfter;
        return sample;
    };
    const beginStepCapture = () => {
        snapshotBefore = captureContextSnapshot(bundle.ht, parent, bundle.index);
    };
    const finishStepCapture = (targetId) => {
        const rendered = measureRenderedFocus(bundle.ht, parent, bundle.index, targetId);
        return buildStepSample(targetId, {
            mechanism: 'c-goto',
            ms: 0,
            gotoSettleMs: null,
            renderedCenterDistance: rendered.centerDistance,
        });
    };
    const navigate = async (targetId) => {
        const t0 = performance.now();
        const result = await bundle.gotoPersistentC(targetId);
        await new Promise(r => setTimeout(r, 200));
        return buildStepSample(targetId, {
            ...result,
            ms: result.ms || (performance.now() - t0),
        });
    };
    return {
        graph,
        meta,
        bundle,
        mountMetrics,
        navigate,
        beginStepCapture,
        finishStepCapture,
        measureRenderedFocus: (id) => measureRenderedFocus(bundle.ht, parent, bundle.index, id),
        getCenterGraphId: () => centerGraphId(bundle.ht),
        getFocusId: () => bundle.getFocusId(),
    };
}
