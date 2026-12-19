import * as hyt from 'd3-hypertree'
import { parseDatasetId, loadDataset } from '../lib/load-java-graph.js'
import { initStressApp, type StressApp } from '../lib/stress-app.js'
import {
    type EdgesDiagnostic,
    type LabelsDiagnostic,
    type NodesDiagnostic,
} from '../lib/code-hypertree.js'
import {
    navigationChainFromRoot,
    treePathToward,
} from '../graph/persistent-spanning-projection.js'
import {
    countMissingNeighborsInView,
    isCaptionVisible,
    isNodeDiskVisible,
    nodeCircleForGraphId,
} from '../lib/focus-semantics.js'

declare global {
    interface Window {
        spike3Ready: Promise<void>
        spike3Results: Record<string, unknown>
        spike3: {
            getFocusId: () => string
            getCenterGraphId: () => string | null
            getLastGotoSettleMs: () => number | null
            getMissingNeighbors: () => number
            mountMetrics: () => ReturnType<StressApp['mountMetrics']>
            navigate: (id: string) => Promise<unknown>
            beginStepCapture: () => void
            finishStepCapture: (id: string) => import('../lib/stress-app.js').StressStepSample
            measureStepNavigate: (id: string) => Promise<import('../lib/stress-app.js').StressStepSample>
            buildNavigationChain: (maxDepth: number) => string[]
            treePathToward: (from: string, to: string) => string[]
            isTargetVisible: (graphId: string) => boolean
            captionForGraphId: (graphId: string) => string | null
            diskClickTarget: (graphId: string) => { x: number, y: number } | null
            isCaptionVisible: (graphId: string) => boolean
            getPersistent: () => { parentMap: Map<string, string>, depth: Map<string, number>, treeRootId: string }
        }
    }
}

function parseEdges(v: string | null): EdgesDiagnostic {
    if (v === 'focus' || v === 'tree' || v === 'none' || v === 'all') return v
    return 'all'
}

function parseNodes(v: string | null): NodesDiagnostic {
    if (v === 'culled') return 'culled'
    return 'all'
}

function parseLabels(v: string | null): LabelsDiagnostic {
    if (v === 'off') return 'off'
    return 'on'
}

const params = new URLSearchParams(location.search)
const mode = params.get('mode')
const dataset = parseDatasetId(params.get('dataset'))
const diagnostics = {
    edges: parseEdges(params.get('edges')),
    nodes: parseNodes(params.get('nodes')),
    labels: parseLabels(params.get('labels')),
}

let lastGotoSettleMs: number | null = null
let app: StressApp | null = null

function syncChrome() {
    if (!app) return
    const miss = document.getElementById('missing-hint')
    const n = app.bundle.getFocusId()
    const missing = app.bundle.graph.vertices.length
    void n
    if (miss) {
        const m = (window.spike3Results?.missingNeighbors as number) ?? 0
        miss.textContent = m > 0 ? `+${m} не показано` : ''
    }
    window.spike3Results = {
        dataset,
        diagnostics,
        vertexCount: app.graph.vertices.length,
        edgeCount: app.graph.edges.length,
        sessionTreeRoot: app.meta.sessionTreeRoot,
        focusId: app.getFocusId(),
        centerGraphId: app.getCenterGraphId(),
        missingNeighbors: (window.spike3Results as any)?.missingNeighbors ?? 0,
        modeCMountMs: app.mountMetrics().modeCMountMs,
        mount: app.mountMetrics(),
        lastGotoSettleMs,
    }
    const out = document.getElementById('out')
    if (out) out.textContent = JSON.stringify(window.spike3Results, null, 2)
}

async function main() {
    if (mode !== 'code') {
        document.body.setAttribute('data-spike3-error', '1')
        window.spike3Results = { error: 'use ?mode=code' }
        return
    }

    const treeParent = document.getElementById('tree')
    if (!treeParent) throw new Error('#tree missing')

    const { graph, meta } = await loadDataset(dataset)
    app = await initStressApp(hyt, treeParent, graph, meta, diagnostics)

    const refreshMissing = () => countMissingNeighborsInView(
        graph, app!.getFocusId(), treeParent, app!.bundle.index,
    )

    const navigateWrap = async (id: string) => {
        const sample = await app!.navigate(id)
        if (sample.gotoSettleMs != null) lastGotoSettleMs = sample.gotoSettleMs
        const ran = document.getElementById('mode-ran')
        if (ran) ran.textContent = sample.mechanism
        ;(window.spike3Results as Record<string, unknown>).missingNeighbors = sample.missingNeighbors
        ;(window.spike3Results as Record<string, unknown>).lastStep = sample
        syncChrome()
        return sample
    }

    app.bundle.setNodeClickHandler(async (id) => {
        if (id !== app!.getFocusId()) await navigateWrap(id)
    })

    window.spike3 = {
        getFocusId: () => app!.getFocusId(),
        getCenterGraphId: () => app!.getCenterGraphId(),
        getLastGotoSettleMs: () => lastGotoSettleMs,
        getMissingNeighbors: () => (window.spike3Results as any)?.missingNeighbors ?? 0,
        mountMetrics: () => app!.mountMetrics(),
        navigate: navigateWrap,
        beginStepCapture: () => app!.beginStepCapture(),
        finishStepCapture: (id: string) => app!.finishStepCapture(id),
        measureStepNavigate: async (id: string) => navigateWrap(id),
        buildNavigationChain: (maxDepth: number) => {
            const p = app!.bundle.getPersistent()
            return navigationChainFromRoot(p.parentMap, p.treeRootId, p.depth, maxDepth)
        },
        treePathToward: (from: string, to: string) =>
            treePathToward(app!.bundle.getPersistent().parentMap, from, to),
        isTargetVisible: (graphId: string) =>
            isCaptionVisible(treeParent, app!.bundle.index, graphId)
            || isNodeDiskVisible(treeParent, app!.bundle.index, graphId),
        captionForGraphId: (graphId: string) => {
            const n = app!.bundle.nodeByGraphId(graphId)
            return (n?.precalc?.label as string | undefined) ?? null
        },
        diskClickTarget: (graphId: string) => {
            const svg = treeParent.querySelector('svg') as SVGSVGElement | null
            if (!svg) return null
            const c = nodeCircleForGraphId(svg, app!.bundle.index, graphId)
            if (!c) return null
            const b = c.getBoundingClientRect()
            return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
        },
        isCaptionVisible: (graphId: string) => isCaptionVisible(treeParent, app!.bundle.index, graphId),
        getPersistent: () => {
            const p = app!.bundle.getPersistent()
            return { parentMap: p.parentMap, depth: p.depth, treeRootId: p.treeRootId }
        },
    }

    syncChrome()
    ;(window.spike3Results as Record<string, unknown>).missingNeighbors = refreshMissing()
    document.body.setAttribute('data-spike3-done', '1')
}

window.spike3Ready = main().catch(e => {
    document.body.setAttribute('data-spike3-error', '1')
    window.spike3Results = { error: String((e as Error)?.message || e) }
    throw e
})