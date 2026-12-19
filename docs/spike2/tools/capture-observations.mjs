#!/usr/bin/env node
/**
 * Run spike2 compare harness in Playwright, write observations.json, screenshots, regen report tables.
 */
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require('../../../test/node_modules/@playwright/test')
import { spawn } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const spike2Root = join(repoRoot, 'docs/spike2')
const obsPath = join(spike2Root, 'reports', 'observations.json')
const shotsDir = join(spike2Root, 'reports', 'screenshots')
const port = 4180
const base = `http://localhost:${port}`

const TS_STYLE = 'org.apache.commons.lang3.builder.ToStringStyle'
const STD_STYLE = 'org.apache.commons.lang3.builder.StandardToStringStyle'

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

async function clickGraphId(page, graphId) {
    const cap = await page.evaluate((id) => window.spike2.captionForGraphId(id), graphId)
    if (cap && await page.evaluate((id) => window.spike2.isCaptionVisible(id), graphId)) {
        const esc = cap.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const label = page.locator('#tree text.caption').filter({ hasText: new RegExp(`^${esc}$`) })
        await label.first().waitFor({ state: 'visible', timeout: 20_000 })
        const box = await label.first().boundingBox()
        if (!box) throw new Error(`no caption box for ${graphId}`)
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    } else {
        const pt = await page.evaluate((id) => window.spike2.diskClickTarget(id), graphId)
        if (!pt) throw new Error(`no disk for ${graphId}`)
        await page.mouse.click(pt.x, pt.y)
    }
    await page.waitForFunction(
        (id) => window.spike2.getFocusId() === id && window.spike2.getCenterGraphId() === id,
        graphId,
        { timeout: 30_000 },
    )
    const dist = await page.evaluate(
        (id) => window.spike2.measureRenderedFocus(id).centerDistance,
        graphId,
    )
    if (dist === null || dist > 0.05) {
        throw new Error(`centering failed for ${graphId}: distance=${dist}`)
    }
}

async function screenshotMode(page, nav, fileName, clickIds) {
    await page.goto(`${base}/docs/spike2/harness/index.html?mode=code&nav=${nav}`)
    await page.waitForFunction(
        () => document.body.getAttribute('data-spike2-done') === '1',
        { timeout: 180_000 },
    )
    for (const id of clickIds) await clickGraphId(page, id)
    const focus = await page.evaluate(() => window.spike2.getFocusId())
    const last = clickIds[clickIds.length - 1]
    if (focus !== last) throw new Error(`screenshot ${fileName}: focus ${focus} !== ${last}`)
    await page.screenshot({ path: join(shotsDir, fileName), fullPage: false })
}

async function main() {
    const server = await startServer()
    const browser = await chromium.launch({ channel: 'msedge' })
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } })

    await page.goto(`${base}/docs/spike2/harness/index.html?mode=code&compare=1`)
    await page.waitForFunction(() => document.body.getAttribute('data-spike2-done') === '1', { timeout: 400_000 })
    const r = await page.evaluate(() => window.spike2Results)
    if (!r?.compare) throw new Error('compare missing')
    if (r.navMode !== 'c' || r.focusId !== r.centerGraphId) {
        throw new Error(`compare harness out of sync: nav=${r.navMode} focus=${r.focusId} center=${r.centerGraphId}`)
    }

    const obs = {
        generatedAt: new Date().toISOString(),
        vertexCount: r.vertexCount,
        modeCMountMs: r.modeCMountMs ?? null,
        compare: r.compare,
    }
    writeFileSync(obsPath, JSON.stringify(obs, null, 2))
    console.log('Wrote', obsPath)

    await screenshotMode(page, 'c', 'mode-c-after-clicks.png', [TS_STYLE, STD_STYLE])
    await screenshotMode(page, 'b', 'mode-b.png', [TS_STYLE])
    await screenshotMode(page, 'ab', 'mode-ab.png', [TS_STYLE])

    await browser.close()
    server.kill()

    const { spawnSync } = await import('node:child_process')
    const regen = spawnSync('node', ['docs/spike2/tools/render-report-section.mjs'], { cwd: repoRoot, stdio: 'inherit' })
    if (regen.status !== 0) process.exit(regen.status ?? 1)
}

main().catch(e => {
    console.error(e)
    process.exit(1)
})