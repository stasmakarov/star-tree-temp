/** Edge roles for Spike 3 graph overlay (subset of spike2). */
export function edgeRoleRelativeToFocus(focusId, from, to) {
    if (from === focusId)
        return 'outgoing';
    if (to === focusId)
        return 'incoming';
    return 'internal';
}
