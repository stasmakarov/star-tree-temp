const GRAPH_URL = '/docs/spike3/data/spring-core-beans-context.graph.json';
const META_URL = '/docs/spike3/data/spring-core-beans-context.meta.json';
export async function loadSpringContextGraph() {
    const [gRes, mRes] = await Promise.all([fetch(GRAPH_URL), fetch(META_URL)]);
    if (!gRes.ok)
        throw new Error(`load graph: ${gRes.status}`);
    if (!mRes.ok)
        throw new Error(`load meta: ${mRes.status}`);
    const graph = await gRes.json();
    const meta = await mRes.json();
    return { graph, meta };
}
