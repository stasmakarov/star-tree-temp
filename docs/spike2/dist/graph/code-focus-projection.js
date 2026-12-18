function vertexSet(graph) {
    return new Set(graph.vertices.map(v => v.id));
}
/** 1-hop directed neighbors: callees (outgoing) and callers (incoming). Tree root = focus; both roles as children. */
export function projectCodeFocus(graph, focusId) {
    const notes = [];
    const ids = vertexSet(graph);
    if (!ids.has(focusId))
        throw new Error(`focus ${focusId} not in graph`);
    const callees = [];
    const callers = [];
    for (const e of graph.edges) {
        if (e.kind !== 'calls' || !e.directed)
            continue;
        if (e.from === focusId && ids.has(e.to))
            callees.push(e.to);
        else if (e.to === focusId && ids.has(e.from))
            callers.push(e.from);
    }
    callees.sort();
    callers.sort();
    const uniq = (a) => [...new Set(a)];
    const calleeList = uniq(callees);
    const callerList = uniq(callers);
    const byId = new Map(graph.vertices.map(v => [v.id, v]));
    function childNode(id, neighborRole) {
        const v = byId.get(id);
        const prefix = neighborRole === 'caller' ? '← ' : neighborRole === 'callee' ? '→ ' : '';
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
    const children = [
        ...callerList.map(id => childNode(id, 'caller')),
        ...calleeList.map(id => childNode(id, 'callee')),
    ];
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
    const vertexIds = [focusId, ...callerList, ...calleeList];
    if (calleeList.length >= 5)
        notes.push(`focus has ${calleeList.length} direct callees`);
    if (callerList.length >= 5)
        notes.push(`focus has ${callerList.length} direct callers`);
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
