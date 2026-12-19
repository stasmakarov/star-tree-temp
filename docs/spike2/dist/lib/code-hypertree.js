import { projectCodeFocus, edgesForProjection, edgeRoleRelativeToFocus } from '../graph/code-focus-projection.js';
import { buildPersistentSpanningTree, canonicalSpanningTreeRoot, } from '../graph/persistent-spanning-projection.js';
import { createGraphEdgeLayer } from '@spike/graph-edge-layer';
import { ensureSpike2EdgeMarkers } from './graph-edge-markers.js';
import { applyFocusSemantics, verifyCenterOnTarget, waitHypertreeIdle, renderedCenterDistance, settleRenderedLayout, SESSION_TREE_ROOT, takeCircleResolveMethod, centerMeasuredByFromResolve, } from './focus-semantics.js';
import { RENDERED_CENTER_THRESHOLD } from './context-metrics.js';
const ROLE_STROKE = {
    outgoing: '#2a9d8f',
    incoming: '#e76f51',
    internal: '#888888',
};
const FADED_STROKE = '#c8c8c8';
function stepResult(mechanism, ms, ht, treeParent, targetId, extra) {
    const renderedCenterDistanceVal = renderedCenterDistance(ht, treeParent, targetId);
    const centerMeasuredBy = centerMeasuredByFromResolve(takeCircleResolveMethod());
    return {
        mechanism,
        ms,
        centerMatchesTarget: verifyCenterOnTarget(ht, targetId),
        renderedCenterDistance: renderedCenterDistanceVal,
        centerMeasuredBy,
        ...extra,
    };
}
export async function createCodeHypertree(hyt, parent, graph, focusId, onNodeClick, options = {}) {
    const startLayout = options.startLayout ?? 'hop';
    let currentFocus = focusId;
    let nodeClickHandler = onNodeClick;
    let edgeProjectionMode = 'focus-hop';
    let deferGraphEdges = false;
    let persistent = buildPersistentSpanningTree(graph, SESSION_TREE_ROOT);
    let loadedVertexSet = new Set(persistent.vertexIds);
    let rebuildCount = 0;
    let initialMountMs = null;
    const edgeState = {
        getGraphEdges: () => {
            if (deferGraphEdges)
                return [];
            if (edgeProjectionMode === 'persistent') {
                return graph.edges.filter(e => loadedVertexSet.has(e.from) && loadedVertexSet.has(e.to));
            }
            const proj = projectCodeFocus(graph, currentFocus);
            return edgesForProjection(graph, proj.vertexIds);
        },
        resolveNode: () => null,
        selected: new Set(),
        highlighted: new Set(),
        strokeForKind: (_kind, edge) => {
            const fromId = edge.source?.data?.data?.graphId || edge.source?.data?.name || '';
            const toId = edge.target?.data?.data?.graphId || edge.target?.data?.name || '';
            if (edgeProjectionMode === 'persistent') {
                const role = edgeRoleRelativeToFocus(currentFocus, fromId, toId);
                if (role === 'internal')
                    return FADED_STROKE;
                return ROLE_STROKE[role];
            }
            return ROLE_STROKE[edgeRoleRelativeToFocus(currentFocus, fromId, toId)] || '#888';
        },
        strokeWidth: (edge) => {
            const fromId = edge.source?.data?.data?.graphId || '';
            const toId = edge.target?.data?.data?.graphId || '';
            const role = edgeRoleRelativeToFocus(currentFocus, fromId, toId);
            if (edgeProjectionMode === 'persistent') {
                return role === 'internal' ? 0.0025 : 0.008;
            }
            return role === 'internal' ? 0.004 : 0.007;
        },
    };
    const layer = createGraphEdgeLayer(edgeState);
    const stackBase = hyt.defaultLayers().slice()
        .filter(s => !(typeof s === 'object' && s && s.name === 'stem-arc'));
    const stackPersistent = stackBase.filter(s => !(typeof s === 'object' && s && (s.name === 'labels-force' || s.name === 'cells')));
    const buildLoaderHop = (fid) => hyt.fromData(projectCodeFocus(graph, fid).d3Root);
    const graphIdOf = (node) => {
        if (!node)
            return null;
        const d = node.data || {};
        return (d.data && d.data.graphId) || d.name || null;
    };
    const initBFS = (_ht, n) => {
        const d = n.data || {};
        const meta = d.data || {};
        n.precalc.label = meta.label || meta.shortLabel || d.name || '';
        n.precalc.clickable = true;
    };
    const patchStack = (s, persistentMode) => {
        const linkIdx = s.findIndex(x => typeof x === 'object' && x && x.name === 'link-arcs');
        const withEdges = s.slice();
        withEdges.splice(linkIdx >= 0 ? linkIdx + 1 : withEdges.length, 0, (ctx) => {
            layer.bindView(ctx);
            return layer;
        });
        return withEdges.map(item => {
            if (typeof item === 'object' && item && item.name === 'center-node') {
                return { ...item, options: { ...item.options, hidden: false, hideOnDrag: false } };
            }
            if (persistentMode && typeof item === 'object' && item && item.name === 'nodes') {
                return { ...item, options: { ...item.options, show: 'all' } };
            }
            return item;
        });
    };
    const stackHopWithEdges = patchStack(stackBase, false);
    const stackPersistentWithEdges = patchStack(stackPersistent, true);
    const makeModelHop = (fid) => ({
        view: { renderer: 'svg' },
        navigation: { start: { type: 'fit' }, origin: 'center' },
        interaction: {
            click: {
                action: 'none',
                onClick: (node) => {
                    const id = graphIdOf(node);
                    if (!id || !nodeClickHandler)
                        return;
                    void Promise.resolve().then(() => nodeClickHandler(id));
                },
            },
        },
        data: {
            loader: buildLoaderHop(fid),
            initBFS,
        },
        lang: { initBFS: (_ht, n) => initBFS(_ht, n) },
        layers: { stack: stackHopWithEdges },
    });
    const makeModelPersistent = () => ({
        view: { renderer: 'svg', transition: false },
        navigation: { start: { type: 'fit' }, origin: 'center' },
        interaction: {
            animation: { duration: 350, far: 'geodesic', speed: null },
            click: {
                action: 'none',
                onClick: (node) => {
                    const id = graphIdOf(node);
                    if (!id || !nodeClickHandler)
                        return;
                    void Promise.resolve().then(() => nodeClickHandler(id));
                },
            },
        },
        data: {
            loader: hyt.fromData(persistent.d3Root),
            initBFS,
        },
        lang: { initBFS: (_ht, n) => initBFS(_ht, n) },
        layers: { stack: stackPersistentWithEdges },
    });
    const swapModel = async (model) => {
        deferGraphEdges = true;
        ht.api.clearSelection();
        await ht.api.setModel(model);
        await ht.initPromise;
        ht.stopAnimation?.();
        deferGraphEdges = false;
        ht.update?.data?.();
        flushView();
        await waitHypertreeIdle(ht, 12000);
        syncGraphEdges();
    };
    if (startLayout === 'hop') {
        loadedVertexSet = new Set(projectCodeFocus(graph, focusId).vertexIds);
    }
    let ht;
    const mountT0 = performance.now();
    if (startLayout === 'persistent') {
        edgeProjectionMode = 'persistent';
        deferGraphEdges = true;
        ht = new hyt.Hypertree({ parent }, makeModelPersistent());
        await ht.initPromise;
        ht.stopAnimation?.();
        deferGraphEdges = false;
        initialMountMs = performance.now() - mountT0;
    }
    else {
        ht = new hyt.Hypertree({ parent }, makeModelHop(focusId));
        await ht.initPromise;
    }
    const svg = parent.querySelector('svg');
    if (svg)
        ensureSpike2EdgeMarkers(svg);
    const nodeByGraphId = (id) => {
        if (!ht.data)
            return null;
        let found = null;
        ht.data.each((n) => {
            const gid = graphIdOf(n);
            if (!found && gid === id)
                found = n;
        });
        return found;
    };
    edgeState.resolveNode = id => nodeByGraphId(id);
    const flushView = () => {
        ht.update?.transformation?.();
        ht.unitdisk?.frame?.();
    };
    const syncGraphEdges = () => {
        flushView();
        layer.update.data();
        layer.update.transformation();
        layer.update.style();
    };
    const afterPointerFrame = () => {
        requestAnimationFrame(() => syncGraphEdges());
    };
    parent.addEventListener('pointerup', afterPointerFrame);
    parent.addEventListener('pointerleave', afterPointerFrame);
    if (startLayout === 'persistent') {
        applyFocusSemantics(ht, graph, focusId);
        const n = nodeByGraphId(focusId);
        if (n && focusId !== SESSION_TREE_ROOT) {
            ht.api.clearSelection();
            await ht.api.gotoNode(n);
            await waitHypertreeIdle(ht);
            flushView();
        }
        syncGraphEdges();
    }
    else {
        syncGraphEdges();
    }
    const measureCenter = async (targetId) => {
        await settleRenderedLayout(parent, ht, targetId, 2);
        return renderedCenterDistance(ht, parent, targetId);
    };
    const countDataNodes = () => {
        let c = 0;
        ht.data?.each?.(() => { c++; });
        return c;
    };
    const isPersistentModelLoaded = (expectedRootId) => {
        if (edgeProjectionMode !== 'persistent')
            return false;
        const expected = buildPersistentSpanningTree(graph, expectedRootId);
        if (persistent.treeRootId !== expectedRootId)
            return false;
        return countDataNodes() === expected.vertexIds.length;
    };
    const reloadPersistentModel = async (rootId, reason, countRebuild = true) => {
        persistent = buildPersistentSpanningTree(graph, rootId);
        loadedVertexSet = new Set(persistent.vertexIds);
        edgeProjectionMode = 'focus-hop';
        await swapModel(makeModelPersistent());
        const nodes = countDataNodes();
        const expected = persistent.vertexIds.length;
        if (nodes < 2 || nodes !== expected) {
            throw new Error(`[spike2 mode C] persistent load failed at ${rootId}: ${nodes} nodes, expected ${expected}`);
        }
        edgeProjectionMode = 'persistent';
        if (countRebuild)
            rebuildCount++;
        console.info('[spike2 mode C] rebuild', reason, 'treeRoot=', rootId, 'vertices=', persistent.vertexIds.length);
    };
    const recenterOnGraphId = async (graphId, settleRounds = 1) => {
        const n = nodeByGraphId(graphId);
        if (!n)
            return;
        ht.api.clearSelection();
        await ht.api.gotoNode(n);
        await waitHypertreeIdle(ht);
        applySemanticsAndSync(graphId);
        await settleRenderedLayout(parent, ht, graphId, settleRounds);
        flushView();
    };
    const ensurePersistentLoaded = async (rootId = SESSION_TREE_ROOT) => {
        if (isPersistentModelLoaded(rootId))
            return;
        const t0 = performance.now();
        await reloadPersistentModel(rootId, 'initial-persistent-load', false);
        if (initialMountMs === null)
            initialMountMs = performance.now() - t0;
        await recenterOnGraphId(currentFocus, 2);
    };
    const resetModeCForCompare = async (focusId) => {
        rebuildCount = 0;
        const loadT0 = performance.now();
        await reloadPersistentModel(SESSION_TREE_ROOT, 'compare-reset', false);
        if (initialMountMs === null)
            initialMountMs = performance.now() - loadT0;
        currentFocus = focusId;
        applyFocusSemantics(ht, graph, focusId);
        const n = nodeByGraphId(focusId);
        if (n) {
            ht.api.clearSelection();
            await ht.api.gotoNode(n);
            await waitHypertreeIdle(ht);
            await settleRenderedLayout(parent, ht, focusId, 2);
            flushView();
        }
        syncGraphEdges();
    };
    const reloadFocusA = async (fid) => {
        currentFocus = fid;
        const proj = projectCodeFocus(graph, fid);
        loadedVertexSet = new Set(proj.vertexIds);
        edgeProjectionMode = 'focus-hop';
        const t0 = performance.now();
        await swapModel(makeModelHop(fid));
        await settleRenderedLayout(parent, ht, fid, 2);
        return stepResult('a', performance.now() - t0, ht, parent, fid);
    };
    const runGotoOnly = async (graphId) => {
        const n = nodeByGraphId(graphId);
        if (!n)
            return false;
        ht.api.clearSelection();
        await ht.api.gotoNode(n);
        await waitHypertreeIdle(ht);
        flushView();
        return true;
    };
    const applySemanticsAndSync = (graphId) => {
        currentFocus = graphId;
        applyFocusSemantics(ht, graph, graphId);
        flushView();
        syncGraphEdges();
        requestAnimationFrame(() => syncGraphEdges());
    };
    const gotoPureB = async (graphId) => {
        edgeProjectionMode = 'focus-hop';
        const t0 = performance.now();
        const n = nodeByGraphId(graphId);
        if (!n) {
            await reloadFocusA(graphId);
            return { ...stepResult('a-fallback', performance.now() - t0, ht, parent, graphId), mechanism: 'a-fallback' };
        }
        if (graphId === currentFocus) {
            return stepResult('b-goto', 0, ht, parent, graphId, { gotoSettleMs: 0 });
        }
        await runGotoOnly(graphId);
        applySemanticsAndSync(graphId);
        const gotoT0 = performance.now();
        await settleRenderedLayout(parent, ht, graphId, 1);
        const gotoSettleMs = performance.now() - gotoT0;
        return stepResult('b-goto', performance.now() - t0, ht, parent, graphId, { gotoSettleMs });
    };
    const gotoHybridAb = async (graphId) => {
        edgeProjectionMode = 'focus-hop';
        const t0 = performance.now();
        const n = nodeByGraphId(graphId);
        if (!n) {
            await reloadFocusA(graphId);
            return { ...stepResult('a-fallback', performance.now() - t0, ht, parent, graphId), mechanism: 'a-fallback' };
        }
        if (graphId === currentFocus) {
            return stepResult('b-goto', 0, ht, parent, graphId, { gotoSettleMs: 0 });
        }
        await runGotoOnly(graphId);
        currentFocus = graphId;
        await swapModel(makeModelHop(graphId));
        await settleRenderedLayout(parent, ht, graphId, 2);
        return stepResult('b-rebuild', performance.now() - t0, ht, parent, graphId);
    };
    const finishCenteringCheck = async (graphId, t0, gotoSettleMs) => {
        let dist = await measureCenter(graphId);
        if (dist !== null && dist > RENDERED_CENTER_THRESHOLD) {
            const retryT0 = performance.now();
            ht.api.clearSelection();
            await runGotoOnly(graphId);
            applySemanticsAndSync(graphId);
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
            gotoSettleMs = performance.now() - retryT0;
            dist = await measureCenter(graphId);
        }
        if (dist !== null && dist > RENDERED_CENTER_THRESHOLD) {
            await reloadPersistentModel(SESSION_TREE_ROOT, 'centering-failure-after-retry', true);
            const recenterT0 = performance.now();
            await runGotoOnly(graphId);
            applySemanticsAndSync(graphId);
            await settleRenderedLayout(parent, ht, graphId, 2);
            gotoSettleMs = performance.now() - recenterT0;
            return stepResult('c-rebuild', performance.now() - t0, ht, parent, graphId, {
                rebuildReason: 'centering-failure-after-retry',
                gotoSettleMs,
            });
        }
        return stepResult('c-goto', performance.now() - t0, ht, parent, graphId, { gotoSettleMs });
    };
    const gotoPersistentC = async (graphId) => {
        const t0 = performance.now();
        const requiredRoot = canonicalSpanningTreeRoot(graph, graphId);
        if (!isPersistentModelLoaded(requiredRoot)) {
            const outsideComponent = (edgeProjectionMode === 'persistent' && persistent.treeRootId !== requiredRoot)
                || !loadedVertexSet.has(graphId);
            const reason = outsideComponent ? 'target-outside-component' : 'initial-persistent-load';
            const countRebuild = outsideComponent;
            console.info('[spike2 mode C] load', reason, 'treeRoot=', requiredRoot, 'target=', graphId);
            await reloadPersistentModel(requiredRoot, reason, countRebuild);
            if (outsideComponent) {
                const gotoT0 = performance.now();
                if (!(await runGotoOnly(graphId))) {
                    return stepResult('c-fallback', performance.now() - t0, ht, parent, graphId, {
                        rebuildReason: 'goto-failed-after-outside-component-rebuild',
                    });
                }
                applySemanticsAndSync(graphId);
                await settleRenderedLayout(parent, ht, graphId, 2);
                const gotoSettleMs = performance.now() - gotoT0;
                return stepResult('c-rebuild', performance.now() - t0, ht, parent, graphId, {
                    rebuildReason: 'target-outside-component',
                    gotoSettleMs,
                });
            }
        }
        else {
            await ensurePersistentLoaded(requiredRoot);
        }
        const n = nodeByGraphId(graphId);
        if (!n) {
            return stepResult('c-fallback', performance.now() - t0, ht, parent, graphId, {
                rebuildReason: 'node-missing-in-persistent-data',
            });
        }
        if (graphId === currentFocus) {
            const gotoT0 = performance.now();
            await runGotoOnly(graphId);
            applySemanticsAndSync(graphId);
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
            return finishCenteringCheck(graphId, t0, performance.now() - gotoT0);
        }
        const gotoT0 = performance.now();
        if (!(await runGotoOnly(graphId))) {
            return stepResult('c-fallback', performance.now() - t0, ht, parent, graphId, {
                rebuildReason: 'goto-failed',
            });
        }
        applySemanticsAndSync(graphId);
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const gotoSettleMs = performance.now() - gotoT0;
        return finishCenteringCheck(graphId, t0, gotoSettleMs);
    };
    const setNodeClickHandler = (h) => { nodeClickHandler = h; };
    return {
        ht,
        graph,
        parent,
        getInitialMountMs: () => initialMountMs,
        getFocusId: () => currentFocus,
        getPersistent: () => persistent,
        getRebuildCount: () => rebuildCount,
        layer,
        reloadFocusA,
        gotoPureB,
        gotoHybridAb,
        gotoPersistentC,
        ensurePersistentLoaded,
        resetModeCForCompare,
        nodeByGraphId,
        syncGraphEdges,
        setNodeClickHandler,
    };
}
