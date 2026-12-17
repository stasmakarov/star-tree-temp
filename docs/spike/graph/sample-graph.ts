import type { Graph, GraphEdge, GraphVertex } from './types.js'

/** ~40 vertices: cycles, mixed direction, multiple kinds, multi in/out. */
export function createSampleGraph(): Graph {
    const vertices: GraphVertex[] = [
        { id: 'app', label: 'Application' },
        { id: 'ui', label: 'UI shell' },
        { id: 'api', label: 'API gateway' },
        { id: 'auth', label: 'Auth' },
        { id: 'users', label: 'Users svc' },
        { id: 'billing', label: 'Billing' },
        { id: 'db', label: 'Database' },
        { id: 'cache', label: 'Cache' },
        { id: 'queue', label: 'Queue' },
        { id: 'worker', label: 'Worker' },
        { id: 'search', label: 'Search' },
        { id: 'notify', label: 'Notify' },
        { id: 'mail', label: 'Mail' },
        { id: 'metrics', label: 'Metrics' },
        { id: 'logs', label: 'Logs' },
        { id: 'cdn', label: 'CDN' },
        { id: 'cfg', label: 'Config' },
        { id: 'feat-a', label: 'Feature A' },
        { id: 'feat-b', label: 'Feature B' },
        { id: 'feat-c', label: 'Feature C' },
        { id: 'lib-x', label: 'Lib X' },
        { id: 'lib-y', label: 'Lib Y' },
        { id: 'ext-1', label: 'External 1' },
        { id: 'ext-2', label: 'External 2' },
        { id: 'hub', label: 'Event hub' },
        { id: 'a', label: 'Cycle A' },
        { id: 'b', label: 'Cycle B' },
        { id: 'c', label: 'Cycle C' },
        { id: 'd', label: 'Cycle D' },
        { id: 'in1', label: 'Fan-in 1' },
        { id: 'in2', label: 'Fan-in 2' },
        { id: 'in3', label: 'Fan-in 3' },
        { id: 'sink', label: 'Sink' },
        { id: 'out1', label: 'Fan-out 1' },
        { id: 'out2', label: 'Fan-out 2' },
        { id: 'out3', label: 'Fan-out 3' },
        { id: 'src', label: 'Source' },
        { id: 'mid', label: 'Middle' },
        { id: 'leaf1', label: 'Leaf 1' },
        { id: 'leaf2', label: 'Leaf 2' },
    ]

    const E = (id: string, from: string, to: string, directed: boolean, kind: GraphEdge['kind']): GraphEdge =>
        ({ id, from, to, directed, kind })

    const edges: GraphEdge[] = [
        E('e1', 'app', 'ui', true, 'depends'),
        E('e2', 'app', 'api', true, 'depends'),
        E('e3', 'ui', 'feat-a', true, 'depends'),
        E('e4', 'ui', 'feat-b', true, 'depends'),
        E('e5', 'api', 'auth', true, 'depends'),
        E('e6', 'api', 'users', true, 'depends'),
        E('e7', 'api', 'billing', true, 'depends'),
        E('e8', 'auth', 'db', true, 'depends'),
        E('e9', 'users', 'db', true, 'depends'),
        E('e10', 'billing', 'db', true, 'depends'),
        E('e11', 'api', 'cache', true, 'depends'),
        E('e12', 'worker', 'queue', true, 'depends'),
        E('e13', 'queue', 'worker', true, 'calls'),
        E('e14', 'worker', 'search', true, 'depends'),
        E('e15', 'search', 'db', false, 'relates'),
        E('e16', 'notify', 'mail', true, 'depends'),
        E('e17', 'api', 'notify', true, 'calls'),
        E('e18', 'metrics', 'logs', false, 'relates'),
        E('e19', 'app', 'metrics', true, 'depends'),
        E('e20', 'ui', 'cdn', true, 'depends'),
        E('e21', 'cfg', 'api', true, 'imports'),
        E('e22', 'cfg', 'worker', true, 'imports'),
        E('e23', 'feat-a', 'lib-x', true, 'imports'),
        E('e24', 'feat-b', 'lib-x', true, 'imports'),
        E('e25', 'feat-b', 'lib-y', true, 'imports'),
        E('e26', 'feat-c', 'lib-y', true, 'imports'),
        E('e27', 'lib-x', 'ext-1', true, 'depends'),
        E('e28', 'lib-y', 'ext-2', true, 'depends'),
        E('e29', 'hub', 'worker', true, 'calls'),
        E('e30', 'hub', 'notify', true, 'calls'),
        E('e31', 'worker', 'hub', true, 'calls'),
        E('e32', 'a', 'b', true, 'depends'),
        E('e33', 'b', 'c', true, 'depends'),
        E('e34', 'c', 'd', true, 'depends'),
        E('e35', 'd', 'a', true, 'blocks'),
        E('e36', 'in1', 'sink', true, 'depends'),
        E('e37', 'in2', 'sink', true, 'depends'),
        E('e38', 'in3', 'sink', true, 'depends'),
        E('e39', 'sink', 'out1', true, 'depends'),
        E('e40', 'sink', 'out2', true, 'depends'),
        E('e41', 'sink', 'out3', true, 'depends'),
        E('e42', 'src', 'mid', true, 'depends'),
        E('e43', 'mid', 'leaf1', true, 'depends'),
        E('e44', 'mid', 'leaf2', true, 'depends'),
        E('e45', 'leaf1', 'mid', false, 'relates'),
        E('e46', 'api', 'ext-1', false, 'relates'),
        E('e47', 'api', 'ext-2', false, 'relates'),
        E('e48', 'feat-a', 'feat-c', false, 'relates'),
        E('e49', 'in1', 'hub', false, 'relates'),
        E('e50', 'in2', 'hub', false, 'relates'),
    ]

    return { vertices, edges }
}

/** Duplicate edges to reach a target count (performance scaling). */
export function scaleGraphEdges(graph: Graph, targetCount: number): Graph {
    if (graph.edges.length >= targetCount) return graph
    const edges = graph.edges.slice()
    let n = 0
    while (edges.length < targetCount) {
        const base = graph.edges[n % graph.edges.length]
        edges.push({ ...base, id: `${base.id}@${edges.length}` })
        n++
    }
    return { vertices: graph.vertices, edges }
}