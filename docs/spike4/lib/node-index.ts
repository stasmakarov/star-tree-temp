export type GraphIdOf = (node: any) => string | null

/** Rebuilt once after each data load — O(1) lookup by graphId. */
export class GraphNodeIndex {
    private byId = new Map<string, any>()

    rebuild(ht: any, graphIdOf: GraphIdOf): void {
        this.byId.clear()
        if (!ht?.data) return
        ht.data.each((n: any) => {
            const id = graphIdOf(n)
            if (id) this.byId.set(id, n)
        })
    }

    get(id: string): any | null {
        return this.byId.get(id) ?? null
    }

    get size(): number {
        return this.byId.size
    }

    forEach(fn: (node: any, id: string) => void): void {
        for (const [id, node] of this.byId) fn(node, id)
    }
}