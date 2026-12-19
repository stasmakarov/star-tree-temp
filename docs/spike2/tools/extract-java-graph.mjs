#!/usr/bin/env node
/**
 * One-off class-level CALLS graph from Apache Commons Lang Java sources.
 * Approximate: import + simple name references in compilation unit.
 * Usage: COMMONS_LANG_ROOT=/path/to/commons-lang node docs/spike2/tools/extract-java-graph.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../../..')
const outJson = path.join(__dirname, '../data/java-graph.json')
const outMeta = path.join(__dirname, '../data/java-graph.meta.json')

const COMMONS_LANG_ROOT = process.env.COMMONS_LANG_ROOT || '/tmp/commons-lang'
const REPO_URL = 'https://github.com/apache/commons-lang'
const REF = 'rel/commons-lang-3.17.0'

const PACKAGE_PREFIX = 'org.apache.commons.lang3'
const INCLUDED = [
    { pkg: 'builder', all: true },
    { pkg: 'compare', all: true },
    { pkg: 'concurrent', max: 22 },
]

function listJavaFiles() {
    const files = []
    const src = path.join(COMMONS_LANG_ROOT, 'src/main/java/org/apache/commons/lang3')
    for (const spec of INCLUDED) {
        const dir = path.join(src, spec.pkg)
        let list = fs.readdirSync(dir).filter(f => f.endsWith('.java') && f !== 'package-info.java').sort()
        if (spec.max) list = list.slice(0, spec.max)
        for (const f of list) files.push(path.join(dir, f))
    }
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
    for (const m of text.matchAll(/import\s+([\w.]+)\s*;/g)) {
        const fq = m[1]
        if (idsBySimple.has(fq) || [...idsBySimple.values()].includes(fq)) refs.add(fq)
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

function main() {
    const files = listJavaFiles()
    const ids = files.map(fqcnFromFile).filter(Boolean)
    const idSet = new Set(ids)
    const idsBySimple = new Map(ids.map(id => [shortLabel(id), id]))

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

    const graph = { vertices, edges }
    fs.mkdirSync(path.dirname(outJson), { recursive: true })
    fs.writeFileSync(outJson, JSON.stringify(graph, null, 2))

    const meta = {
        repository: REPO_URL,
        ref: REF,
        commit: fs.existsSync(path.join(COMMONS_LANG_ROOT, '.git'))
            ? execSync(`git -C ${COMMONS_LANG_ROOT} rev-parse HEAD`, { encoding: 'utf8' }).trim()
            : null,
        extractionMethod: 'Node script extract-java-graph.mjs: per compilation unit, imports + capitalized identifiers resolved to included FQCNs (class-level approximation, not full Java type analysis)',
        packages: INCLUDED.map(s => `${PACKAGE_PREFIX}.${s.pkg}` + (s.max ? ` (first ${s.max} files)` : ' (all)')),
        sourceRoots: files.map(f => path.relative(COMMONS_LANG_ROOT, f).replace(/\\/g, '/')),
        vertexCount: vertices.length,
        edgeCount: edges.length,
        generatedAt: new Date().toISOString().slice(0, 10),
    }
    fs.writeFileSync(outMeta, JSON.stringify(meta, null, 2))
    console.log(`Wrote ${vertices.length} vertices, ${edges.length} edges`)
}

main()