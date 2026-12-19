#!/usr/bin/env node
/**
 * Spike 3 stress capture: mount + navigation per slice, diagnostic matrix on full (Chromium).
 */
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('../../../test/node_modules/@playwright/test')
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const spike3Root = join(repoRoot, 'docs/spike3')
const obsPath = join(spike3Root, 'reports', 'observations.json')
const shotsDir = join(spike3Root, 'reports', 'screenshots')
const port = 4180
const base = `http://localhost:${port}`

const SLICES = ['beans', 'core', 'core-beans', 'full']
const HUB_TARGET = 'org.springframework.util.Assert'
const MOUNT_TIMEOUT = { beans: 90_000, core: 120_000, 'core-beans': 150_000, full: 180_000 }
const NAV_CLICK_TIMEOUT = 60_000

const FULL_DIAGNOSTICS = [
    { label: 'edges-focus', edges: 'focus', nodes: 'all', labels: 'on' },
    { label: 'edges-tree', edges: 'tree', nodes: 'all', labels: 'on' },
    { label: 'edges-none', edges: 'none', nodes: 'all', labels: 'on' },
    { label: 'nodes-culled', edges: 'all', nodes: 'culled', labels: 'on' },
    { label: 'labels-off', edges: 'all', nodes: 'all', labels: 'off' },
]

mkdirSync(shotsDir, { recursive: true })

function startServer() {
    return new Promise((resolve, reject) => {
        const child = spawn('node', ['serve.mjs', String(port)], {
            cwd: join(repoRoot, 'test'),
            stdio: ['ignore', 'pipe', 'pipe'],
        })
        let resolved = false
        const tryReady = async () => {
            try {
                const r = await fetch(`${base}/test/harness.html`)
                if (r.ok && !resolved) {
                    resolved = true
                    resolve(child)
                }
            } catch { /* retry */ }
        }
        const iv = setInterval(tryReady, 250)
        child.on('error', reject)
        setTimeout(() => {
            if (!resolved) {
                clearInterval(iv)
                reject(new Error('server timeout'))
            }
        }, 30_000)
        child.stdout?.on('data', () => tryReady().then(() => clearInterval(iv)))
    })
}

function buildUrl(dataset, diag = { edges: 'all', nodes: 'all', labels: 'on' }) {
    const q = new URLSearchParams({
        mode: 'code',
        dataset,
        edges: diag.edges,
        nodes: diag.nodes,
        labels: diag.labels,
    })
    return `${base}/docs/spike3/harness/index.html?${q}`
}

async function waitHarness(page, timeoutMs) {
    try {
        await page.waitForFunction(
            () => document.body.getAttribute('data-spike3-done') === '1'
                || document.body.getAttribute('data-spike3-error') === '1',
            { timeout: timeoutMs },
        )
    } catch {
        return { failed: true, phase: 'mount', timeoutMs }
    }
    const err = await page.evaluate(() => document.body.getAttribute('data-spike3-error'))
    if (err === '1') {
        const msg = await page.evaluate(() => window.spike3Results?.error || 'spike3 error')
        return { failed: true, phase: 'mount', error: msg }
    }
    return null
}

async function clickGraphId(page, graphId) {
    const cap = await page.evaluate((id) => window.spike3.captionForGraphId(id), graphId)
    const capVis = cap && await page.evaluate((id) => window.spike3.isCaptionVisible(id), graphId)
    if (capVis) {
        const esc = cap.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const label = page.locator('#tree text.caption').filter({ hasText: new RegExp(`^${esc}$`) })
        await label.first().waitFor({ state: 'visible', timeout: NAV_CLICK_TIMEOUT })
        const box = await label.first().boundingBox()
        if (!box) throw new Error(`no caption box for ${graphId}`)
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    } else {
        const pt = await page.evaluate((id) => window.spike3.diskClickTarget(id), graphId)
        if (!pt) throw new Error(`no disk for ${graphId}`)
        await page.mouse.click(pt.x, pt.y)
    }
    await page.waitForFunction(
        (id) => window.spike3.getFocusId() === id && window.spike3.getCenterGraphId() === id,
        graphId,
        { timeout: NAV_CLICK_TIMEOUT },
    )
}

async function reachTarget(page, targetId, maxIntermediates = 8) {
    let intermediates = 0
    while (intermediates <= maxIntermediates) {
        const visible = await page.evaluate((id) => window.spike3.isTargetVisible(id), targetId)
        if (visible) {
            await clickGraphId(page, targetId)
            return { clicksToReach: intermediates + 1, intermediates }
        }
        if (intermediates >= maxIntermediates) {
            await clickGraphId(page, targetId)
            return { clicksToReach: intermediates + 1, intermediates }
        }
        const focus = await page.evaluate(() => window.spike3.getFocusId())
        const path = await page.evaluate(
            ({ from, to }) => window.spike3.treePathToward(from, to),
            { from: focus, to: targetId },
        )
        const idx = path.indexOf(focus)
        const nextId = path[idx + 1]
        if (!nextId) throw new Error(`no path from ${focus} to ${targetId}`)
        await clickGraphId(page, nextId)
        intermediates++
    }
    throw new Error(`unreachable ${targetId}`)
}

