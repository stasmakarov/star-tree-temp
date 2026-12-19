export function closeSearchDropdown() {
    const dropdown = document.getElementById('search-dropdown');
    if (dropdown)
        dropdown.classList.remove('open');
}
export function resolveSearchJumpTarget(searchIndex, query, hubsMode, mountedSet, disconnectedAfterFilter, limit = 12) {
    const hits = searchIndex.searchWithStatus(query, hubsMode, mountedSet, disconnectedAfterFilter, limit);
    return hits[0] ?? null;
}
