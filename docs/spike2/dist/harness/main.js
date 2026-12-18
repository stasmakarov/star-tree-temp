import * as hyt from 'd3-hypertree';
import { initCodeApp } from '../lib/code-app.js';
function parseNav(p) {
    const v = p.get('nav');
    if (v === 'a' || v === 'ab' || v === 'b' || v === 'c')
        return v;
    return 'b';
}
const params = new URLSearchParams(location.search);
const mode = params.get('mode');
const nav = parseNav(params);
const autorun = params.get('compare') === '1' || params.get('autorun') === 'compare';
function syncChrome(app) {
    const focusSel = document.getElementById('focus');
    if (focusSel && focusSel.value !== app.state.focusId)
        focusSel.value = app.state.focusId;
    const ran = document.getElementById('mode-ran');
    if (ran)
        ran.textContent = app.state.lastMechanism || '—';
    const miss = document.getElementById('missing-hint');
    if (miss) {
        const n = app.state.missingNeighbors;
        miss.textContent = (app.state.navMode === 'b' && n > 0) ? `+${n} не показано` : '';
    }
    window.spike2Results = {
        vertexCount: app.graph.vertices.length,
        edgeCount: app.graph.edges.length,
        focusId: app.state.focusId,
        navMode: app.state.navMode,
        lastMechanism: app.state.lastMechanism,
        missingNeighbors: app.state.missingNeighbors,
        centerGraphId: app.getCenterGraphId(),
        history: app.state.history,
        compare: app.compare,
        sample: app.measureView(),
    };
    const out = document.getElementById('out');
    if (out)
        out.textContent = JSON.stringify(window.spike2Results, null, 2);
}
async function main() {
    if (mode !== 'code') {
        document.body.setAttribute('data-spike2-error', '1');
        window.spike2Results = { error: 'use ?mode=code' };
        return;
    }
    const parent = document.getElementById('tree');
    if (!parent)
        throw new Error('#tree missing');
    try {
        const app = await initCodeApp(hyt, {
            parent,
            autorunCompare: autorun,
            startLayout: nav === 'c' && !autorun ? 'persistent' : 'hop',
        });
        app.state.navMode = nav;
        const navSel = document.getElementById('nav-mode');
        if (navSel) {
            navSel.value = nav;
            navSel.onchange = async () => {
                app.state.navMode = navSel.value;
                if (app.state.navMode === 'c') {
                    await app.bundle.ensurePersistentLoaded();
                    app.state.lastMechanism = 'c-goto';
                }
                app.refreshMissing(app.state.focusId);
                syncChrome(app);
            };
        }
        const focusSel = document.getElementById('focus');
        if (focusSel) {
            for (const v of app.graph.vertices.sort((a, b) => a.label.localeCompare(b.label))) {
                const o = document.createElement('option');
                o.value = v.id;
                o.textContent = v.label;
                focusSel.appendChild(o);
            }
            focusSel.value = app.state.focusId;
            focusSel.onchange = async () => {
                await app.navigate(focusSel.value);
                syncChrome(app);
            };
        }
        const backBtn = document.getElementById('back');
        backBtn?.addEventListener('click', async () => {
            await app.back();
            syncChrome(app);
        });
        const navigateWrap = async (id) => {
            const r = await app.navigate(id);
            syncChrome(app);
            return r;
        };
        const backWrap = async () => {
            const r = await app.back();
            syncChrome(app);
            return r;
        };
        window.spike2 = {
            getFocusId: () => app.state.focusId,
            getLastMechanism: () => app.state.lastMechanism,
            getCenterGraphId: () => app.getCenterGraphId(),
            getMissingNeighbors: () => app.state.missingNeighbors,
            measureRenderedFocus: (id) => app.measureRenderedFocus(id ?? app.state.focusId),
            getContextSnapshot: () => app.getContextSnapshot(),
            navigate: navigateWrap,
            back: backWrap,
        };
        app.bundle.setNodeClickHandler(async (id) => {
            if (id !== app.state.focusId)
                await navigateWrap(id);
        });
        syncChrome(app);
        document.body.setAttribute('data-spike2-done', '1');
    }
    catch (e) {
        document.body.setAttribute('data-spike2-error', '1');
        window.spike2Results = { error: String(e?.message || e) };
        throw e;
    }
}
window.spike2Ready = main();
