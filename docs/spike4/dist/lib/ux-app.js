import { createCodeHypertree, } from './code-hypertree.js';
import { measureDom } from './dom-metrics.js';
import { countMissingNeighborsInView, measureRenderedFocus, } from './focus-semantics.js';
function measureView(ht) {
    const cache = ht.unitdisk?.cache ?? ht.state?.transformation?.cache;
    const nodes = cache?.unculledNodes?.filter((n) => !n.isOut) || [];
    const labels = nodes.filter((n) => n.precalc?.label && n.flags).length;
    const edges = document.querySelectorAll('#graph-edges path').length;
    return { visibleNodes: nodes.length, visibleLabels: labels, visibleEdgePaths: edges };
}
export async function initUxApp(hyt, parent, fullGraph, meta, diagnostics, hubsMode) {
    const start = meta.sessionTreeRoot;
    const bundle = await createCodeHypertree(hyt, parent, fullGraph, start, start, diagnostics, hubsMode);
    const mountMetrics = () => {
        const v = measureView(bundle.ht);
        return {
            modeCMountMs: bundle.getInitialMountMs(),
            dataNodeCount: bundle.index.size,
            mountedVertexCount: bundle.getMountGraph().vertices.length,
            dom: measureDom(parent),
            visibleNodes: v.visibleNodes,
            visibleLabels: v.visibleLabels,
            visibleEdgePaths: v.visibleEdgePaths,
        };
    };
    const buildStepSample = (targetId, result) => ({
        targetId,
        mechanism: result.mechanism,
        ms: result.ms,
        gotoSettleMs: result.gotoSettleMs ?? null,
        renderedCenterDistance: result.renderedCenterDistance,
        missingNeighbors: countMissingNeighborsInView(bundle.fullGraph, targetId, parent, bundle.index),
        rebuildCount: bundle.getRebuildCount(),
    });
    return {
        fullGraph,
        meta,
        bundle,
        mountMetrics,
        buildStepSample,
        measureRenderedFocus: (id) => measureRenderedFocus(bundle.ht, parent, bundle.index, id),
        getMountedSet: () => new Set(bundle.getMountGraph().vertices.map(v => v.id)),
    };
}
