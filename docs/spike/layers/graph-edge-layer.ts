import type { GraphEdge } from '../graph/types.js'

export interface ResolvedGraphEdge {
    id: string
    kind: string
    directed: boolean
    source: any
    target: any
    selected: boolean
    highlighted: boolean
}

export interface GraphEdgeLayerState {
    getGraphEdges: () => GraphEdge[]
    resolveNode: (vertexId: string) => any | null
    selected: Set<string>
    highlighted: Set<string>
    strokeForKind: (kind: string, edge: ResolvedGraphEdge) => string
    strokeWidth?: (edge: ResolvedGraphEdge) => number
}

const KIND_COLORS: Record<string, string> = {
    depends: '#4a90d9',
    relates: '#7b68a6',
    blocks: '#c44',
    calls: '#2a9d8f',
    imports: '#e9c46a',
}

const SVG = 'http://www.w3.org/2000/svg'

/** Spike layer: non-tree graph edges in SVG (Poincaré geodesics between node caches). */
export function createGraphEdgeLayer(state: GraphEdgeLayerState) {
    let view: any
    let group: SVGGElement
    const pathById = new Map<string, SVGPathElement>()
    const dataById = new Map<string, ResolvedGraphEdge>()

    const resolve = (): ResolvedGraphEdge[] => {
        const out: ResolvedGraphEdge[] = []
        for (const e of state.getGraphEdges()) {
            const source = state.resolveNode(e.from)
            const target = state.resolveNode(e.to)
            if (!source || !target) continue
            if (source.isOut || target.isOut) continue
            if (!source.cache || !target.cache) continue
            out.push({
                id: e.id,
                kind: e.kind,
                directed: e.directed,
                source,
                target,
                selected: state.selected.has(e.id),
                highlighted: state.highlighted.has(e.id),
            })
        }
        return out
    }

    const pathD = (edge: ResolvedGraphEdge): string =>
        view.projection.geodesic(edge.source.cache, edge.target.cache, view.model.draw.link.curvature ?? 1)

    const attach = () => {
        if (!view?.parent) return
        const parentEl: Element = typeof view.parent.node === 'function' ? view.parent.node() : view.parent
        if (!parentEl) return
        group = document.createElementNS(SVG, 'g')
        group.setAttribute('id', 'graph-edges')
        group.setAttribute('class', 'graph-edges')
        parentEl.appendChild(group)
    }

    const updateData = () => {
        if (!group) return
        const data = resolve()
        const nextIds = new Set(data.map(d => d.id))
        for (const [id, el] of pathById) {
            if (!nextIds.has(id)) {
                el.remove()
                pathById.delete(id)
                dataById.delete(id)
            }
        }
        for (const d of data) {
            let el = pathById.get(d.id)
            if (!el) {
                el = document.createElementNS(SVG, 'path')
                el.setAttribute('class', 'graph-edge')
                group.appendChild(el)
                pathById.set(d.id, el)
            }
            dataById.set(d.id, d)
        }
    }

    const forEachPath = (fn: (el: SVGPathElement, d: ResolvedGraphEdge) => void) => {
        for (const [id, el] of pathById) fn(el, dataById.get(id)!)
    }

    const updateTransform = () => {
        forEachPath((el, d) => { if (d) el.setAttribute('d', pathD(d)) })
    }

    const updateStyle = () => {
        forEachPath((el, d) => {
            if (!d) return
            el.setAttribute('fill', 'none')
            el.setAttribute('stroke', state.strokeForKind(d.kind, d) || KIND_COLORS[d.kind] || '#888')
            const w = (state.strokeWidth ? state.strokeWidth(d) : .004) * (d.target.dampedDistScale || 1) * (d.selected || d.highlighted ? 1.6 : 1)
            el.setAttribute('stroke-width', String(w))
            el.setAttribute('stroke-opacity', d.selected || d.highlighted ? '1' : '0.55')
            el.setAttribute('stroke-dasharray', d.directed ? '' : '0.02 0.01')
            if (d.directed) el.setAttribute('marker-end', 'url(#graph-edge-arrow)')
            else el.removeAttribute('marker-end')
            el.classList.toggle('selected', d.selected)
            el.classList.toggle('highlighted', d.highlighted)
        })
    }

    return {
        name: 'graph-edges',
        view: null as any,
        args: { hidden: false, hideOnDrag: false, plane: 'content' as const },
        needs: ['data', 'transform', 'style'] as const,

        update: {
            parent: () => attach(),
            data: () => { updateData(); updateStyle() },
            transformation: () => { updateTransform(); updateStyle() },
            style: () => updateStyle(),
        },

        bindView(ctx: any) {
            view = ctx
            this.view = ctx
        },
    }
}

export function ensureGraphEdgeMarker(svg: SVGSVGElement) {
    let defs = svg.querySelector('defs')
    if (!defs) {
        defs = document.createElementNS(SVG, 'defs')
        svg.insertBefore(defs, svg.firstChild)
    }
    if (defs.querySelector('#graph-edge-arrow')) return
    const m = document.createElementNS(SVG, 'marker')
    m.setAttribute('id', 'graph-edge-arrow')
    m.setAttribute('viewBox', '0 0 10 10')
    m.setAttribute('refX', '9')
    m.setAttribute('refY', '5')
    m.setAttribute('markerWidth', '4')
    m.setAttribute('markerHeight', '4')
    m.setAttribute('orient', 'auto-start-reverse')
    const path = document.createElementNS(SVG, 'path')
    path.setAttribute('d', 'M 0 0 L 10 5 L 0 10 z')
    path.setAttribute('fill', '#666')
    m.appendChild(path)
    defs.appendChild(m)
}