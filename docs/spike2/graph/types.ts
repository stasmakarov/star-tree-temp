/** Spike 2 graph types (aligned with docs/spike/graph/types.ts). */

export type EdgeKind = 'depends' | 'relates' | 'blocks' | 'calls' | 'imports'

export interface GraphVertex {
    id: string
    label: string
}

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