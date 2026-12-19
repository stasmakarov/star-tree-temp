/** Spike 3 graph types (aligned with spike2). */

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