#!/usr/bin/env node
/**
 * Spike 4 UX capture: BEFORE/AFTER scenarios, probes, screenshots.
 */
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
const require = createRequire(import.meta.url)
const { chromium } = require('../../../test/node_modules/@playwright/test')
import { spawn, spawnSync } from 'node:child_process'
import { writeFileSync, mkdirSync, existsSync } from 'node:fs'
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
const CONSTRUCTOR_RESOLVER = 'org.springframework.beans.factory.support.ConstructorResolver'
const BEAN_FACTORY = 'org.springframework.beans.factory.BeanFactory'
const CONSTANTS = 'org.springframework.core.Constants'
const DOMAIN_CHAIN = [
    AAC,
    'org.springframework.context.support.PostProcessorRegistrationDelegate',
    DLBF,
    'org.springframework.beans.factory.config.BeanDefinition',
    'org.springframework.beans.factory.support.AbstractAutowireCapableBeanFactory',
    CONSTRUCTOR_RESOLVER,
]

const MOUNT_TIMEOUT = 180_000
const VIEWPORT = { width: 1280, height: 960 }

mkdirSync(shotsDir, { recursive: true })

function sha256File(path) {
    const buf = readFileSync(path)
    return createHash('sha256').update(buf).digest('hex')
}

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

async function settleFocus(page, expectedId) {
    await page.waitForFunction(
        (id) => window.spike4.getFocusId() === id && window.spike4.getCenterGraphId() === id,
        expectedId,
        { timeout: 60_000 },
    )
    await page.waitForTimeout(350)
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
    m.mountedVertexCount = await page.evaluate(() => window.spike4.getMountedVertexCount())
    return m
}

