import * as hyt from 'd3-hypertree'
import { initCodeApp, type NavigateResult } from '../lib/code-app.js'
import type { NavMode } from '../lib/focus-semantics.js'
import { treePathToward } from '../graph/persistent-spanning-projection.js'
import { isCaptionVisible, isNodeDiskVisible, nodeCircleForGraphId } from '../lib/focus-semantics.js'

declare global {
    interface Window {
        spike2Ready: Promise<void>
        spike2Results: Record<string, unknown>
        spike2: {
            getFocusId: () => string
            getLastMechanism: () => string | null
            getCenterGraphId: () => string | null
            getMissingNeighbors: () => number
            measureRenderedFocus: (id?: string) => import('../lib/focus-semantics.js').RenderedFocusCheck
            getContextSnapshot: () => ReturnType<Awaited<ReturnType<typeof initCodeApp>>['getContextSnapshot']>
            navigate: (id: string) => Promise<NavigateResult | null>
            back: () => Promise<NavigateResult | null>
            treePathToward: (from: string, to: string) => string[]
            isTargetVisible: (graphId: string) => boolean
            captionForGraphId: (graphId: string) => string | null
            diskClickTarget: (graphId: string) => { x: number, y: number } | null
            isCaptionVisible: (graphId: string) => boolean
        }
    }
}

function parseNav(p: URLSearchParams): NavMode {
    const v = p.get('nav')
    if (v === 'a' || v === 'ab' || v === 'b' || v === 'c') return v
    return 'b'
}

const params = new URLSearchParams(location.search)
const mode = params.get('mode')
const nav = parseNav(params)
const autorun = params.get('compare') === '1' || params.get('autorun') === 'compare'

function syncChrome(app: Awaited<ReturnType<typeof initCodeApp>>) {
    const focusSel = document.getElementById('focus') as HTMLSelectElement | null
    if (focusSel && focusSel.value !== app.state.focusId) focusSel.value = app.state.focusId

    const ran = document.getElementById('mode-ran')
    if (ran) ran.textContent = app.state.lastMechanism || '—'

    const miss = document.getElementById('missing-hint')
    if (miss) {
        const n = app.state.missingNeighbors
        miss.textContent = ((app.state.navMode === 'b' || app.state.navMode === 'c') && n > 0) ? `+${n} не показано` : ''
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
        modeCMountMs: app.initialMountMs(),
        sample: app.measureView(),
    }
    const out = document.getElementById('out')
    if (out) out.textContent = JSON.stringify(window.spike2Results, null, 2)
}

async function main() {
    if (mode !== 'code') {
        document.body.setAttribute('data-spike2-error', '1')
        window.spike2Results = { error: 'use ?mode=code' }
        return
    }

    const treeParent = document.getElementById('tree')
    if (!treeParent) throw new Error('#tree missing')
    const parent = treeParent

    try {
        const app = await initCodeApp(hyt, {
            parent,
            autorunCompare: autorun,
            startLayout: nav === 'c' && !autorun ? 'persistent' : 'hop',
        })
        if (!autorun) app.state.navMode = nav

        const navSel = document.getElementById('nav-mode') as HTMLSelectElement | null
        if (navSel) {
            navSel.value = app.state.navMode
            navSel.onchange = async () => {
                await app.switchNavMode(navSel.value as NavMode)
                syncChrome(app)
            }
        }

        const focusSel = document.getElementById('focus') as HTMLSelectElement | null
        if (focusSel) {
            for (const v of app.graph.vertices.sort((a, b) => a.label.localeCompare(b.label))) {
                const o = document.createElement('option')
                o.value = v.id
                o.textContent = v.label
                focusSel.appendChild(o)
            }
            focusSel.value = app.state.focusId
            focusSel.onchange = async () => {
                await app.navigate(focusSel.value)
                syncChrome(app)
            }
        }

        const backBtn = document.getElementById('back')
        backBtn?.addEventListener('click', async () => {
            await app.back()
            syncChrome(app)
        })

        let lastGotoSettleMs: number | null = null
        const navigateWrap = async (id: string) => {
            const r = await app.navigate(id)
            if (r?.gotoSettleMs != null) lastGotoSettleMs = r.gotoSettleMs
            syncChrome(app)
            if (lastGotoSettleMs != null) {
                (window.spike2Results as Record<string, unknown>).lastGotoSettleMs = lastGotoSettleMs
            }
            return r
        }
        const backWrap = async () => {
            const r = await app.back()
            syncChrome(app)
            return r
        }

        window.spike2 = {
            getFocusId: () => app.state.focusId,
            getLastMechanism: () => app.state.lastMechanism,
            getCenterGraphId: () => app.getCenterGraphId(),
            getMissingNeighbors: () => app.state.missingNeighbors,
            measureRenderedFocus: (id?: string) => app.measureRenderedFocus(id ?? app.state.focusId),
            getContextSnapshot: () => app.getContextSnapshot(),
            navigate: navigateWrap,
            back: backWrap,
            treePathToward: (from: string, to: string) =>
                treePathToward(app.bundle.getPersistent().parentMap, from, to),
            isTargetVisible: (graphId: string) =>
                isCaptionVisible(parent, app.bundle.ht, graphId) || isNodeDiskVisible(parent, app.bundle.ht, graphId),
            captionForGraphId: (graphId: string) => {
                const n = app.bundle.nodeByGraphId(graphId)
                return (n?.precalc?.label as string | undefined) ?? null
            },
            diskClickTarget: (graphId: string) => {
                const svg = parent.querySelector('svg') as SVGSVGElement | null
                if (!svg) return null
                const c = nodeCircleForGraphId(svg, app.bundle.ht, graphId)
                if (!c) return null
                const b = c.getBoundingClientRect()
                return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
            },
            isCaptionVisible: (graphId: string) => isCaptionVisible(parent, app.bundle.ht, graphId),
        }

        app.bundle.setNodeClickHandler(async (id) => {
            if (id !== app.state.focusId) await navigateWrap(id)
        })

        syncChrome(app)
        document.body.setAttribute('data-spike2-done', '1')
    } catch (e: any) {
        document.body.setAttribute('data-spike2-error', '1')
        window.spike2Results = { error: String(e?.message || e) }
        throw e
    }
}

window.spike2Ready = main()