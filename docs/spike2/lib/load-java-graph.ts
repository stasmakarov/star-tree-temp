import type { Graph } from '../graph/types.js'

export async function loadJavaGraph(url = '/docs/spike2/data/java-graph.json'): Promise<Graph> {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`loadJavaGraph: ${res.status}`)
    return res.json() as Promise<Graph>
}

/** Fixed click sequence for A vs B comparison (Mix of in-projection hops and one rebuild). */
export const COMPARE_SEQUENCE = [
    'org.apache.commons.lang3.builder.ToStringBuilder',
    'org.apache.commons.lang3.builder.ToStringStyle',
    'org.apache.commons.lang3.builder.StandardToStringStyle',
    'org.apache.commons.lang3.builder.ReflectionToStringBuilder',
    'org.apache.commons.lang3.builder.EqualsBuilder',
    'org.apache.commons.lang3.concurrent.ConcurrentUtils',
] as const