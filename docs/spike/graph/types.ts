/** Canonical graph model — separate from the navigation tree (`d3-hierarchy`). */

export type EdgeKind = 'depends' | 'relates' | 'blocks' | 'calls' | 'imports'

export interface GraphVertex {
    id: string
    label: string
}

/** One logical edge in the graph; endpoints reference vertex ids only. */
export interface GraphEdge {
    id: string
    from: string
    to: string
    directed: boolean
    kind: EdgeKind
}

export interface Graph {
    vertices: GraphVertex[]
    edges: GraphEdge[]
}

export interface FocusTreeProjection {
    /** Nested object for `loaders.fromData` / `d3.hierarchy` — not a copy of graph vertices. */
    d3Root: { name: string, data: Record<string, unknown>, children?: any[] }
    focusId: string
    /** Vertex ids that appear in this projection (each at most once). */
    vertexIds: string[]
    /** Edge ids whose endpoints are both in the tree as ancestor–descendant on tree paths (tree edges). */
    treeEdgeIds: Set<string>
    /** Human-readable notes (cycles, multi-parent, etc.). */
    notes: string[]
}