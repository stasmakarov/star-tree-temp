/** Experiment 2: external navigation on a 500–1000 node tree (public API vs internals). */

export interface Exp2Result {
    nodeCount: number
    loadMs: number
    selectPublicMs: number
    gotoNodePublicMs: number
    clickNavPublicMs: number
    transitionSmooth: boolean
    focusPublic: { path: number[], P: { re: number, im: number }, λ: number } | null
    focusInternal: { centerMergeId: number | null, originMergeId: number | null }
    apisUsed: string[]
    internalsPeeked: string[]
}

function settle(): Promise<void> {
    return new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(() => ok())))
}

export async function runExp2(hyt: typeof import('d3-hypertree'), parent: HTMLElement): Promise<Exp2Result> {
    const depth = 4
    const childs = 5
    const t0 = performance.now()
    const ht = new hyt.Hypertree({ parent }, {
        view: { renderer: 'svg' },
        navigation: { start: { type: 'fit' } },
        data: {
            loader: hyt.generators.nTree(depth, childs),
            initBFS: (_h, n) => { n.precalc.label = n.data?.name || String(n.depth) },
        },
        lang: { initBFS: (_h, n) => { n.precalc.label = n.data?.name || '' } },
    })
    await ht.initPromise
    const loadMs = performance.now() - t0

    let nodeCount = 0
    ht.data.each(() => { nodeCount++ })

    const apisUsed: string[] = []
    const internalsPeeked: string[] = []

    const t1 = performance.now()
    const target = ht.api.find(n => n.depth === depth - 1) || ht.data
    ht.api.select(target)
    apisUsed.push('api.find', 'api.select')
    const selectPublicMs = performance.now() - t1

    const t2 = performance.now()
    await ht.api.gotoNode(target)
    await settle()
    apisUsed.push('api.gotoNode')
    const gotoNodePublicMs = performance.now() - t2

    const clickTarget = ht.api.find(n => n.depth === 2 && n !== target)
    const t3 = performance.now()
    if (clickTarget) await ht.api.gotoNode(clickTarget)
    await settle()
    apisUsed.push('api.gotoNode (click-style)')
    const clickNavPublicMs = performance.now() - t3

    const before = ht.api.view()
    const mid = ht.api.find(n => n.depth === 4)
    let transitionSmooth = true
    if (mid) {
        const p = ht.api.gotoNode(mid)
        await new Promise(r => setTimeout(r, 50))
        transitionSmooth = ht.isAnimationRunning?.() === true
        await p
        await settle()
    }
    apisUsed.push('api.view', 'api.gotoNode (interrupted check)')

    const focusPublic = ht.api.view()
    apisUsed.push('api.view (focus read)')

    let centerMergeId: number | null = null
    let originMergeId: number | null = null
    try {
        const h: any = ht
        centerMergeId = h.unitdisk?.cache?.centerNode?.mergeId ?? null
        originMergeId = h.layout?.origin?.mergeId ?? h.data?.mergeId ?? null
        internalsPeeked.push('unitdisk.cache.centerNode.mergeId', 'layout.origin.mergeId')
    } catch { /* spike-only */ }

    parent.setAttribute('data-exp2-nodes', String(nodeCount))
    return {
        nodeCount,
        loadMs,
        selectPublicMs,
        gotoNodePublicMs,
        clickNavPublicMs,
        transitionSmooth,
        focusPublic,
        focusInternal: { centerMergeId, originMergeId },
        apisUsed,
        internalsPeeked,
    }
}