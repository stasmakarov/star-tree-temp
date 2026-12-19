import type { Graph } from '../graph/types.js'
import { vertexDroppedByHubRule, computeUndirectedDegrees } from '../graph/hub-filter.js'
import type { HubsMode } from '../graph/hub-filter.js'
import { simpleNameOf } from './search-index.js'

export type NeighborDirection = 'caller' | 'callee' | 'both'

export interface NeighborRow {
    fqcn: string
    simpleName: string
    direction: NeighborDirection
    mounted: boolean
    hiddenHub: boolean
}

function neighborDirections(graph: Graph, focusId: string): Map<string, NeighborDirection> {
    const callers = new Set<string>()
    const callees = new Set<string>()
    for (const e of graph.edges) {
        if (e.kind !== 'calls' || !e.directed) continue
        if (e.to === focusId) callers.add(e.from)
        if (e.from === focusId) callees.add(e.to)
    }
    const out = new Map<string, NeighborDirection>()
    for (const id of callers) {
        out.set(id, callees.has(id) ? 'both' : 'caller')
    }
    for (const id of callees) {
        if (!out.has(id)) out.set(id, 'callee')
    }
    return out
}

export interface FocusNeighborhood {
    callers: NeighborRow[]
    callees: NeighborRow[]
    both: NeighborRow[]
    hiddenHubs: NeighborRow[]
}

export function buildFocusNeighborhood(
    fullGraph: Graph,
    focusId: string,
    hubsMode: HubsMode,
    mountedSet: Set<string>,
): FocusNeighborhood {
    const degrees = computeUndirectedDegrees(fullGraph)
    const dirs = neighborDirections(fullGraph, focusId)
    const callers: NeighborRow[] = []
    const callees: NeighborRow[] = []
    const both: NeighborRow[] = []
    const hiddenHubs: NeighborRow[] = []

    const row = (fqcn: string, direction: NeighborDirection): NeighborRow => {
        const mounted = mountedSet.has(fqcn)
        const d = degrees.get(fqcn) ?? 0
        const hiddenHub = !mounted && vertexDroppedByHubRule(fqcn, d, hubsMode)
        return {
            fqcn,
            simpleName: simpleNameOf(fqcn),
            direction,
            mounted,
            hiddenHub,
        }
    }

    for (const [fqcn, direction] of dirs) {
        const r = row(fqcn, direction)
        if (r.hiddenHub) hiddenHubs.push(r)
        else if (direction === 'both') both.push(r)
        else if (direction === 'caller') callers.push(r)
        else callees.push(r)
    }

    const byName = (a: NeighborRow, b: NeighborRow) => a.simpleName.localeCompare(b.simpleName)
    callers.sort(byName)
    callees.sort(byName)
    both.sort(byName)
    hiddenHubs.sort(byName)

    return { callers, callees, both, hiddenHubs }
}