#!/usr/bin/env node
/**
 * Heuristic class-level CALLS graphs for Spike 3 (Spring Framework slices).
 * Same extraction as Spike 2: imports + capitalized identifiers, last-wins simple names.
 */
import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const outDir = path.join(__dirname, '../data')

const REPO_URL = 'https://github.com/spring-projects/spring-framework'
const REF = 'v7.1.1'
const DEFAULT_CLONE = '/tmp/spike3-datasets/spring-framework'

const SPRING_ROOT = process.env.SPRING_FRAMEWORK_ROOT || DEFAULT_CLONE

const SLICES = [
    {
        id: 'beans',
        roots: ['spring-beans/src/main/java'],
        sessionTreeRoot: 'org.springframework.beans.factory.support.DefaultListableBeanFactory',
        outBase: 'spring-beans',
    },
    {
        id: 'core',
        roots: ['spring-core/src/main/java'],
        sessionTreeRoot: 'org.springframework.util.ClassUtils',
        outBase: 'spring-core',
    },
    {
        id: 'core-beans',
        roots: ['spring-core/src/main/java', 'spring-beans/src/main/java'],
        sessionTreeRoot: 'org.springframework.beans.factory.support.DefaultListableBeanFactory',
        outBase: 'spring-core-beans',
    },
    {
        id: 'full',
        roots: [
            'spring-core/src/main/java',
            'spring-beans/src/main/java',
            'spring-context/src/main/java',
        ],
        sessionTreeRoot: 'org.springframework.context.support.AbstractApplicationContext',
        outBase: 'spring-core-beans-context',
    },
]

function walkJava(root) {
    const files = []
    const rec = (dir) => {
        if (!fs.existsSync(dir)) return
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, ent.name)
            if (ent.isDirectory()) rec(p)
            else if (
                ent.isFile()
                && ent.name.endsWith('.java')
                && ent.name !== 'package-info.java'
                && ent.name !== 'module-info.java'
            ) files.push(p)
        }
    }
    rec(root)
    files.sort()
    return files
}

function fqcnFromFile(file) {
    const text = fs.readFileSync(file, 'utf8')
    const pkg = text.match(/^\s*package\s+([\w.]+)\s*;/m)?.[1]
    const cls = path.basename(file, '.java')
    return pkg ? `${pkg}.${cls}` : null
}

function shortLabel(fqcn) {
    const i = fqcn.lastIndexOf('.')
    return i >= 0 ? fqcn.slice(i + 1) : fqcn
}

function extractRefs(text, idsBySimple) {
    const refs = new Set()
    const values = [...idsBySimple.values()]
    for (const m of text.matchAll(/import\s+([\w.]+)\s*;/g)) {
        const fq = m[1]
        if (idsBySimple.has(fq) || values.includes(fq)) refs.add(fq)
    }
    const skip = new Set(['String', 'Object', 'Class', 'Integer', 'Long', 'Boolean', 'Throwable', 'Exception'])
    for (const m of text.matchAll(/\b([A-Z][\w]*)\b/g)) {
        const s = m[1]
        if (skip.has(s)) continue
        const fq = idsBySimple.get(s)
        if (fq) refs.add(fq)
    }
    return refs
}

function extractGraph(sourceRoots) {
    const files = sourceRoots.flatMap(walkJava)
    const ids = files.map(fqcnFromFile).filter(Boolean)
    const idSet = new Set(ids)
    const idsBySimple = new Map(ids.map(id => [shortLabel(id), id]))

    const collisionStats = []
    const bySimple = new Map()
    for (const id of ids) {
        const s = shortLabel(id)
        if (!bySimple.has(s)) bySimple.set(s, [])
        bySimple.get(s).push(id)
    }
    for (const [name, list] of bySimple) {
        if (list.length > 1) collisionStats.push({ simpleName: name, count: list.length, fqcn: list.sort() })
    }
    collisionStats.sort((a, b) => b.count - a.count)

    const vertices = ids.map(id => ({ id, label: shortLabel(id) }))
    const edgeSet = new Map()
    for (const file of files) {
        const from = fqcnFromFile(file)
        if (!from) continue
        const text = fs.readFileSync(file, 'utf8')
        for (const to of extractRefs(text, idsBySimple)) {
            if (to === from || !idSet.has(to)) continue
            const key = `${from}\t${to}`
            if (!edgeSet.has(key)) edgeSet.set(key, { from, to })
        }
    }
    let ei = 0
    const edges = [...edgeSet.values()].map(({ from, to }) => ({
        id: `calls-${ei++}`,
        from,
        to,
        directed: true,
        kind: 'calls',
    }))
    return { files, vertices, edges, collisionStats }
}

