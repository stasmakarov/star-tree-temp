import { vertexDroppedByHubRule, computeUndirectedDegrees } from '../graph/hub-filter.js';
import { simpleNameOf } from './search-index.js';
function neighborDirections(graph, focusId) {
    const callers = new Set();
    const callees = new Set();
    for (const e of graph.edges) {
        if (e.kind !== 'calls' || !e.directed)
            continue;
        if (e.to === focusId)
            callers.add(e.from);
        if (e.from === focusId)
            callees.add(e.to);
    }
    const out = new Map();
    for (const id of callers) {
        out.set(id, callees.has(id) ? 'both' : 'caller');
    }
    for (const id of callees) {
        if (!out.has(id))
            out.set(id, 'callee');
    }
    return out;
}
export function buildFocusNeighborhood(fullGraph, focusId, hubsMode, mountedSet) {
    const degrees = computeUndirectedDegrees(fullGraph);
    const dirs = neighborDirections(fullGraph, focusId);
    const callers = [];
    const callees = [];
    const both = [];
    const hiddenHubs = [];
    const row = (fqcn, direction) => {
        const mounted = mountedSet.has(fqcn);
        const d = degrees.get(fqcn) ?? 0;
        const hiddenHub = !mounted && vertexDroppedByHubRule(fqcn, d, hubsMode);
        return {
            fqcn,
            simpleName: simpleNameOf(fqcn),
            direction,
            mounted,
            hiddenHub,
        };
    };
    for (const [fqcn, direction] of dirs) {
        const r = row(fqcn, direction);
        if (r.hiddenHub)
            hiddenHubs.push(r);
        else if (direction === 'both')
            both.push(r);
        else if (direction === 'caller')
            callers.push(r);
        else
            callees.push(r);
    }
    const byName = (a, b) => a.simpleName.localeCompare(b.simpleName);
    callers.sort(byName);
    callees.sort(byName);
    both.sort(byName);
    hiddenHubs.sort(byName);
    return { callers, callees, both, hiddenHubs };
}
