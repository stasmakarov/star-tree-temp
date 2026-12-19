const SVG = 'http://www.w3.org/2000/svg'

/** Spike2-only: larger arrow markers for directed call edges. */
export function ensureSpike2EdgeMarkers(svg: SVGSVGElement) {
    let defs = svg.querySelector('defs')
    if (!defs) {
        defs = document.createElementNS(SVG, 'defs')
        svg.insertBefore(defs, svg.firstChild)
    }
    const addMarker = (id: string, scale: number) => {
        const old = defs!.querySelector(`#${id}`)
        old?.remove()
        const m = document.createElementNS(SVG, 'marker')
        m.setAttribute('id', id)
        m.setAttribute('viewBox', '0 0 10 10')
        m.setAttribute('refX', '9')
        m.setAttribute('refY', '5')
        m.setAttribute('markerWidth', String(scale))
        m.setAttribute('markerHeight', String(scale))
        m.setAttribute('orient', 'auto-start-reverse')
        const path = document.createElementNS(SVG, 'path')
        path.setAttribute('d', 'M 0 0 L 10 5 L 0 10 z')
        path.setAttribute('fill', 'context-stroke')
        m.appendChild(path)
        defs!.appendChild(m)
    }
    addMarker('graph-edge-arrow', 8)
    addMarker('graph-edge-arrow-lg', 11)
}