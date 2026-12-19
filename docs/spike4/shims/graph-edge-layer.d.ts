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
    getGraphEdges: () => { id: string, from: string, to: string, directed: boolean, kind: string }[]
    resolveNode: (vertexId: string) => any | null
    selected: Set<string>
    highlighted: Set<string>
    strokeForKind: (kind: string, edge: ResolvedGraphEdge) => string
    strokeWidth?: (edge: ResolvedGraphEdge) => number
}

export function createGraphEdgeLayer(state: GraphEdgeLayerState): any
export function ensureGraphEdgeMarker(svg: SVGSVGElement): void