/** Rebuilt once after each data load — O(1) lookup by graphId. */
export class GraphNodeIndex {
    constructor() {
        this.byId = new Map();
    }
    rebuild(ht, graphIdOf) {
        this.byId.clear();
        if (!ht?.data)
            return;
        ht.data.each((n) => {
            const id = graphIdOf(n);
            if (id)
                this.byId.set(id, n);
        });
    }
    get(id) {
        return this.byId.get(id) ?? null;
    }
    get size() {
        return this.byId.size;
    }
    forEach(fn) {
        for (const [id, node] of this.byId)
            fn(node, id);
    }
}
