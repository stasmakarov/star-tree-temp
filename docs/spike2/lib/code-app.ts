import type { Graph } from '../graph/types.js'
import { createCodeHypertree, type CodeHypertreeBundle, type NavStepResult } from './code-hypertree.js'
import { COMPARE_SEQUENCE, loadJavaGraph } from './load-java-graph.js'
import { measureView, runCompareSequence } from './nav-compare.js'
import {
    countMissingNeighbors,
    type NavMechanism,
    type NavMode,
    visibleGraphIds,
    centerGraphId,
    measureRenderedFocus,
} from './focus-semantics.js'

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
    navMode: NavMode
    lastMechanism: NavMechanism | null
    missingNeighbors: number
}

export interface NavigateResult extends NavStepResult {
    prev: string
    next: string
    missingNeighbors: number
}

export async function initCodeApp(hyt: typeof import('d3-hypertree'), opts: CodeAppOptions) {
    const graph = opts.graph ?? await loadJavaGraph()
    const start = opts.startFocus || 'org.apache.commons.lang3.builder.ToStringBuilder'
    const bundle = await createCodeHypertree(hyt, opts.parent, graph, start)
    const state: CodeAppState = {
        bundle,
        focusId: start,
        history: [start],
        navMode: 'b',
        lastMechanism: null,
        missingNeighbors: 0,
    }

    const refreshMissing = (focusId: string) => {
        state.missingNeighbors = countMissingNeighbors(graph, focusId, visibleGraphIds(bundle.ht))
        return state.missingNeighbors
    }
    refreshMissing(start)

    /** Single navigation entry — used by UI clicks, dropdown, back, and compare. */
    const runNavStep = async (id: string, mode: NavMode): Promise<NavStepResult> => {
        if (mode === 'a') return bundle.reloadFocusA(id)
        if (mode === 'ab') return bundle.gotoHybridAb(id)
        return bundle.gotoPureB(id)
    }

    const navigate = async (id: string, pushHistory = true): Promise<NavigateResult | null> => {
        if (!graph.vertices.some(v => v.id === id)) return null
        const prev = state.focusId
        const step = await runNavStep(id, state.navMode)
        state.focusId = id
        state.lastMechanism = step.mechanism
        const missingNeighbors = refreshMissing(id)
        if (pushHistory && state.history[state.history.length - 1] !== id) state.history.push(id)
        bundle.syncGraphEdges()
        return { ...step, prev, next: id, missingNeighbors }
    }

    const back = async () => {
        if (state.history.length < 2) return null
        state.history.pop()
        const id = state.history[state.history.length - 1]
        return navigate(id, false)
    }

    let compare: { a: unknown[], b: unknown[], ab: unknown[] } | null = null
    if (opts.autorunCompare) {
        const seq = [...COMPARE_SEQUENCE]
        const steps = seq.slice(1)

        async function resetStart() {
            const step = await bundle.reloadFocusA(seq[0])
            state.focusId = seq[0]
            state.history = [seq[0]]
            state.lastMechanism = step.mechanism
            refreshMissing(seq[0])
        }

        const runMode = async (mode: NavMode) => {
            await resetStart()
            return runCompareSequence((targetId) => runNavStep(targetId, mode), bundle.ht, graph, opts.parent, steps, mode, seq[0])
        }

        compare = {
            a: await runMode('a'),
            b: await runMode('b'),
            ab: await runMode('ab'),
        }
    }

    return {
        graph,
        state,
        bundle,
        navigate,
        back,
        runNavStep,
        refreshMissing,
        measureView: () => measureView(bundle.ht),
        getCenterGraphId: () => centerGraphId(bundle.ht),
        measureRenderedFocus: (targetId: string) => measureRenderedFocus(bundle.ht, opts.parent, targetId),
        compare,
    }
}