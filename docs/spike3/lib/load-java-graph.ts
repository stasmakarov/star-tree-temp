import type { Graph } from '../graph/types.js'

export type DatasetId = 'beans' | 'core' | 'core-beans' | 'full'

export interface DatasetMeta {
    sliceId: DatasetId
    sessionTreeRoot: string
    vertexCount: number
    edgeCount: number
    largestWeakComponentSize: number
    [key: string]: unknown
}

const DATASET_FILES: Record<DatasetId, { graph: string, meta: string }> = {
    beans: {
        graph: '/docs/spike3/data/spring-beans.graph.json',
        meta: '/docs/spike3/data/spring-beans.meta.json',
    },
    core: {
        graph: '/docs/spike3/data/spring-core.graph.json',
        meta: '/docs/spike3/data/spring-core.meta.json',
    },
    'core-beans': {
        graph: '/docs/spike3/data/spring-core-beans.graph.json',
        meta: '/docs/spike3/data/spring-core-beans.meta.json',
    },
    full: {
        graph: '/docs/spike3/data/spring-core-beans-context.graph.json',
        meta: '/docs/spike3/data/spring-core-beans-context.meta.json',
    },
}

export function parseDatasetId(raw: string | null): DatasetId {
    if (raw === 'beans' || raw === 'core' || raw === 'core-beans' || raw === 'full') return raw
    return 'beans'
}

export async function loadDataset(dataset: DatasetId): Promise<{ graph: Graph, meta: DatasetMeta }> {
    const paths = DATASET_FILES[dataset]
    const [gRes, mRes] = await Promise.all([fetch(paths.graph), fetch(paths.meta)])
    if (!gRes.ok) throw new Error(`load graph ${dataset}: ${gRes.status}`)
    if (!mRes.ok) throw new Error(`load meta ${dataset}: ${mRes.status}`)
    const graph = await gRes.json() as Graph
    const meta = await mRes.json() as DatasetMeta
    return { graph, meta }
}