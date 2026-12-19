#!/usr/bin/env node
/**
 * Spike 4 UX capture: BEFORE/AFTER scenarios, probes, screenshots.
 */
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('../../../test/node_modules/@playwright/test')
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const spike4Root = join(repoRoot, 'docs/spike4')
const obsPath = join(spike4Root, 'reports', 'observations.json')
const shotsDir = join(spike4Root, 'reports', 'screenshots')
const port = 4180
const base = `http://localhost:${port}`

const AAC = 'org.springframework.context.support.AbstractApplicationContext'
const DLBF = 'org.springframework.beans.factory.support.DefaultListableBeanFactory'
const DOMAIN_CHAIN = [
    AAC,
    'org.springframework.context.support.PostProcessorRegistrationDelegate',
    DLBF,
    'org.springframework.beans.factory.config.BeanDefinition',
    'org.springframework.beans.factory.support.AbstractAutowireCapableBeanFactory',
    'org.springframework.beans.factory.support.ConstructorResolver',
]

const MOUNT_TIMEOUT = 180_000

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

function buildUrl(cfg) {
    const q = new URLSearchParams({
        mode: 'code',
        edges: cfg.edges,
        hubs: cfg.hubs,
        labels: cfg.labels,
        nodes: cfg.nodes || 'all',
    })
    return `${base}/docs/spike4/harness/index.html?${q}`
}

async function waitHarness(page) {
    await page.waitForFunction(
        () => document.body.getAttribute('data-spike4-done') === '1'
            || document.body.getAttribute('data-spike4-error') === '1',
        { timeout: MOUNT_TIMEOUT },
    )
    const err = await page.evaluate(() => document.body.getAttribute('data-spike4-error'))
    if (err === '1') {
        const msg = await page.evaluate(() => window.spike4Results?.error || 'spike4 error')
        throw new Error(msg)
    }
}

async function heapMb(page) {
    return page.evaluate(() => {
        const m = performance.memory?.usedJSHeapSize
        return typeof m === 'number' ? m / (1024 * 1024) : null
    })
}

async function collectMount(page) {
    const m = await page.evaluate(() => window.spike4.mountMetrics())
    const heap = await heapMb(page)
    if (m.dom && heap != null) m.dom.jsHeapUsedMb = heap
    return m
}

async function clickGraphId(page, graphId) {
    const pt = await page.evaluate((id) => window.spike4.diskClickTarget(id), graphId)
    if (!pt) return { ok: false, reason: 'unclickable-no-disk' }
    await page.mouse.click(pt.x, pt.y)
    await page.waitForFunction(
        (id) => window.spike4.getFocusId() === id,
        graphId,
        { timeout: 30_000 },
    )
    return { ok: true }
}

async function navigateApi(page, graphId) {
    return page.evaluate(async (id) => {
        const s = await window.spike4.navigate(id)
        return {
            ...s,
            mechanism: window.spike4.getLastMechanism(),
            rebuildCount: window.spike4.getRebuildCount(),
            missingNeighbors: window.spike4.getMissingNeighbors(),
            labeledDirectNeighbors: window.spike4.labeledDirectNeighbors(),
            hiddenHubsConnected: window.spike4.hiddenHubsConnectedCount(),
            heapMb: performance.memory?.usedJSHeapSize
                ? performance.memory.usedJSHeapSize / (1024 * 1024) : null,
        }
    }, graphId)
}

async function searchJump(page, query) {
    return page.evaluate(async (q) => {
        const idx = q.toLowerCase()
        const hits = [] // harness search internal — use navigate by fqcn param
        void hits
        const s = await window.spike4.searchJump(q)
        if (s.error) return s
        return {
            ...s,
            rebuildCount: window.spike4.getRebuildCount(),
            mechanism: window.spike4.getLastMechanism(),
        }
    }, query)
}

async function runScenario(page, name, cfg) {
    await page.goto(buildUrl(cfg))
    await waitHarness(page)
    const mount = await collectMount(page)
    const mountMs = mount.modeCMountMs
    return { name, config: cfg, mountMs, mount }
}

async function depthWalk(page, maxDepth) {
    const chain = await page.evaluate((d) => window.spike4.buildNavigationChain(d), maxDepth)
    const steps = []
    for (const id of chain.slice(1)) {
        steps.push(await navigateApi(page, id))
    }
    return { chain, steps }
}

async function hubProbe(page, focusId) {
    await navigateApi(page, focusId)
    return page.evaluate(() => ({
        focusId: window.spike4.getFocusId(),
        missingNeighbors: window.spike4.getMissingNeighbors(),
        labeledDirectNeighbors: window.spike4.labeledDirectNeighbors(),
        hiddenHubsConnected: window.spike4.hiddenHubsConnectedCount(),
        rebuildCount: window.spike4.getRebuildCount(),
        mechanism: window.spike4.getLastMechanism(),
    }))
}

