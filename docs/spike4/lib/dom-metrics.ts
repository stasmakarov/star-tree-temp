export interface DomSnapshot {
    svgElementCount: number
    nodeCircles: number
    graphEdgePaths: number
    captionTexts: number
    totalDomNodes: number
    jsHeapUsedMb: number | null
}

export function measureDom(treeParent: HTMLElement): DomSnapshot {
    const mem = (performance as any).memory?.usedJSHeapSize
    const svg = treeParent.querySelector('svg')
    return {
        svgElementCount: svg ? svg.querySelectorAll('*').length : 0,
        nodeCircles: treeParent.querySelectorAll('#nodes circle').length,
        graphEdgePaths: document.querySelectorAll('#graph-edges path').length,
        captionTexts: treeParent.querySelectorAll('text.caption').length,
        totalDomNodes: treeParent.querySelectorAll('*').length,
        jsHeapUsedMb: typeof mem === 'number' ? mem / (1024 * 1024) : null,
    }
}