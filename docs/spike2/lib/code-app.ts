import type { Graph } from '../graph/types.js'
import { createCodeHypertree, type CodeHypertreeBundle } from './code-hypertree.js'
import { COMPARE_SEQUENCE, loadJavaGraph } from './load-java-graph.js'
import { measureView, runCompareSequence } from './nav-compare.js'

export interface CodeAppOptions {
    parent: HTMLElement
    graph?: Graph
    startFocus?: string
    autorunCompare?: boolean
}

export interface CodeAppState {
    bundle: CodeHypertreeBundle
    focusId: string
    history: string[]
    navMode: 'a' | 'b'
}

function graphIdFromNode(n: any): string | null {
    const d = n?.data || {}
    return (d.data && d.data.graphId) || d.name || null
}

export async function initCodeApp(hyt: typeof import('d3-hypertree'), opts: CodeAppOptions) {
    const graph = opts.graph ?? await loadJavaGraph()
    const start = opts.startFocus || 'org.apache.commons.lang3.builder.ToStringBuilder'
    const bundle = await createCodeHypertree(hyt, opts.parent, graph, start)
    // handler wired after navigate exists
    const state: CodeAppState = {
        bundle,
        focusId: start,
        history: [start],
        navMode: 'b',
    }

    const navigate = async (id: string, pushHistory = true) => {
        if (!graph.vertices.some(v => v.id === id)) return
        const prev = state.focusId
        if (state.navMode === 'a') {
            await bundle.reloadFocusA(id)
        } else {
            const r = await bundle.gotoFocusB(id)
            if (r.mode === 'a-fallback') await bundle.reloadFocusA(id)
        }
        state.focusId = id
        if (pushHistory && state.history[state.history.length - 1] !== id) state.history.push(id)
        bundle.syncGraphEdges()
        return { prev, next: id }
    }

    const back = async () => {
        if (state.history.length < 2) return
        state.history.pop()
        const id = state.history[state.history.length - 1]
        await navigate(id, false)
    }

    bundle.setNodeClickHandler(async (id) => {
        if (id !== state.focusId) await navigate(id)
    })

    let compare: { a: unknown[], b: unknown[] } | null = null
    if (opts.autorunCompare) {
        const seq = [...COMPARE_SEQUENCE]
        await bundle.reloadFocusA(seq[0])
        state.focusId = seq[0]
        state.history = [seq[0]]
        const a = await runCompareSequence(bundle, bundle.ht, seq.slice(1), 'a', seq[0])
        await bundle.reloadFocusA(seq[0])
        state.focusId = seq[0]
        const b = await runCompareSequence(bundle, bundle.ht, seq.slice(1), 'b', seq[0])
        compare = { a, b }
    }

    return {
        graph,
        state,
        bundle,
        navigate,
        back,
        measureView: () => measureView(bundle.ht),
        compare,
    }
}