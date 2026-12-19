/** Edge roles for Spike 3 graph overlay (subset of spike2). */

export function edgeRoleRelativeToFocus(focusId: string, from: string, to: string): 'outgoing' | 'incoming' | 'internal' {
    if (from === focusId) return 'outgoing'
    if (to === focusId) return 'incoming'
    return 'internal'
}