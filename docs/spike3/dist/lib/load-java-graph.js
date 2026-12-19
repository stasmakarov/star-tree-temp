const DATASET_FILES = {
    beans: {
        graph: '/docs/spike3/data/spring-beans.graph.json',
        meta: '/docs/spike3/data/spring-beans.meta.json',
    },
    core: {
        graph: '/docs/spike3/data/spring-core.graph.json',
        meta: '/docs/spike3/data/spring-core.meta.json',
    },
    'core-beans': {
        graph: '/docs/spike3/data/spring-core-beans.graph.json',
        meta: '/docs/spike3/data/spring-core-beans.meta.json',
    },
    full: {
        graph: '/docs/spike3/data/spring-core-beans-context.graph.json',
        meta: '/docs/spike3/data/spring-core-beans-context.meta.json',
    },
};
export function parseDatasetId(raw) {
    if (raw === 'beans' || raw === 'core' || raw === 'core-beans' || raw === 'full')
        return raw;
    return 'beans';
}
export async function loadDataset(dataset) {
    const paths = DATASET_FILES[dataset];
    const [gRes, mRes] = await Promise.all([fetch(paths.graph), fetch(paths.meta)]);
    if (!gRes.ok)
        throw new Error(`load graph ${dataset}: ${gRes.status}`);
    if (!mRes.ok)
        throw new Error(`load meta ${dataset}: ${mRes.status}`);
    const graph = await gRes.json();
    const meta = await mRes.json();
    return { graph, meta };
}
