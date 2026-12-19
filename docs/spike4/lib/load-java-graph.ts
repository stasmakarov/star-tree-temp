import type { Graph } from '../graph/types.js'

export interface DatasetMeta {
    sessionTreeRoot: string
    vertexCount: number
    edgeCount: number
    [key: string]: unknown
}

const GRAPH_URL = '/docs/spike3/data/spring-core-beans-context.graph.json'
const META_URL = '/docs/spike3/data/spring-core-beans-context.meta.json'

export async function loadSpringContextGraph(): Promise<{ graph: Graph, meta: DatasetMeta }> {
    const [gRes, mRes] = await Promise.all([fetch(GRAPH_URL), fetch(META_URL)])
    if (!gRes.ok) throw new Error(`load graph: ${gRes.status}`)
    if (!mRes.ok) throw new Error(`load meta: ${mRes.status}`)
    const graph = await gRes.json() as Graph
    const meta = await mRes.json() as DatasetMeta
    return { graph, meta }
}