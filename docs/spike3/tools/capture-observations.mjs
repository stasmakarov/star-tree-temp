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
const NAV_CLICK_TIMEOUT = 20_000
const WRONG_NODE_DETECT_MS = 7_000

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

/** Click node disk center (Voronoi / circle), not caption text. */
async function clickGraphId(page, graphId) {
    const focusBefore = await page.evaluate(() => window.spike3.getFocusId())
    const pt = await page.evaluate((id) => window.spike3.diskClickTarget(id), graphId)
    if (!pt) {
        return {
            ok: false,
            reason: 'unclickable-no-disk',
            intended: graphId,
        }
    }
    await page.mouse.click(pt.x, pt.y)

    const t0 = Date.now()
    while (Date.now() - t0 < NAV_CLICK_TIMEOUT) {
        const state = await page.evaluate((id) => ({
            focus: window.spike3.getFocusId(),
            center: window.spike3.getCenterGraphId(),
        }), graphId)

        if (state.focus === graphId && state.center === graphId) {
            return { ok: true, intended: graphId }
        }

        const elapsed = Date.now() - t0
        if (state.focus !== graphId && state.focus !== focusBefore && elapsed >= WRONG_NODE_DETECT_MS) {
            return {
                ok: false,
                reason: 'click-hit-wrong-node',
                intended: graphId,
                landedOn: state.focus,
            }
        }
        if (state.focus === focusBefore && elapsed >= WRONG_NODE_DETECT_MS) {
            return {
                ok: false,
                reason: 'unclickable-crowded-periphery',
                intended: graphId,
                landedOn: null,
            }
        }

        await page.waitForTimeout(50)
    }

    return {
        ok: false,
        reason: 'click-timeout',
        intended: graphId,
        timeoutMs: NAV_CLICK_TIMEOUT,
    }
}

async function reachTarget(page, targetId, maxIntermediates = 8) {
    let intermediates = 0
    while (intermediates <= maxIntermediates) {
        const visible = await page.evaluate((id) => window.spike3.isTargetVisible(id), targetId)
        if (visible) {
            const r = await clickGraphId(page, targetId)
            if (!r.ok) return { ...r, clicksToReach: intermediates + 1, intermediates }
            return { ok: true, clicksToReach: intermediates + 1, intermediates }
        }
        if (intermediates >= maxIntermediates) {
            const r = await clickGraphId(page, targetId)
            return { ok: r.ok, ...r, clicksToReach: intermediates + 1, intermediates }
        }
        const focus = await page.evaluate(() => window.spike3.getFocusId())
        const path = await page.evaluate(
            ({ from, to }) => window.spike3.treePathToward(from, to),
            { from: focus, to: targetId },
        )
        const idx = path.indexOf(focus)
        const nextId = path[idx + 1]
        if (!nextId) throw new Error(`no path from ${focus} to ${targetId}`)
        const hop = await clickGraphId(page, nextId)
        if (!hop.ok) return { ...hop, clicksToReach: intermediates + 1, intermediates }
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
            const sample = await page.evaluate(
                async (id) => window.spike3.measureStepNavigate(id),
                target,
            )
            const disk = await page.evaluate((id) => ({
                visible: window.spike3.isTargetVisible(id),
                pt: window.spike3.diskClickTarget(id),
            }), target)
            steps.push({
                targetId: target,
                ...sample,
                neighborSummary: summarizeNeighborBuckets(sample.neighborBuckets),
                neighborBuckets: undefined,
                diskClickReach: {
                    ok: !!disk.pt && disk.visible,
                    reason: !disk.visible ? 'not-visible-in-view' : (!disk.pt ? 'unclickable-no-disk' : 'disk-target-resolved'),
                    intended: target,
                },
            })
        } catch (e) {
            steps.push({ targetId: target, failed: true, phase: 'navigation', error: String(e.message || e) })
        }
    }

    const diskClickProbes = []
    if (dataset === 'beans' || dataset === 'full') {
        const clickProbeTargets = [
            'org.springframework.beans.BeansException',
            'org.springframework.beans.AbstractNestablePropertyAccessor',
        ]
        for (const probeId of clickProbeTargets) {
            const focusBefore = await page.evaluate(() => window.spike3.getFocusId())
            const path = await page.evaluate(
                ({ from, to }) => window.spike3.treePathToward(from, to),
                { from: focusBefore, to: probeId },
            )
            if (!path.length || path[path.length - 1] !== probeId) {
                diskClickProbes.push({
                    probeId,
                    focusBefore,
                    ok: false,
                    reason: 'no-spanning-path',
                })
                continue
            }
            try {
                const hop = await reachTarget(page, probeId)
                diskClickProbes.push({ probeId, focusBefore, ...hop })
            } catch (e) {
                diskClickProbes.push({
                    probeId,
                    focusBefore,
                    ok: false,
                    reason: 'reach-error',
                    error: String(e.message || e),
                })
            }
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
        diskClickProbes,
        screenshot: shotName,
    }
}

async function runDiagnostic(page, cfg) {
    const url = buildUrl('full', cfg)
    await page.goto(url)
    const fail = await waitHarness(page, 180_000)
    if (fail) {
        return { label: cfg.label, config: cfg, ...fail }
    }
    const mount = await collectMount(page)
    const chain = await page.evaluate(() => window.spike3.buildNavigationChain(4))
    const gotoTarget = chain[Math.min(2, chain.length - 1)]
    let goto = null
    try {
        if (gotoTarget && gotoTarget !== chain[0]) {
            goto = await page.evaluate(
                async (id) => window.spike3.measureStepNavigate(id),
                gotoTarget,
            )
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

async function screenshotFullFocus(page) {
    const url = buildUrl('full', { edges: 'focus', nodes: 'all', labels: 'on' })
    await page.goto(url)
    const fail = await waitHarness(page, 180_000)
    if (fail) return fail
    const chain = await page.evaluate(() => window.spike3.buildNavigationChain(2))
    const tgt = chain[chain.length - 1]
    if (tgt && tgt !== chain[0]) {
        await page.evaluate(async (id) => window.spike3.measureStepNavigate(id), tgt)
    }
    await page.screenshot({ path: join(shotsDir, 'full-edges-focus.png'), fullPage: false })
    return null
}

async function main() {
    const server = await startServer()
    const browser = await chromium.launch({
        args: ['--enable-precise-memory-info'],
    })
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

    await page.goto(buildUrl('full'))
    await waitHarness(page, 180_000)
    await page.screenshot({
        path: join(shotsDir, 'full-default-mount.png'),
        fullPage: false,
    })

    const focusShotErr = await screenshotFullFocus(page)
    if (focusShotErr) console.warn('full-edges-focus screenshot failed', focusShotErr)

    const obs = {
        generatedAt: new Date().toISOString(),
        environment: {
            browser: 'chromium',
            chromiumArgs: ['--enable-precise-memory-info'],
            viewport: { width: 900, height: 900 },
        },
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