function summarizeNeighborBuckets(buckets) {
    if (!buckets) return null
    const fmt = (b) => b ? `near ${b.near}, periph ${b.peripheral}, unlab ${b.unlabeled}, unmeas ${b.unmeasurable}` : null
    return {
        tree: buckets.tree,
        crossLink: buckets.crossLink,
        total: buckets.total,
        text: `tree(${fmt(buckets.tree)}); cross(${fmt(buckets.crossLink)})`,
    }
}

async function collectMount(page) {
    return page.evaluate(() => {
        const m = window.spike3.mountMetrics()
        return {
            modeCMountMs: m.modeCMountMs,
            dataNodeCount: m.dataNodeCount,
            visibleNodes: m.visibleNodes,
            visibleLabels: m.visibleLabels,
            visibleEdgePaths: m.visibleEdgePaths,
            dom: m.dom,
        }
    })
}

async function runSlice(page, dataset) {
    const url = buildUrl(dataset)
    await page.goto(url)
    const fail = await waitHarness(page, MOUNT_TIMEOUT[dataset])
    if (fail) {
        return { dataset, diagnostics: { edges: 'all', nodes: 'all', labels: 'on' }, ...fail }
    }
    const mount = await collectMount(page)
    const metaFiles = {
        beans: 'spring-beans.meta.json',
        core: 'spring-core.meta.json',
        'core-beans': 'spring-core-beans.meta.json',
        full: 'spring-core-beans-context.meta.json',
    }
    const metaPath = join(spike3Root, 'data', metaFiles[dataset])
    const meta = JSON.parse(readFileSync(metaPath, 'utf8'))

    const chain = await page.evaluate((maxD) => window.spike3.buildNavigationChain(maxD), 4)
    const targets = [...chain]
    if (dataset === 'full' || dataset === 'core-beans' || dataset === 'core') {
        if (!targets.includes(HUB_TARGET)) targets.push(HUB_TARGET)
    }

    const steps = []
    for (const target of targets.slice(1)) {
        try {
            await reachTarget(page, target)
            const sample = await page.evaluate(async (id) => window.spike3.navigate(id), target)
            steps.push({
                targetId: target,
                ...sample,
                neighborSummary: summarizeNeighborBuckets(sample.neighborBuckets),
                neighborBuckets: undefined,
            })
        } catch (e) {
            steps.push({ targetId: target, failed: true, phase: 'navigation', error: String(e.message || e) })
        }
    }

    const shotName = `slice-${dataset}-focus.png`
    await page.screenshot({ path: join(shotsDir, shotName), fullPage: false })

    return {
        dataset,
        meta: {
            sessionTreeRoot: meta.sessionTreeRoot,
            vertexCount: meta.vertexCount,
            edgeCount: meta.edgeCount,
            largestWeakComponentSize: meta.largestWeakComponentSize,
            simpleNameCollisionCount: meta.simpleNameCollisionCount,
            spanningTreeDepthFromSessionRoot: meta.spanningTreeDepthFromSessionRoot,
        },
        diagnostics: { edges: 'all', nodes: 'all', labels: 'on' },
        mount,
        navigationChain: chain,
        steps,
        screenshot: shotName,
    }
}

async function runDiagnostic(page, cfg) {
    const url = buildUrl('full', cfg)
    await page.goto(url)
    const fail = await waitHarness(page, 180_000)
    if (fail) {
        return { config: cfg, label: cfg.label, ...fail }
    }
    const mount = await collectMount(page)
    const chain = await page.evaluate(() => window.spike3.buildNavigationChain(4))
    const gotoTarget = chain[Math.min(2, chain.length - 1)]
    let goto = null
    try {
        if (gotoTarget && gotoTarget !== chain[0]) {
            goto = await page.evaluate(async (id) => window.spike3.navigate(id), gotoTarget)
        }
    } catch (e) {
        goto = { failed: true, phase: 'diagnostic-goto', error: String(e.message || e) }
    }
    return {
        label: cfg.label,
        config: { edges: cfg.edges, nodes: cfg.nodes, labels: cfg.labels },
        mount,
        gotoSample: goto,
    }
}

async function main() {
    const server = await startServer()
    const browser = await chromium.launch()
    const context = await browser.newContext({ viewport: { width: 900, height: 900 } })
    const page = await context.newPage()

    const slices = {}
    for (const ds of SLICES) {
        console.log('slice', ds)
        slices[ds] = await runSlice(page, ds)
    }

    const fullDiagnostics = []
    for (const cfg of FULL_DIAGNOSTICS) {
        console.log('diagnostic', cfg.label)
        fullDiagnostics.push(await runDiagnostic(page, cfg))
    }

    await page.screenshot({
        path: join(shotsDir, 'full-default-mount.png'),
        fullPage: false,
    })

    const obs = {
        generatedAt: new Date().toISOString(),
        environment: { browser: 'chromium', viewport: { width: 900, height: 900 } },
        slices,
        fullDiagnostics,
        baselineFullMount: slices.full?.mount ?? null,
    }
    writeFileSync(obsPath, JSON.stringify(obs, null, 2))
    console.log('Wrote', obsPath)

    await browser.close()
    server.kill()

    const { spawnSync } = await import('node:child_process')
    const regen = spawnSync('node', ['docs/spike3/tools/render-report-section.mjs'], { cwd: repoRoot, stdio: 'inherit' })
    if (regen.status !== 0) process.exit(regen.status ?? 1)
}

main().catch(e => {
    console.error(e)
    process.exit(1)
})