async function clickGraphId(page, graphId) {
    const pt = await page.evaluate((id) => window.spike4.diskClickTarget(id), graphId)
    if (!pt) return { ok: false, reason: 'unclickable-no-disk' }
    await page.mouse.click(pt.x, pt.y)
    await settleFocus(page, graphId)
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

async function searchJumpApi(page, query) {
    return page.evaluate(async (q) => {
        const s = await window.spike4.searchJump(q)
        if (s.error) return s
        return {
            ...s,
            rebuildCount: window.spike4.getRebuildCount(),
            mechanism: window.spike4.getLastMechanism(),
            focusId: window.spike4.getFocusId(),
        }
    }, query)
}

async function screenshotAtFocus(page, filePath, expectedFocusId) {
    await settleFocus(page, expectedFocusId)
    await page.screenshot({ path: filePath, fullPage: false })
}

async function runScenario(page, name, cfg) {
    await page.goto(buildUrl(cfg))
    await waitHarness(page)
    const mount = await collectMount(page)
    return { name, config: cfg, mountMs: mount.modeCMountMs, mount }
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
    const r = await navigateApi(page, focusId)
    await settleFocus(page, focusId)
    const panel = await page.evaluate(() => ({
        focusId: window.spike4.getFocusId(),
        missingNeighbors: window.spike4.getMissingNeighbors(),
        labeledDirectNeighbors: window.spike4.labeledDirectNeighbors(),
        hiddenHubsConnected: window.spike4.hiddenHubsConnectedCount(),
        rebuildCount: window.spike4.getRebuildCount(),
        mechanism: window.spike4.getLastMechanism(),
    }))
    return { ...r, ...panel }
}

async function main() {
    let obs = {}
    if (existsSync(obsPath)) {
        try { obs = JSON.parse(readFileSync(obsPath, 'utf8')) } catch { /* */ }
    }

    const server = await startServer()
    const browser = await chromium.launch({ args: ['--enable-precise-memory-info'] })
    const context = await browser.newContext({ viewport: VIEWPORT })
    const page = await context.newPage()

    const beforeCfg = { hubs: 'show', edges: 'focus', labels: 'default', nodes: 'all' }
    const afterCfg = { hubs: 'hide', edges: 'focus', labels: 'priority', nodes: 'all' }
    const refCfg = { hubs: 'show', edges: 'all', labels: 'default', nodes: 'all' }

    const scenarios = {}
    console.log('scenario BEFORE')
    scenarios.before = await runScenario(page, 'before', beforeCfg)
    scenarios.before.depthWalk = await depthWalk(page, 4)
    scenarios.before.hubProbeAAC = await hubProbe(page, AAC)
    await screenshotAtFocus(page, join(shotsDir, 'before-aac-focus.png'), AAC)
    scenarios.before.hubProbeDLBF = await hubProbe(page, DLBF)
    await screenshotAtFocus(page, join(shotsDir, 'before-dlbf-focus.png'), DLBF)

    console.log('scenario AFTER')
    scenarios.after = await runScenario(page, 'after', afterCfg)
    scenarios.after.depthWalk = await depthWalk(page, 7)
    scenarios.after.domainChain = []
    for (const id of DOMAIN_CHAIN.slice(1)) {
        scenarios.after.domainChain.push(await navigateApi(page, id))
    }
    scenarios.after.hubProbeAAC = await hubProbe(page, AAC)
    await screenshotAtFocus(page, join(shotsDir, 'after-aac-focus.png'), AAC)
    scenarios.after.hubProbeDLBF = await hubProbe(page, DLBF)
    await screenshotAtFocus(page, join(shotsDir, 'after-dlbf-focus.png'), DLBF)

    await navigateApi(page, AAC)
    await settleFocus(page, AAC)
    const peripheralMeta = await page.evaluate(() => window.spike4.findPeripheralNeighborTarget(3, 2))
    const peripheralTarget = peripheralMeta?.fqcn ?? null
    let peripheralAfterSearch = { error: 'no-peripheral-target', target: null }
    if (peripheralTarget) {
        peripheralAfterSearch = await searchJumpApi(page, peripheralTarget)
        await screenshotAtFocus(page, join(shotsDir, 'after-search-jump.png'), peripheralTarget)
    } else {
        await page.screenshot({ path: join(shotsDir, 'after-search-jump.png'), fullPage: false })
    }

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

    const searchTargets = [
        { name: 'search-DefaultListableBeanFactory', query: 'DefaultListableBeanFactory' },
        { name: 'search-BeanFactory', query: 'BeanFactory' },
        { name: 'search-ConstructorResolver', query: 'ConstructorResolver' },
        { name: 'search-Constants', query: 'Constants' },
    ]
    await page.goto(buildUrl(afterCfg))
    await waitHarness(page)
    for (const { name, query } of searchTargets) {
        const r = await searchJumpApi(page, query)
        probes.push({ name, scenario: 'after', query, ...r })
    }

    let peripheralBefore = { ok: false, reason: 'no-peripheral-target', target: null }
    await page.goto(buildUrl(beforeCfg))
    await waitHarness(page)
    await navigateApi(page, AAC)
    await settleFocus(page, AAC)
    const peripheralBeforeMeta = await page.evaluate(() => window.spike4.findPeripheralNeighborTarget(3, 2))
    const peripheralBeforeTarget = peripheralBeforeMeta?.fqcn ?? null
    if (peripheralBeforeTarget) {
        peripheralBefore = {
            target: peripheralBeforeTarget,
            diskDiameterPx: peripheralBeforeMeta.diskDiameterPx,
            underThreshold: peripheralBeforeMeta.underThreshold,
            ...(await clickGraphId(page, peripheralBeforeTarget)),
        }
    }
    probes.push({ name: 'peripheral-click', scenario: 'before', ...peripheralBefore })

    probes.push({
        name: 'peripheral-search-jump',
        scenario: 'after',
        target: peripheralTarget,
        ...peripheralAfterSearch,
    })

    probes.push({
        name: 'search-DLBF',
        scenario: 'after',
        ...(await searchJumpApi(page, DLBF)),
    })

    console.log('scenario reference edges=all')
    scenarios.referenceAllEdges = await runScenario(page, 'reference', refCfg)

    const shotHashes = {}
    for (const name of [
        'before-aac-focus.png',
        'before-dlbf-focus.png',
        'after-aac-focus.png',
        'after-dlbf-focus.png',
        'after-search-jump.png',
    ]) {
        const p = join(shotsDir, name)
        shotHashes[name] = sha256File(p)
    }
    const uniqueHashes = new Set(Object.values(shotHashes))
    if (uniqueHashes.size !== Object.keys(shotHashes).length) {
        console.warn('Screenshot hash collision:', shotHashes)
    }

    obs = {
        ...obs,
        generatedAt: new Date().toISOString(),
        environment: {
            browser: 'chromium',
            chromiumArgs: ['--enable-precise-memory-info'],
            viewport: VIEWPORT,
        },
        scenarios,
        probes,
        domainChain: DOMAIN_CHAIN,
        peripheralTarget,
        peripheralMeta,
        screenshotSha256: shotHashes,
        searchJumpAfter: peripheralAfterSearch,
    }

    writeFileSync(obsPath, JSON.stringify(obs, null, 2))
    console.log('Wrote', obsPath)
    console.log('Screenshot SHA-256:', shotHashes)

    await browser.close()
    server.kill()

    spawnSync('node', ['docs/spike4/tools/analyze-hubs.mjs'], { cwd: repoRoot, stdio: 'inherit' })
    spawnSync('node', ['docs/spike4/tools/render-report-section.mjs'], { cwd: repoRoot, stdio: 'inherit' })
}

main().catch(e => {
    console.error(e)
    process.exit(1)
})