function undirectedComponents(vertices, edges) {
    const adj = new Map()
    const add = (a, b) => {
        if (!adj.has(a)) adj.set(a, [])
        adj.get(a).push(b)
    }
    for (const e of edges) {
        add(e.from, e.to)
        add(e.to, e.from)
    }
    const seen = new Set()
    const comps = []
    for (const v of vertices) {
        if (seen.has(v.id)) continue
        const q = [v.id]
        seen.add(v.id)
        const ids = []
        while (q.length) {
            const u = q.shift()
            ids.push(u)
            for (const n of adj.get(u) || []) {
                if (!seen.has(n)) {
                    seen.add(n)
                    q.push(n)
                }
            }
        }
        comps.push(ids.sort())
    }
    comps.sort((a, b) => b.length - a.length)
    return comps
}

function bfsDepth(edges, root, allowed) {
    const adj = new Map()
    const add = (a, b) => {
        if (!adj.has(a)) adj.set(a, [])
        adj.get(a).push(b)
    }
    for (const e of edges) {
        if (!allowed.has(e.from) || !allowed.has(e.to)) continue
        add(e.from, e.to)
        add(e.to, e.from)
    }
    const depth = new Map([[root, 0]])
    const q = [root]
    while (q.length) {
        const u = q.shift()
        for (const n of adj.get(u) || []) {
            if (!depth.has(n)) {
                depth.set(n, depth.get(u) + 1)
                q.push(n)
            }
        }
    }
    const hist = {}
    for (const d of depth.values()) hist[d] = (hist[d] || 0) + 1
    const vals = [...depth.values()]
    vals.sort((a, b) => a - b)
    const max = vals.length ? vals[vals.length - 1] : 0
    return { max, histogram: hist, reachable: depth.size }
}

function sliceGraphToLargestWcc(graph) {
    const comps = undirectedComponents(graph.vertices, graph.edges)
    const largest = new Set(comps[0] || [])
    const droppedComponents = comps.slice(1).map(c => ({ size: c.length, vertices: c }))
    const vertices = graph.vertices.filter(v => largest.has(v.id))
    const edges = graph.edges.filter(e => largest.has(e.from) && largest.has(e.to))
    return { vertices, edges, largestWccSize: largest.size, droppedComponents, componentCount: comps.length }
}

function main() {
    if (!fs.existsSync(SPRING_ROOT)) {
        console.error(`Clone Spring Framework first, e.g.:\n  git clone --depth 1 --branch ${REF} ${REPO_URL} ${DEFAULT_CLONE}`)
        process.exit(1)
    }
    const commit = fs.existsSync(path.join(SPRING_ROOT, '.git'))
        ? execSync(`git -C ${SPRING_ROOT} rev-parse HEAD`, { encoding: 'utf8' }).trim()
        : null

    fs.mkdirSync(outDir, { recursive: true })

    for (const slice of SLICES) {
        const sourceRoots = slice.roots.map(r => path.join(SPRING_ROOT, r))
        const raw = extractGraph(sourceRoots)
        const trimmed = sliceGraphToLargestWcc(raw)
        const graph = { vertices: trimmed.vertices, edges: trimmed.edges }

        const graphPath = path.join(outDir, `${slice.outBase}.graph.json`)
        fs.writeFileSync(graphPath, JSON.stringify(graph))

        const allowed = new Set(graph.vertices.map(v => v.id))
        const depth = graph.vertices.some(v => v.id === slice.sessionTreeRoot)
            ? bfsDepth(graph.edges, slice.sessionTreeRoot, allowed)
            : { max: null, histogram: {}, reachable: 0, note: 'sessionTreeRoot not in largest WCC' }

        const meta = {
            sliceId: slice.id,
            repository: REPO_URL,
            ref: REF,
            commit,
            sessionTreeRoot: slice.sessionTreeRoot,
            extractionMethod:
                'extract-java-graph.mjs: per compilation unit, imports + capitalized identifiers resolved to included FQCNs (class-level approximation, last-wins simple names, not full Java type analysis)',
            sourceRoots: slice.roots.map(r => r.replace(/\\/g, '/')),
            rawVertexCount: raw.vertices.length,
            rawEdgeCount: raw.edges.length,
            vertexCount: graph.vertices.length,
            edgeCount: graph.edges.length,
            largestWeakComponentSize: trimmed.largestWccSize,
            weakComponentCount: trimmed.componentCount,
            droppedWeakComponents: trimmed.droppedComponents,
            simpleNameCollisions: raw.collisionStats,
            simpleNameCollisionCount: raw.collisionStats.length,
            spanningTreeDepthFromSessionRoot: depth,
            graphJsonBytes: fs.statSync(graphPath).size,
            generatedAt: new Date().toISOString().slice(0, 10),
        }
        const metaPath = path.join(outDir, `${slice.outBase}.meta.json`)
        fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2))
        console.log(
            `${slice.id}: ${graph.vertices.length} vertices, ${graph.edges.length} edges → ${path.basename(graphPath)}`,
        )
    }
}

main()