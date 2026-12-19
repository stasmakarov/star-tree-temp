import type { ClassSearchIndex } from './search-index.js'
import type { HubsMode } from '../graph/hub-filter.js'

export function closeSearchDropdown(): void {
    const dropdown = document.getElementById('search-dropdown')
    if (dropdown) dropdown.classList.remove('open')
}

export function resolveSearchJumpTarget(
    searchIndex: ClassSearchIndex,
    query: string,
    hubsMode: HubsMode,
    mountedSet: Set<string>,
    disconnectedAfterFilter: string[],
    limit = 12,
): { fqcn: string, status: 'mounted' | 'hidden-hub' | 'disconnected' } | null {
    const hits = searchIndex.searchWithStatus(
        query, hubsMode, mountedSet, disconnectedAfterFilter, limit,
    )
    return hits[0] ?? null
}