async function main() {
    let obs = {}
    if (existsSync(obsPath)) {
        try { obs = JSON.parse(readFileSync(obsPath, 'utf8')) } catch { /* */ }
    }

    const server = await startServer()
    const browser = await chromium.launch({ args: ['--enable-precise-memory-info'] })
    const context = await browser.newContext({ viewport: { width: 1280, height: 960 } })
    const page = await context.newPage()

    const beforeCfg = { hubs: 'show', edges: 'focus', labels: 'default', nodes: 'all' }
    const afterCfg = { hubs: 'hide', edges: 'focus', labels: 'priority', nodes: 'all' }
    const refCfg = { hubs: 'show', edges: 'all', labels: 'default', nodes: 'all' }

    const scenarios = {}
    console.log('scenario BEFORE')
    scenarios.before = await runScenario(page, 'before', beforeCfg)
    scenarios.before.depthWalk = await depthWalk(page, 4)
    scenarios.before.hubProbeAAC = await hubProbe(page, AAC)
    scenarios.before.hubProbeDLBF = await hubProbe(page, DLBF)
    await page.screenshot({ path: join(shotsDir, 'before-aac-focus.png') })
    await hubProbe(page, DLBF)
    await page.screenshot({ path: join(shotsDir, 'before-dlbf-focus.png') })

    console.log('scenario AFTER')
    scenarios.after = await runScenario(page, 'after', afterCfg)
    scenarios.after.depthWalk = await depthWalk(page, 7)
    scenarios.after.domainChain = []
    for (const id of DOMAIN_CHAIN.slice(1)) {
        scenarios.after.domainChain.push(await navigateApi(page, id))
    }
    scenarios.after.hubProbeAAC = await hubProbe(page, AAC)
    scenarios.after.hubProbeDLBF = await hubProbe(page, DLBF)
    await page.screenshot({ path: join(shotsDir, 'after-aac-focus.png') })
    await hubProbe(page, DLBF)
    await page.screenshot({ path: join(shotsDir, 'after-dlbf-focus.png') })

    const searchAfter = await searchJump(page, DLBF)
    await page.screenshot({ path: join(shotsDir, 'after-search-jump.png') })

    console.log('scenario reference edges=all')
    scenarios.referenceAllEdges = await runScenario(page, 'reference', refCfg)

    const probes = []

    probes.push({
        name: 'depth-walk',
        scenario: 'before',
        steps: scenarios.before.depthWalk.steps.length,
        rebuildCount: scenarios.before.depthWalk.steps.at(-1)?.rebuildCount,
    })
    probes.push({
        name: 'depth-walk',
        scenario: 'after',
        steps: scenarios.after.depthWalk.steps.length,
        rebuildCount: scenarios.after.depthWalk.steps.at(-1)?.rebuildCount,
    })

    for (const label of ['AAC', 'DLBF']) {
        const id = label === 'AAC' ? AAC : DLBF
        probes.push({
            name: `hub-${label}`,
            scenario: 'after',
            focusId: id,
            ...scenarios.after[label === 'AAC' ? 'hubProbeAAC' : 'hubProbeDLBF'],
        })
    }

    probes.push({
        name: 'search-DLBF',
        scenario: 'after',
        ...searchAfter,
        gotoSettleMs: searchAfter.gotoSettleMs,
    })

    for (const q of ['BeanFactory', 'ConstructorResolver', 'Constants']) {
        const r = await page.evaluate(async (query) => {
            await window.spike4.searchJump(
                query === 'Constants'
                    ? 'org.springframework.core.Constants'
                    : query.includes('.')
                        ? query
                        : `org.springframework.beans.factory.${query}`,
            )
            return {
                focusId: window.spike4.getFocusId(),
                mechanism: window.spike4.getLastMechanism(),
                rebuildCount: window.spike4.getRebuildCount(),
            }
        }, q)
        probes.push({ name: `search-${q}`, scenario: 'after', ...r })
    }

    // peripheral: AFTER search succeeds; BEFORE click attempt on peripheral neighbor
    await page.goto(buildUrl(beforeCfg))
    await waitHarness(page)
    await navigateApi(page, AAC)
    const peripheralTarget = await page.evaluate(() => {
        const hood = window.spike4.getNeighborhood()
        const mounted = [...hood.callees, ...hood.callers].filter(r => r.mounted)
        return mounted[0]?.fqcn || null
    })
    let peripheralBefore = { ok: false, reason: 'no-neighbor' }
    if (peripheralTarget) {
        peripheralBefore = await clickGraphId(page, peripheralTarget)
    }
    probes.push({ name: 'peripheral-click', scenario: 'before', target: peripheralTarget, ...peripheralBefore })

    obs = {
        ...obs,
        generatedAt: new Date().toISOString(),
        environment: {
            browser: 'chromium',
            chromiumArgs: ['--enable-precise-memory-info'],
        },
        scenarios,
        probes,
        domainChain: DOMAIN_CHAIN,
        searchJumpAfter: searchAfter,
    }

    writeFileSync(obsPath, JSON.stringify(obs, null, 2))
    console.log('Wrote', obsPath)

    await browser.close()
    server.kill()

    spawnSync('node', ['docs/spike4/tools/analyze-hubs.mjs'], { cwd: repoRoot, stdio: 'inherit' })
    spawnSync('node', ['docs/spike4/tools/render-report-section.mjs'], { cwd: repoRoot, stdio: 'inherit' })
}

main().catch(e => {
    console.error(e)
    process.exit(1)
})