export function measureDom(treeParent) {
    const mem = performance.memory?.usedJSHeapSize;
    const svg = treeParent.querySelector('svg');
    return {
        svgElementCount: svg ? svg.querySelectorAll('*').length : 0,
        nodeCircles: treeParent.querySelectorAll('#nodes circle').length,
        graphEdgePaths: document.querySelectorAll('#graph-edges path').length,
        captionTexts: treeParent.querySelectorAll('text.caption').length,
        totalDomNodes: treeParent.querySelectorAll('*').length,
        jsHeapUsedMb: typeof mem === 'number' ? mem / (1024 * 1024) : null,
    };
}
