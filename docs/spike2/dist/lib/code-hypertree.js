import { projectCodeFocus, edgesForProjection, edgeRoleRelativeToFocus } from '../graph/code-focus-projection.js';
import { createGraphEdgeLayer, ensureGraphEdgeMarker } from '@spike/graph-edge-layer';
import { applyFocusSemantics, verifyCenterOnTarget, waitHypertreeIdle, } from './focus-semantics.js';
const ROLE_STROKE = {
    outgoing: '#2a9d8f',
    incoming: '#e76f51',
    internal: '#888888',
};
export async function createCodeHypertree(hyt, parent, graph, focusId, onNodeClick) {
    let currentFocus = focusId;
    let nodeClickHandler = onNodeClick;
    const edgeState = {
        getGraphEdges: () => {
            const proj = projectCodeFocus(graph, currentFocus);
            return edgesForProjection(graph, proj.vertexIds);
        },
        resolveNode: () => null,
        selected: new Set(),
        highlighted: new Set(),
        strokeForKind: (_kind, edge) => {
            const fromId = edge.source?.data?.data?.graphId || edge.source?.data?.name || '';
            const toId = edge.target?.data?.data?.graphId || edge.target?.data?.name || '';
            return ROLE_STROKE[edgeRoleRelativeToFocus(currentFocus, fromId, toId)] || '#888';
        },
        strokeWidth: (edge) => {
            const fromId = edge.source?.data?.data?.graphId || '';
            const toId = edge.target?.data?.data?.graphId || '';
            return edgeRoleRelativeToFocus(currentFocus, fromId, toId) === 'internal' ? 0.003 : 0.005;
        },
    };
    const layer = createGraphEdgeLayer(edgeState);
    const stack = hyt.defaultLayers().slice().filter(s => !(typeof s === 'object' && s && s.name === 'stem-arc'));
    const linkIdx = stack.findIndex(s => typeof s === 'object' && s && s.name === 'link-arcs');
    stack.splice(linkIdx >= 0 ? linkIdx + 1 : stack.length, 0, (ctx) => {
        layer.bindView(ctx);
        return layer;
    });
    const buildLoader = (fid) => hyt.fromData(projectCodeFocus(graph, fid).d3Root);
    const graphIdOf = (node) => {
        if (!node)
            return null;
        const d = node.data || {};
        return (d.data && d.data.graphId) || d.name || null;
    };
    const makeModel = (fid) => ({
        view: { renderer: 'svg' },
        navigation: { start: { type: 'fit' } },
        interaction: {
            click: {
                action: 'none',
                onClick: (node) => {
                    const id = graphIdOf(node);
                    if (id && nodeClickHandler)
                        nodeClickHandler(id);
                },
            },
        },
        data: {
            loader: buildLoader(fid),
            initBFS: (_ht, n) => {
                const d = n.data || {};
                const meta = d.data || {};
                n.precalc.label = meta.label || meta.shortLabel || d.name || '';
                n.precalc.clickable = true;
            },
        },
        lang: { initBFS: (_ht, n) => {
                const d = n.data || {};
                const meta = d.data || {};
                n.precalc.label = meta.label || meta.shortLabel || d.name || '';
            } },
        layers: { stack },
    });
    let ht = new hyt.Hypertree({ parent }, makeModel(focusId));
    await ht.initPromise;
    const svg = parent.querySelector('svg');
    if (svg)
        ensureGraphEdgeMarker(svg);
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
    edgeState.resolveNode = id => nodeByGraphId(id);
    const syncGraphEdges = () => {
        ht.unitdisk?.frame?.('transform');
        layer.update.data();
        layer.update.transformation();
    };
    syncGraphEdges();
    const reloadFocusA = async (fid) => {
        currentFocus = fid;
        const t0 = performance.now();
        await ht.api.setModel(makeModel(fid));
        ht.update?.data?.();
        syncGraphEdges();
        await waitHypertreeIdle(ht);
        const ms = performance.now() - t0;
        return {
            mechanism: 'a',
            ms,
            centerMatchesTarget: verifyCenterOnTarget(ht, fid),
        };
    };
    const runGotoSemantics = async (graphId) => {
        const n = nodeByGraphId(graphId);
        if (!n)
            throw new Error('node missing');
        await ht.api.gotoNode(n);
        await waitHypertreeIdle(ht);
        currentFocus = graphId;
        applyFocusSemantics(ht, graph, graphId);
        syncGraphEdges();
        return { centerMatchesTarget: verifyCenterOnTarget(ht, graphId) };
    };
    const gotoPureB = async (graphId) => {
        const t0 = performance.now();
        const n = nodeByGraphId(graphId);
        if (!n || graphId === currentFocus) {
            if (!n) {
                const r = await reloadFocusA(graphId);
                return { ...r, mechanism: 'a-fallback', ms: performance.now() - t0 };
            }
            return { mechanism: 'b-goto', ms: 0, centerMatchesTarget: verifyCenterOnTarget(ht, graphId) };
        }
        const { centerMatchesTarget } = await runGotoSemantics(graphId);
        return { mechanism: 'b-goto', ms: performance.now() - t0, centerMatchesTarget };
    };
    const gotoHybridAb = async (graphId) => {
        const t0 = performance.now();
        const n = nodeByGraphId(graphId);
        if (!n) {
            const r = await reloadFocusA(graphId);
            return { ...r, mechanism: 'a-fallback', ms: performance.now() - t0 };
        }
        if (graphId === currentFocus) {
            return { mechanism: 'b-goto', ms: 0, centerMatchesTarget: verifyCenterOnTarget(ht, graphId) };
        }
        await ht.api.gotoNode(n);
        await waitHypertreeIdle(ht);
        await ht.api.setModel(makeModel(graphId));
        currentFocus = graphId;
        ht.update?.data?.();
        syncGraphEdges();
        await waitHypertreeIdle(ht);
        return {
            mechanism: 'b-rebuild',
            ms: performance.now() - t0,
            centerMatchesTarget: verifyCenterOnTarget(ht, graphId),
        };
    };
    const setNodeClickHandler = (h) => { nodeClickHandler = h; };
    return {
        ht,
        graph,
        getFocusId: () => currentFocus,
        layer,
        reloadFocusA,
        gotoPureB,
        gotoHybridAb,
        nodeByGraphId,
        syncGraphEdges,
        setNodeClickHandler,
    };
}
