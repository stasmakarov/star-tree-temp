import * as hyt from 'd3-hypertree'
import { initCodeApp } from '../lib/code-app.js'

declare global {
    interface Window {
        spike2Ready: Promise<void>
        spike2Results: Record<string, unknown>
    }
}

const params = new URLSearchParams(location.search)
const mode = params.get('mode')
const nav = params.get('nav') === 'a' ? 'a' : 'b'
const autorun = params.get('compare') === '1' || params.get('autorun') === 'compare'

async function main() {
    if (mode !== 'code') {
        document.body.setAttribute('data-spike2-error', '1')
        window.spike2Results = { error: 'use ?mode=code' }
        return
    }

    const parent = document.getElementById('tree')
    if (!parent) throw new Error('#tree missing')

    try {
        const app = await initCodeApp(hyt, { parent, autorunCompare: autorun })
        app.state.navMode = nav

        const sel = document.getElementById('nav-mode') as HTMLSelectElement | null
        if (sel) {
            sel.value = nav
            sel.onchange = () => { app.state.navMode = sel.value === 'a' ? 'a' : 'b' }
        }
        const backBtn = document.getElementById('back')
        backBtn?.addEventListener('click', () => app.back())
        const focusSel = document.getElementById('focus') as HTMLSelectElement | null
        if (focusSel) {
            for (const v of app.graph.vertices.sort((a, b) => a.label.localeCompare(b.label))) {
                const o = document.createElement('option')
                o.value = v.id
                o.textContent = v.label
                focusSel.appendChild(o)
            }
            focusSel.value = app.state.focusId
            focusSel.onchange = () => app.navigate(focusSel.value)
        }

        window.spike2Results = {
            vertexCount: app.graph.vertices.length,
            edgeCount: app.graph.edges.length,
            startFocus: app.state.focusId,
            navMode: nav,
            compare: app.compare,
            sample: app.measureView(),
        }
        document.body.setAttribute('data-spike2-done', '1')
        const out = document.getElementById('out')
        if (out) out.textContent = JSON.stringify(window.spike2Results, null, 2)
    } catch (e: any) {
        document.body.setAttribute('data-spike2-error', '1')
        window.spike2Results = { error: String(e?.message || e) }
        throw e
    }
}

window.spike2Ready = main()