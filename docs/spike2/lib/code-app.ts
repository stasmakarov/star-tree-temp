import type { Graph } from '../graph/types.js'
import { createCodeHypertree, type CodeHypertreeBundle, type NavStepResult } from './code-hypertree.js'
import { COMPARE_SEQUENCE, loadJavaGraph } from './load-java-graph.js'
import { measureView, runCompareSequence } from './nav-compare.js'
import {
    countMissingNeighborsInView,
    type NavMechanism,
    type NavMode,
    centerGraphId,
    measureRenderedFocus,
    labeledGraphIdsFromDom,
    visibleGraphIdsFromDom,
} from './focus-semantics.js'
import {
    analyzeDirectNeighbors,
    captureContextSnapshot,
    probeVisibilityRebuild,
    RENDERED_CENTER_THRESHOLD,
} from './context-metrics.js'

export interface CodeAppOptions {
    parent: HTMLElement
    graph?: Graph
    startFocus?: string
    autorunCompare?: boolean
    /** `persistent` for mode C harness (single mount with spanning tree). */
    startLayout?: 'hop' | 'persistent'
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
    const bundle = await createCodeHypertree(hyt, opts.parent, graph, start, undefined, {
        startLayout: opts.startLayout ?? 'hop',
    })
    const state: CodeAppState = {
        bundle,
        focusId: start,
        history: [start],
        navMode: 'b',
        lastMechanism: null,
        missingNeighbors: 0,
    }

    const refreshMissing = (focusId: string) => {
        state.missingNeighbors = countMissingNeighborsInView(
            graph, focusId, opts.parent, bundle.ht, state.navMode,
        )
        return state.missingNeighbors
    }

    const navStepFailed = (mechanism: NavMechanism) => mechanism === 'c-fallback'

    refreshMissing(start)

    /** Single navigation entry — used by UI clicks, dropdown, back, and compare. */
    const runNavStep = async (id: string, mode: NavMode): Promise<NavStepResult> => {
        if (mode === 'a') return bundle.reloadFocusA(id)
        if (mode === 'ab') return bundle.gotoHybridAb(id)
        if (mode === 'c') return bundle.gotoPersistentC(id)
        return bundle.gotoPureB(id)
    }

    const switchNavMode = async (mode: NavMode) => {
        if (mode === state.navMode) return
        const fid = state.focusId
        state.navMode = mode
        if (mode === 'c') {
            const step = await runNavStep(fid, 'c')
            state.lastMechanism = step.mechanism
        } else {
            const step = await bundle.reloadFocusA(fid)
            state.lastMechanism = step.mechanism
        }
        refreshMissing(fid)
        bundle.syncGraphEdges()
    }

    const navigate = async (id: string, pushHistory = true): Promise<NavigateResult | null> => {
        if (!graph.vertices.some(v => v.id === id)) return null
        const prev = state.focusId
        const step = await runNavStep(id, state.navMode)
        state.lastMechanism = step.mechanism
        if (!navStepFailed(step.mechanism)) {
            state.focusId = id
            if (pushHistory && state.history[state.history.length - 1] !== id) state.history.push(id)
        }
        const missingNeighbors = refreshMissing(state.focusId)
        bundle.syncGraphEdges()
        return { ...step, prev, next: state.focusId, missingNeighbors }
    }

    const back = async () => {
        if (state.history.length < 2) return null
        state.history.pop()
        const id = state.history[state.history.length - 1]
        return navigate(id, false)
    }

    let compare: { a: unknown[], b: unknown[], ab: unknown[], c: unknown[] } | null = null
    if (opts.autorunCompare) {
        const seq = [...COMPARE_SEQUENCE]
        const steps = seq.slice(1)

        async function resetStart(mode: NavMode) {
            if (mode === 'c') {
                await bundle.resetModeCForCompare(seq[0])
                state.focusId = seq[0]
                state.history = [seq[0]]
                state.lastMechanism = 'c-goto'
            } else {
                const step = await bundle.reloadFocusA(seq[0])
                state.focusId = seq[0]
                state.history = [seq[0]]
                state.lastMechanism = step.mechanism
            }
            refreshMissing(seq[0])
        }

        const runMode = async (mode: NavMode) => {
            await resetStart(mode)
            return runCompareSequence(
                (targetId) => runNavStep(targetId, mode),
                bundle.ht,
                graph,
                opts.parent,
                steps,
                mode,
                seq[0],
                bundle,
            )
        }

        compare = {
            a: await runMode('a'),
            b: await runMode('b'),
            ab: await runMode('ab'),
            c: await runMode('c'),
        }

        const lastC = compare.c[compare.c.length - 1] as { focusTo: string } | undefined
        const finalFocus = lastC?.focusTo ?? seq[0]
        state.navMode = 'c'
        await bundle.resetModeCForCompare(finalFocus)
        state.focusId = finalFocus
        state.history = [finalFocus]
        state.lastMechanism = 'c-goto'
        refreshMissing(finalFocus)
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
        getContextSnapshot: () => {
            const focusId = state.focusId
            const snap = captureContextSnapshot(bundle.ht, opts.parent)
            const visible = visibleGraphIdsFromDom(opts.parent, bundle.ht)
            const labeled = labeledGraphIdsFromDom(opts.parent, bundle.ht)
            const probe = probeVisibilityRebuild(graph, focusId, labeled, visible)
            const directNeighbors = state.navMode === 'c'
                ? analyzeDirectNeighbors(graph, focusId, bundle.ht, opts.parent, bundle.getPersistent())
                : null
            return {
                navMode: state.navMode,
                focusId,
                mechanism: state.lastMechanism,
                rebuildCount: bundle.getRebuildCount(),
                renderedCenterThreshold: RENDERED_CENTER_THRESHOLD,
                snapshot: snap,
                wouldRebuildByVisibility: probe,
                directNeighbors,
            }
        },
        compare,
        switchNavMode,
        initialMountMs: () => bundle.getInitialMountMs(),
    }
}