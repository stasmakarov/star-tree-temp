import { vertexDroppedByHubRule, computeUndirectedDegrees } from '../graph/hub-filter.js';
export function simpleNameOf(fqcn) {
    const i = fqcn.lastIndexOf('.');
    return i >= 0 ? fqcn.slice(i + 1) : fqcn;
}
export class ClassSearchIndex {
    constructor(fullGraph) {
        this.fullGraph = fullGraph;
        this.degrees = computeUndirectedDegrees(fullGraph);
        this.entries = fullGraph.vertices.map(v => ({
            fqcn: v.id,
            simpleName: v.label || simpleNameOf(v.id),
            lowerFqcn: v.id.toLowerCase(),
            lowerSimple: (v.label || simpleNameOf(v.id)).toLowerCase(),
        })).sort((a, b) => a.fqcn.localeCompare(b.fqcn));
    }
    search(query, limit = 40) {
        const q = query.trim().toLowerCase();
        if (!q)
            return [];
        const exactSimple = [];
        const exactFqcn = [];
        const other = [];
        for (const e of this.entries) {
            if (e.lowerSimple === q || e.simpleName.toLowerCase() === q) {
                exactSimple.push({ fqcn: e.fqcn, simpleName: e.simpleName, status: 'mounted' });
                continue;
            }
            if (e.lowerFqcn === q) {
                exactFqcn.push({ fqcn: e.fqcn, simpleName: e.simpleName, status: 'mounted' });
                continue;
            }
            if (!e.lowerFqcn.includes(q) && !e.lowerSimple.includes(q))
                continue;
            other.push({ fqcn: e.fqcn, simpleName: e.simpleName, status: 'mounted' });
        }
        const hits = [...exactSimple, ...exactFqcn, ...other];
        return hits.slice(0, limit);
    }
    classify(fqcn, hubsMode, mountedSet, disconnectedAfterFilter) {
        if (mountedSet.has(fqcn))
            return 'mounted';
        if (disconnectedAfterFilter.includes(fqcn))
            return 'disconnected';
        const d = this.degrees.get(fqcn) ?? 0;
        if (vertexDroppedByHubRule(fqcn, d, hubsMode))
            return 'hidden-hub';
        return 'disconnected';
    }
    searchWithStatus(query, hubsMode, mountedSet, disconnectedAfterFilter, limit = 40) {
        return this.search(query, limit).map(h => ({
            ...h,
            status: this.classify(h.fqcn, hubsMode, mountedSet, disconnectedAfterFilter),
        }));
    }
}
