function vertexSet(graph) {
    return new Set(graph.vertices.map(v => v.id));
}
/** 1-hop directed neighbors: callees (outgoing) and callers (incoming). Tree root = focus; both roles as children. */
export function projectCodeFocus(graph, focusId) {
    const notes = [];
    const ids = vertexSet(graph);
    if (!ids.has(focusId))
        throw new Error(`focus ${focusId} not in graph`);
    const calleeSet = new Set();
    const callerSet = new Set();
    for (const e of graph.edges) {
        if (e.kind !== 'calls' || !e.directed)
            continue;
        if (e.from === focusId && ids.has(e.to))
            calleeSet.add(e.to);
        else if (e.to === focusId && ids.has(e.from))
            callerSet.add(e.from);
    }
    const byId = new Map(graph.vertices.map(v => [v.id, v]));
    function neighborRoleFor(id) {
        const isCaller = callerSet.has(id);
        const isCallee = calleeSet.has(id);
        if (isCaller && isCallee)
            return 'both';
        if (isCaller)
            return 'caller';
        return 'callee';
    }
    function childNode(id, neighborRole) {
        const v = byId.get(id);
        const prefix = neighborRole === 'caller' ? '← '
            : neighborRole === 'callee' ? '→ '
                : neighborRole === 'both' ? '↔ '
                    : '';
        return {
            name: id,
            data: {
                graphId: id,
                label: prefix + v.label,
                neighborRole,
                shortLabel: v.label,
            },
        };
    }
    const neighborIds = [...new Set([...callerSet, ...calleeSet])].sort();
    const children = neighborIds.map(id => childNode(id, neighborRoleFor(id)));
    const callerOnlyCount = neighborIds.filter(id => neighborRoleFor(id) === 'caller').length;
    const calleeOnlyCount = neighborIds.filter(id => neighborRoleFor(id) === 'callee').length;
    const mutualCount = neighborIds.filter(id => neighborRoleFor(id) === 'both').length;
    const focusVertex = byId.get(focusId);
    const d3Root = {
        name: focusId,
        data: {
            graphId: focusId,
            label: focusVertex.label,
            neighborRole: 'focus',
            shortLabel: focusVertex.label,
        },
        children: children.length ? children : undefined,
    };
    const vertexIds = [focusId, ...neighborIds];
    if (calleeOnlyCount + mutualCount >= 5)
        notes.push(`focus has ${calleeSet.size} direct callees`);
    if (callerOnlyCount + mutualCount >= 5)
        notes.push(`focus has ${callerSet.size} direct callers`);
    if (mutualCount > 0)
        notes.push(`${mutualCount} mutual 2-cycle neighbor(s) with focus (↔)`);
    return { d3Root, focusId, vertexIds, notes };
}
export function edgesForProjection(graph, vertexIds) {
    const inProj = new Set(vertexIds);
    return graph.edges.filter(e => inProj.has(e.from) && inProj.has(e.to));
}
export function edgeRoleRelativeToFocus(focusId, from, to) {
    if (from === focusId)
        return 'outgoing';
    if (to === focusId)
        return 'incoming';
    return 'internal';
}
