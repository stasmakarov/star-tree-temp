/**
 * Experiment 3: can hyperbolic / navigation pieces run without d3-hierarchy?
 * Returns structured evidence per sub-system.
 */

export interface Exp3Check {
    name: string
    coupledToHierarchy: boolean
    evidenceFiles: string[]
    symbols: string[]
    spikeObservation: string
}

export interface Exp3Result {
    checks: Exp3Check[]
    mathOnlyDemo: { distance: number, transformOk: boolean }
}

export async function runExp3(hyt: typeof import('d3-hypertree'), hytMath: typeof import('d3-hypertree/math')): Promise<Exp3Result> {
    const checks: Exp3Check[] = [
        {
            name: 'hyperbolic coordinate transforms',
            coupledToHierarchy: false,
            evidenceFiles: ['src/navigation/transformation.ts', 'src/geometry/hyperbolic-math.ts'],
            symbols: ['HyperbolicTransformation', 'h2e', 'h2eInto'],
            spikeObservation: '',
        },
        {
            name: 'Poincaré disk projection',
            coupledToHierarchy: false,
            evidenceFiles: ['src/projection/poincare.ts', 'src/projection/index.ts'],
            symbols: ['PoincareProjection', 'createProjection'],
            spikeObservation: '',
        },
        {
            name: 'floating origin',
            coupledToHierarchy: true,
            evidenceFiles: ['src/navigation/origin.ts', 'src/layout/layout-types.ts'],
            symbols: ['setOrigin', 'showNode', 'originOf', 'BergeLayout.origin'],
            spikeObservation: '',
        },
        {
            name: 'focus navigation',
            coupledToHierarchy: true,
            evidenceFiles: ['src/tree/animation.ts', 'src/navigation/origin.ts'],
            symbols: ['animateToNode', 'updateLayoutPath_', 'layoutChain'],
            spikeObservation: '',
        },
        {
            name: 'path-based coordinate calculations',
            coupledToHierarchy: true,
            evidenceFiles: ['src/navigation/tree-path.ts', 'src/data/children-order.ts'],
            symbols: ['treePath', 'alongPath', 'pathOf', 'nodeAt'],
            spikeObservation: '',
        },
        {
            name: 'focus transition animation',
            coupledToHierarchy: true,
            evidenceFiles: ['src/tree/animation.ts', 'src/interaction/animation.ts'],
            symbols: ['animateToView', 'Transition', 'animateToNode'],
            spikeObservation: '',
        },
    ]

    const T = { P: { re: 0.1, im: -0.05 }, θ: { re: 1, im: 0 }, λ: 0.35 }
    const tr = new hyt.HyperbolicTransformation(T)
    const p = { re: 0.3, im: 0.2 }
    const out = tr.transformPoint(p)
    const transformOk = Number.isFinite(out.re) && Number.isFinite(out.im)

    const proj = new hyt.PoincareProjection()
    const view = proj.toView({ re: 0.2, im: 0.1 })
    checks[0].spikeObservation = `Spike: HyperbolicTransformation at λ=${T.λ} maps (${p.re},${p.im}) → (${out.re.toFixed(4)},${out.im.toFixed(4)}) without Hypertree data.`
    checks[1].spikeObservation = `Spike: PoincareProjection.toView(disk) → (${view.re.toFixed(4)},${view.im.toFixed(4)}).`

    const parent = document.createElement('div')
    parent.style.width = '400px'
    parent.style.height = '400px'
    document.body.appendChild(parent)
    const ht = new hyt.Hypertree({ parent }, {
        view: { renderer: 'svg' },
        navigation: { start: { type: 'fit' }, origin: 'center' },
        data: { loader: hyt.generators.nTree(4, 3), initBFS: () => {} },
        lang: { initBFS: () => {} },
    })
    await ht.initPromise
    const leaf = ht.api.find(n => n.depth === 3)
    if (leaf) await ht.api.gotoNode(leaf)
    const h: any = ht
    checks[2].spikeObservation = `After gotoNode: layout.origin=${h.layout?.origin?.data?.name ?? 'root'}, requires N parent chain (origin.ts).`
    checks[3].spikeObservation = `gotoNode uses animateToNode → showNode(leaf) (tree/animation.ts); path layout via layoutChain(ht, n, λ).`
    checks[4].spikeObservation = `api.view().path=${JSON.stringify(ht.api.view().path)} — child indices from pathOf(n) in children-order.ts.`
    checks[5].spikeObservation = `isAnimationRunning=${ht.isAnimationRunning?.()} after goto; uses Hypertree + hierarchy nodes.`

    parent.remove()

    const a = { re: 0, im: 0 }
    const b = { re: 0.4, im: 0.1 }
    const distance = hytMath.hyperbolicDistance(a, b)

    return { checks, mathOnlyDemo: { distance, transformOk } }
}