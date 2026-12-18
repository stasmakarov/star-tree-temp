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
        const done = () => clearInterval(iv)
        child.stdout?.on('data', () => tryReady().then(done))
    })
}

async function screenshotMode(page, nav, fileName, clickLabels = []) {
    await page.goto(`${base}/docs/spike2/harness/index.html?mode=code&nav=${nav}`)
    await page.waitForFunction(
        () => document.body.getAttribute('data-spike2-done') === '1' || document.body.getAttribute('data-spike2-error') === '1',
        { timeout: 180_000 },
    )
    const err = await page.evaluate(() => document.body.getAttribute('data-spike2-error'))
    if (err) throw new Error(await page.evaluate(() => window.spike2Results?.error || 'harness error'))

    for (const re of clickLabels) {
        const label = page.locator('#tree text.caption').filter({ hasText: re })
        await label.first().waitFor({ state: 'visible', timeout: 20_000 })
        const box = await label.first().boundingBox()
        if (!box) throw new Error(`no box for ${re}`)
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
        await page.waitForTimeout(500)
    }
    await page.screenshot({ path: join(shotsDir, fileName), fullPage: false })
}

async function main() {
    const server = await startServer()
    const browser = await chromium.launch({ channel: 'msedge' })
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } })

    await page.goto(`${base}/docs/spike2/harness/index.html?mode=code&compare=1`)
    await page.waitForFunction(
        () => document.body.getAttribute('data-spike2-done') === '1',
        { timeout: 400_000 },
    )
    const r = await page.evaluate(() => window.spike2Results)
    if (!r?.compare) throw new Error('compare missing from spike2Results')

    const obs = {
        generatedAt: new Date().toISOString(),
        vertexCount: r.vertexCount,
        modeCMountMs: r.modeCMountMs ?? null,
        compare: r.compare,
    }
    writeFileSync(obsPath, JSON.stringify(obs, null, 2))
    console.log('Wrote', obsPath)

    await screenshotMode(page, 'c', 'mode-c-after-clicks.png', [
        /ToStringStyle/,
        /StandardToStringStyle/,
    ])
    await screenshotMode(page, 'b', 'mode-b.png', [/ToStringStyle/])
    await screenshotMode(page, 'ab', 'mode-ab.png', [/ToStringStyle/])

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