import { projectFocusTree } from '../graph/focus-projection.js';
import { createGraphEdgeLayer, ensureGraphEdgeMarker } from '../layers/graph-edge-layer.js';
export async function createGraphHypertree(hyt, parent, graph, focusId, graphEdges) {
    const edgeState = {
        getGraphEdges: graphEdges,
        resolveNode: () => null,
        selected: new Set(),
        highlighted: new Set(),
        strokeForKind: kind => ({ depends: '#4a90d9', relates: '#7b68a6', blocks: '#c44', calls: '#2a9d8f', imports: '#e9c46a' }[kind] || '#888'),
    };
    const layer = createGraphEdgeLayer(edgeState);
    let ht;
    const stack = hyt.defaultLayers().slice();
    const linkIdx = stack.findIndex(s => typeof s === 'object' && s && s.name === 'link-arcs');
    const insertAt = linkIdx >= 0 ? linkIdx + 1 : stack.length;
    stack.splice(insertAt, 0, (ctx) => {
        layer.bindView(ctx);
        return layer;
    });
    const buildLoader = (fid) => {
        const proj = projectFocusTree(graph, fid);
        return hyt.fromData(proj.d3Root);
    };
    const makeModel = (fid) => ({
        view: { renderer: 'svg' },
        navigation: { start: { type: 'fit' } },
        data: {
            loader: buildLoader(fid),
            initBFS: (_ht, n) => {
                const d = n.data || {};
                const meta = d.data || {};
                n.precalc.label = meta.label || d.name || meta.graphId || '';
                n.precalc.clickable = true;
            },
        },
        lang: { initBFS: (_ht, n) => {
                const d = n.data || {};
                const meta = d.data || {};
                n.precalc.label = meta.label || d.name || '';
            } },
        layers: { stack },
    });
    ht = new hyt.Hypertree({ parent }, makeModel(focusId));
    await ht.initPromise;
    const svg = parent.querySelector('svg');
    if (svg)
        ensureGraphEdgeMarker(svg);
    ht.update?.data?.();
    const nodeByGraphId = (id) => {
        if (!ht.data)
            return null;
        let found = null;
        ht.data.each((n) => {
            const d = n.data || {};
            const gid = (d.data && d.data.graphId) || d.name;
            if (!found && gid === id)
                found = n;
        });
        return found;
    };
    edgeState.resolveNode = nodeByGraphId;
    const syncGraphEdges = () => {
        ht.unitdisk?.frame?.('transform');
        layer.update.data();
        layer.update.transformation();
    };
    syncGraphEdges();
    const reloadFocus = async (fid) => {
        await ht.api.setModel(makeModel(fid));
        ht.update?.data?.();
        syncGraphEdges();
    };
    return { ht, hyt, graph, edgeState, layer, focusId, reloadFocus, nodeByGraphId };
}
