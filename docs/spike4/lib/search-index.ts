import type { Graph } from '../graph/types.js'
import type { HubsMode } from '../graph/hub-filter.js'
import { vertexDroppedByHubRule, computeUndirectedDegrees } from '../graph/hub-filter.js'

export type SearchHitStatus = 'mounted' | 'hidden-hub' | 'disconnected'

export interface SearchHit {
    fqcn: string
    simpleName: string
    status: SearchHitStatus
}

export function simpleNameOf(fqcn: string): string {
    const i = fqcn.lastIndexOf('.')
    return i >= 0 ? fqcn.slice(i + 1) : fqcn
}

export class ClassSearchIndex {
    readonly entries: { fqcn: string, simpleName: string, lowerFqcn: string, lowerSimple: string }[]
    private degrees: Map<string, number>

    constructor(private fullGraph: Graph) {
        this.degrees = computeUndirectedDegrees(fullGraph)
        this.entries = fullGraph.vertices.map(v => ({
            fqcn: v.id,
            simpleName: v.label || simpleNameOf(v.id),
            lowerFqcn: v.id.toLowerCase(),
            lowerSimple: (v.label || simpleNameOf(v.id)).toLowerCase(),
        })).sort((a, b) => a.fqcn.localeCompare(b.fqcn))
    }

    search(query: string, limit = 40): SearchHit[] {
        const q = query.trim().toLowerCase()
        if (!q) return []
        const exactSimple: SearchHit[] = []
        const exactFqcn: SearchHit[] = []
        const other: SearchHit[] = []
        for (const e of this.entries) {
            if (e.lowerSimple === q || e.simpleName.toLowerCase() === q) {
                exactSimple.push({ fqcn: e.fqcn, simpleName: e.simpleName, status: 'mounted' })
                continue
            }
            if (e.lowerFqcn === q) {
                exactFqcn.push({ fqcn: e.fqcn, simpleName: e.simpleName, status: 'mounted' })
                continue
            }
            if (!e.lowerFqcn.includes(q) && !e.lowerSimple.includes(q)) continue
            other.push({ fqcn: e.fqcn, simpleName: e.simpleName, status: 'mounted' })
        }
        const hits = [...exactSimple, ...exactFqcn, ...other]
        return hits.slice(0, limit)
    }

    classify(
        fqcn: string,
        hubsMode: HubsMode,
        mountedSet: Set<string>,
        disconnectedAfterFilter: string[],
    ): SearchHitStatus {
        if (mountedSet.has(fqcn)) return 'mounted'
        if (disconnectedAfterFilter.includes(fqcn)) return 'disconnected'
        const d = this.degrees.get(fqcn) ?? 0
        if (vertexDroppedByHubRule(fqcn, d, hubsMode)) return 'hidden-hub'
        return 'disconnected'
    }

    searchWithStatus(
        query: string,
        hubsMode: HubsMode,
        mountedSet: Set<string>,
        disconnectedAfterFilter: string[],
        limit = 40,
    ): SearchHit[] {
        return this.search(query, limit).map(h => ({
            ...h,
            status: this.classify(h.fqcn, hubsMode, mountedSet, disconnectedAfterFilter),
        }))
    }
}