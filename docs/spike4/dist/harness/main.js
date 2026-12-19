import * as hyt from 'd3-hypertree';
import { loadSpringContextGraph } from '../lib/load-java-graph.js';
import { initUxApp } from '../lib/ux-app.js';
import { ClassSearchIndex, simpleNameOf } from '../lib/search-index.js';
import { closeSearchDropdown, resolveSearchJumpTarget } from '../lib/search-jump.js';
import { FocusHistory } from '../lib/history.js';
import { buildFocusNeighborhood } from '../lib/neighborhood.js';
import { countMissingNeighborsInView, centerGraphId, isCaptionVisible, isNodeDiskVisible, nodeCircleForGraphId, labeledGraphIdsFromDom, directNeighborIds, } from '../lib/focus-semantics.js';
import { navigationChainFromRoot, treePathToward, } from '../graph/persistent-spanning-projection.js';
function parseEdges(v) {
    if (v === 'focus' || v === 'tree' || v === 'none' || v === 'all')
        return v;
    return 'focus';
}
function parseHubs(v) {
    if (v === 'hide' || v === 'hide-plus' || v === 'show')
        return v;
    return 'hide';
}
function parseLabels(v) {
    if (v === 'default' || v === 'off' || v === 'priority')
        return v;
    return 'priority';
}
function parseNodes(v) {
    if (v === 'culled')
        return 'culled';
    return 'all';
}
const params = new URLSearchParams(location.search);
const diagnostics = {
    edges: parseEdges(params.get('edges')),
    nodes: parseNodes(params.get('nodes')),
    labels: parseLabels(params.get('labels')),
};
const hubsMode = parseHubs(params.get('hubs'));
let lastMechanism = null;
let lastSample = null;
let app = null;
let searchIndex = null;
let focusHistory = null;
let navigatingHistory = false;
let navigateToChain = Promise.resolve();
const awaitNavIdle = () => navigateToChain;
const treeParent = document.getElementById('tree');
function syncUrl() {
    if (!app)
        return;
    const q = new URLSearchParams({
        mode: 'code',
        edges: app.bundle.getDiagnostics().edges,
        hubs: app.bundle.getHubsMode(),
        labels: app.bundle.getDiagnostics().labels,
        nodes: app.bundle.getDiagnostics().nodes,
    });
    historyReplace(q);
}
function historyReplace(q) {
    const url = `${location.pathname}?${q}`;
    window.history.replaceState(null, '', url);
}
function shortFocus(fqcn) {
    return simpleNameOf(fqcn);
}
function refreshIndicators() {
    if (!app)
        return;
    const miss = countMissingNeighborsInView(app.fullGraph, app.bundle.getFocusId(), treeParent, app.bundle.index);
    const el = document.getElementById('live-indicators');
    if (el) {
        el.innerHTML = [
            `Фокус: <strong>${shortFocus(app.bundle.getFocusId())}</strong>`,
            `механизм: <strong>${lastMechanism ?? '—'}</strong>`,
            `rebuildCount: <strong>${app.bundle.getRebuildCount()}</strong>`,
            miss > 0 ? `+<strong>${miss}</strong> не показано` : '',
        ].filter(Boolean).join(' · ');
    }
    window.spike4Results = {
        ...(window.spike4Results || {}),
        focusId: app.bundle.getFocusId(),
        centerGraphId: centerGraphId(app.bundle.ht),
        rebuildCount: app.bundle.getRebuildCount(),
        lastMechanism,
        missingNeighbors: miss,
        mountedVertexCount: app.bundle.getMountGraph().vertices.length,
        hubsMode: app.bundle.getHubsMode(),
        diagnostics: app.bundle.getDiagnostics(),
        mount: app.mountMetrics(),
        lastStep: lastSample,
    };
}
function renderNeighborhood() {
    if (!app)
        return;
    const mounted = app.getMountedSet();
    const hood = buildFocusNeighborhood(app.fullGraph, app.bundle.getFocusId(), app.bundle.getHubsMode(), mounted);
    const summary = document.getElementById('focus-summary');
    if (summary) {
        summary.textContent = app.bundle.getFocusId();
    }
    const renderList = (id, rows) => {
        const ul = document.getElementById(id);
        if (!ul)
            return;
        ul.innerHTML = '';
        for (const r of rows) {
            const li = document.createElement('li');
            if (r.hiddenHub)
                li.className = 'hidden-hub';
            if (!r.mounted && !r.hiddenHub)
                li.className = 'disconnected';
            const prefix = r.direction === 'caller' ? '← ' : r.direction === 'callee' ? '→ ' : '↔ ';
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.textContent = `${prefix}${r.simpleName} — ${r.fqcn}`;
            btn.disabled = !r.mounted;
            btn.dataset.fqcn = r.fqcn;
            btn.addEventListener('click', () => void navigateTo(r.fqcn, true));
            li.appendChild(btn);
            ul.appendChild(li);
        }
    };
    renderList('list-callers', hood.callers);
    renderList('list-callees', hood.callees);
    renderList('list-both', hood.both);
    renderList('list-hidden-hubs', hood.hiddenHubs);
}
async function navigateToImpl(id, recordHistory = true) {
    if (!app || !focusHistory)
        throw new Error('app not ready');
    void app.bundle.getRebuildCount();
    const sample = await app.bundle.gotoPersistentC(id);
    lastMechanism = sample.mechanism;
    lastSample = {
        targetId: id,
        mechanism: sample.mechanism,
        ms: sample.ms,
        gotoSettleMs: sample.gotoSettleMs ?? null,
        renderedCenterDistance: sample.renderedCenterDistance,
        missingNeighbors: countMissingNeighborsInView(app.fullGraph, id, treeParent, app.bundle.index),
        rebuildCount: app.bundle.getRebuildCount(),
    };
    if (recordHistory && !navigatingHistory && sample.mechanism !== 'c-fallback') {
        focusHistory.push(id);
    }
    updateHistoryButtons();
    refreshIndicators();
    renderNeighborhood();
    return lastSample;
}
function navigateTo(id, recordHistory = true) {
    const run = () => navigateToImpl(id, recordHistory);
    const next = navigateToChain.then(run, run);
    navigateToChain = next.catch(() => { });
    return next;
}
function updateHistoryButtons() {
    const b = document.getElementById('btn-back');
    const f = document.getElementById('btn-forward');
    if (b)
        b.disabled = !focusHistory?.canBack();
    if (f)
        f.disabled = !focusHistory?.canForward();
}
function wireSearch() {
    const input = document.getElementById('search');
    const dropdown = document.getElementById('search-dropdown');
    if (!input || !dropdown || !app || !searchIndex)
        return;
    const showDropdown = (open) => {
        dropdown.classList.toggle('open', open);
    };
    const renderHits = () => {
        const q = input.value;
        const mounted = app.getMountedSet();
        const hits = searchIndex.searchWithStatus(q, app.bundle.getHubsMode(), mounted, app.bundle.getDisconnectedAfterFilter());
        dropdown.innerHTML = '';
        if (!hits.length) {
            showDropdown(!!q.trim());
            return;
        }
        for (const h of hits) {
            const btn = document.createElement('button');
            const statusLabel = h.status === 'mounted' ? ''
                : h.status === 'hidden-hub' ? ' [скрытый хаб]'
                    : ' [вне смонтированного компонента]';
            btn.innerHTML = `<strong>${h.simpleName}</strong> <span class="status">${h.fqcn}${statusLabel}</span>`;
            btn.addEventListener('click', () => {
                closeSearchDropdown();
                void onPickSearch(h.fqcn, h.status);
            });
            dropdown.appendChild(btn);
        }
        showDropdown(true);
    };
    input.addEventListener('input', () => renderHits());
    input.addEventListener('focus', () => { if (input.value.trim())
        renderHits(); });
    input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
            ev.preventDefault();
            closeSearchDropdown();
            const q = input.value.trim();
            if (!q)
                return;
            void jumpToQuery(q);
        }
        if (ev.key === 'Escape')
            showDropdown(false);
    });
    document.addEventListener('click', (ev) => {
        if (!dropdown.contains(ev.target) && ev.target !== input)
            showDropdown(false);
    });
}
async function jumpToQuery(query) {
    if (!app || !searchIndex)
        return;
    closeSearchDropdown();
    const hit = resolveSearchJumpTarget(searchIndex, query, app.bundle.getHubsMode(), app.getMountedSet(), app.bundle.getDisconnectedAfterFilter());
    if (!hit)
        return;
    await onPickSearch(hit.fqcn, hit.status);
}
async function onPickSearch(fqcn, status) {
    if (!app)
        return;
    if (status === 'mounted') {
        await navigateTo(fqcn, true);
        return;
    }
    if (status === 'hidden-hub') {
        const ok = confirm(`${fqcn} скрыт фильтром хабов (H4). Переключить hubs=show и перейти?`);
        if (!ok)
            return;
        await app.bundle.setHubsMode('show');
        syncChromeSelects();
        syncUrl();
        await navigateTo(fqcn, true);
        return;
    }
    alert(`${fqcn} не входит в смонтированную слабую компоненту при текущем фильтре хабов.`);
}
function syncChromeSelects() {
    if (!app)
        return;
    const d = app.bundle.getDiagnostics();
    const selE = document.getElementById('sel-edges');
    const selH = document.getElementById('sel-hubs');
    const selL = document.getElementById('sel-labels');
    const selN = document.getElementById('sel-nodes');
    if (selE)
        selE.value = d.edges;
    if (selH)
        selH.value = app.bundle.getHubsMode();
    if (selL)
        selL.value = d.labels;
    if (selN)
        selN.value = d.nodes;
}
function wireControls() {
    document.getElementById('btn-back')?.addEventListener('click', async () => {
        if (!focusHistory || !app)
            return;
        const id = focusHistory.backStep();
        if (!id)
            return;
        updateHistoryButtons();
        navigatingHistory = true;
        try {
            await navigateTo(id, false);
        }
        finally {
            navigatingHistory = false;
            updateHistoryButtons();
        }
    });
    document.getElementById('btn-forward')?.addEventListener('click', async () => {
        if (!focusHistory || !app)
            return;
        const id = focusHistory.forwardStep();
        if (!id)
            return;
        updateHistoryButtons();
        navigatingHistory = true;
        try {
            await navigateTo(id, false);
        }
        finally {
            navigatingHistory = false;
            updateHistoryButtons();
        }
    });
    const onDiag = async () => {
        if (!app)
            return;
        const edges = document.getElementById('sel-edges').value;
        const labels = document.getElementById('sel-labels').value;
        const nodes = document.getElementById('sel-nodes').value;
        await app.bundle.setDiagnostics({ edges, labels, nodes });
        app.bundle.syncGraphEdges();
        syncUrl();
        refreshIndicators();
        renderNeighborhood();
    };
    document.getElementById('sel-edges')?.addEventListener('change', () => void onDiag());
    document.getElementById('sel-labels')?.addEventListener('change', () => void onDiag());
    document.getElementById('sel-nodes')?.addEventListener('change', () => void onDiag());
    document.getElementById('sel-hubs')?.addEventListener('change', async () => {
        if (!app)
            return;
        await awaitNavIdle();
        const mode = document.getElementById('sel-hubs').value;
        await app.bundle.setHubsMode(mode);
        syncUrl();
        refreshIndicators();
        renderNeighborhood();
    });
}
function labeledDirectNeighborCount() {
    if (!app)
        return 0;
    const focus = app.bundle.getFocusId();
    const labeled = labeledGraphIdsFromDom(treeParent, app.bundle.index);
    let n = 0;
    for (const id of directNeighborIds(app.fullGraph, focus)) {
        if (app.bundle.isClassMounted(id) && labeled.has(id))
            n++;
    }
    return n;
}
function renderedDiskDiameterPx(graphId) {
    if (!app)
        return null;
    const svg = treeParent.querySelector('svg');
    if (!svg)
        return null;
    const c = nodeCircleForGraphId(svg, app.bundle.index, graphId);
    if (!c)
        return null;
    const b = c.getBoundingClientRect();
    return Math.min(b.width, b.height);
}
function findPeripheralNeighborTarget(minTreeDepth = 3, maxDiskPx = 2) {
    if (!app)
        return null;
    const focus = app.bundle.getFocusId();
    const depth = app.bundle.getPersistent().depth;
    const hood = buildFocusNeighborhood(app.fullGraph, focus, app.bundle.getHubsMode(), app.getMountedSet());
    const candidates = [...hood.callers, ...hood.callees, ...hood.both]
        .filter(r => r.mounted && (depth.get(r.fqcn) ?? 0) >= minTreeDepth);
    let bestUnder = null;
    let bestAny = null;
    for (const r of candidates) {
        const d = renderedDiskDiameterPx(r.fqcn);
        if (d == null || d <= 0)
            continue;
        if (d < maxDiskPx && (!bestUnder || d < bestUnder.d))
            bestUnder = { fqcn: r.fqcn, d };
        if (!bestAny || d < bestAny.d)
            bestAny = { fqcn: r.fqcn, d };
    }
    let pick = bestUnder ?? bestAny;
    if (!pick) {
        const p = app.bundle.getPersistent();
        const chain = navigationChainFromRoot(p.parentMap, p.treeRootId, p.depth, 10);
        for (const fqcn of chain.slice(minTreeDepth)) {
            if (!app.bundle.isClassMounted(fqcn))
                continue;
            const d = renderedDiskDiameterPx(fqcn);
            if (d == null || d <= 0)
                continue;
            if (d < maxDiskPx && (!bestUnder || d < bestUnder.d))
                bestUnder = { fqcn, d };
            if (!bestAny || d < bestAny.d)
                bestAny = { fqcn, d };
        }
        pick = bestUnder ?? bestAny;
    }
    if (!pick)
        return null;
    return {
        fqcn: pick.fqcn,
        diskDiameterPx: pick.d,
        underThreshold: pick.d < maxDiskPx,
    };
}
function findPeripheralNeighborUnder2px(minTreeDepth = 3) {
    return findPeripheralNeighborTarget(minTreeDepth, 2)?.fqcn ?? null;
}
function resolveSearchQueryToFqcn(query) {
    if (!app || !searchIndex)
        return null;
    const hit = resolveSearchJumpTarget(searchIndex, query, app.bundle.getHubsMode(), app.getMountedSet(), app.bundle.getDisconnectedAfterFilter(), 1);
    if (!hit || hit.status !== 'mounted')
        return null;
    return hit.fqcn;
}
function hiddenHubsConnectedCount() {
    if (!app)
        return 0;
    return buildFocusNeighborhood(app.fullGraph, app.bundle.getFocusId(), app.bundle.getHubsMode(), app.getMountedSet()).hiddenHubs.length;
}
async function main() {
    if (params.get('mode') !== 'code') {
        document.body.setAttribute('data-spike4-error', '1');
        window.spike4Results = { error: 'use ?mode=code' };
        return;
    }
    const { graph, meta } = await loadSpringContextGraph();
    searchIndex = new ClassSearchIndex(graph);
    app = await initUxApp(hyt, treeParent, graph, meta, diagnostics, hubsMode);
    focusHistory = new FocusHistory(meta.sessionTreeRoot);
    app.bundle.setNodeClickHandler(async (id) => {
        if (id !== app.bundle.getFocusId())
            await navigateTo(id, true);
    });
    syncChromeSelects();
    wireControls();
    wireSearch();
    refreshIndicators();
    renderNeighborhood();
    updateHistoryButtons();
    window.spike4 = {
        getFocusId: () => app.bundle.getFocusId(),
        getCenterGraphId: () => centerGraphId(app.bundle.ht),
        getRebuildCount: () => app.bundle.getRebuildCount(),
        getLastMechanism: () => lastMechanism,
        getHubsMode: () => app.bundle.getHubsMode(),
        getMountedVertexCount: () => app.bundle.getMountGraph().vertices.length,
        getDiagnostics: () => {
            const d = app.bundle.getDiagnostics();
            return { edges: d.edges, hubs: app.bundle.getHubsMode(), labels: d.labels, nodes: d.nodes };
        },
        getMissingNeighbors: () => window.spike4Results?.missingNeighbors ?? 0,
        mountMetrics: () => app.mountMetrics(),
        navigate: (id) => navigateTo(id, true),
        searchJump: async (fqcnOrQuery) => {
            let id = fqcnOrQuery;
            if (!app.bundle.isClassMounted(id)) {
                const resolved = resolveSearchQueryToFqcn(fqcnOrQuery);
                if (!resolved)
                    return { error: 'not-mounted' };
                id = resolved;
            }
            return navigateTo(id, true);
        },
        setHubs: (mode) => app.bundle.setHubsMode(mode),
        buildNavigationChain: (maxDepth) => {
            const p = app.bundle.getPersistent();
            return navigationChainFromRoot(p.parentMap, p.treeRootId, p.depth, maxDepth);
        },
        treePathToward: (from, to) => treePathToward(app.bundle.getPersistent().parentMap, from, to),
        isTargetVisible: (graphId) => isCaptionVisible(treeParent, app.bundle.index, graphId)
            || isNodeDiskVisible(treeParent, app.bundle.index, graphId),
        captionForGraphId: (graphId) => {
            const n = app.bundle.nodeByGraphId(graphId);
            return n?.precalc?.label ?? null;
        },
        diskClickTarget: (graphId) => {
            const svg = treeParent.querySelector('svg');
            if (!svg)
                return null;
            const c = nodeCircleForGraphId(svg, app.bundle.index, graphId);
            if (!c)
                return null;
            const b = c.getBoundingClientRect();
            return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
        },
        isCaptionVisible: (graphId) => isCaptionVisible(treeParent, app.bundle.index, graphId),
        labeledDirectNeighbors: () => labeledDirectNeighborCount(),
        hiddenHubsConnectedCount: () => hiddenHubsConnectedCount(),
        historyBack: async () => {
            const id = focusHistory.backStep();
            if (!id)
                return null;
            navigatingHistory = true;
            try {
                return await navigateTo(id, false);
            }
            finally {
                navigatingHistory = false;
                updateHistoryButtons();
            }
        },
        historyForward: async () => {
            const id = focusHistory.forwardStep();
            if (!id)
                return null;
            navigatingHistory = true;
            try {
                return await navigateTo(id, false);
            }
            finally {
                navigatingHistory = false;
                updateHistoryButtons();
            }
        },
        getNeighborhood: () => buildFocusNeighborhood(app.fullGraph, app.bundle.getFocusId(), app.bundle.getHubsMode(), app.getMountedSet()),
        canHistoryBack: () => focusHistory?.canBack() ?? false,
        canHistoryForward: () => focusHistory?.canForward() ?? false,
        peekHistoryBackTarget: () => focusHistory?.peekBackTarget() ?? null,
        resolveSearchQuery: (query) => resolveSearchQueryToFqcn(query),
        findPeripheralNeighborUnder2px: (minTreeDepth = 3) => findPeripheralNeighborUnder2px(minTreeDepth),
        findPeripheralNeighborTarget: (minTreeDepth = 3, maxDiskPx = 2) => findPeripheralNeighborTarget(minTreeDepth, maxDiskPx),
        renderedDiskDiameterPx: (graphId) => renderedDiskDiameterPx(graphId),
    };
    document.body.setAttribute('data-spike4-done', '1');
}
window.spike4Ready = main().catch(e => {
    document.body.setAttribute('data-spike4-error', '1');
    window.spike4Results = { error: String(e?.message || e) };
    throw e;
});
