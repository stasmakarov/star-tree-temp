import { test, expect } from '@playwright/test'
import { collectErrors, expectNoErrors } from './helpers.mjs'

const SPIKE3_URL = 'http://localhost:4180/docs/spike3/harness/index.html'
const BEANS_ROOT = 'org.springframework.beans.factory.support.DefaultListableBeanFactory'

const openSpike3 = async (page, search = 'mode=code&dataset=beans&edges=all&nodes=all&labels=on') => {
    await page.goto(`${SPIKE3_URL}?${search}`)
    await page.waitForFunction(
        () => document.body.getAttribute('data-spike3-done') === '1'
            || document.body.getAttribute('data-spike3-error') === '1',
        { timeout: 120_000 },
    )
    const err = await page.evaluate(() => document.body.getAttribute('data-spike3-error'))
    if (err) throw new Error(await page.evaluate(() => window.spike3Results?.error || 'spike3 error'))
}

const clickGraphId = async (page, graphId) => {
    const capVisible = await page.evaluate((id) => window.spike3.isCaptionVisible(id), graphId)
    if (capVisible) {
        const caption = await page.evaluate((id) => window.spike3.captionForGraphId(id), graphId)
        expect(caption).toBeTruthy()
        const escaped = caption.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const label = page.locator('#tree text.caption').filter({ hasText: new RegExp(`^${escaped}$`) })
        await expect(label.first()).toBeVisible({ timeout: 20_000 })
        const box = await label.first().boundingBox()
        expect(box).toBeTruthy()
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    } else {
        const pt = await page.evaluate((id) => window.spike3.diskClickTarget(id), graphId)
        expect(pt, `disk for ${graphId}`).toBeTruthy()
        await page.mouse.click(pt.x, pt.y)
    }
    await page.waitForFunction((id) => window.spike3?.getFocusId() === id, graphId, { timeout: 30_000 })
    await page.waitForTimeout(80)
}

test('spike3 smoke: beans slice Mode C mount and click', async ({ page }) => {
    test.setTimeout(120_000)
    const errors = collectErrors(page)
    await openSpike3(page)

    const r = await page.evaluate(() => window.spike3Results)
    expect(r.vertexCount).toBe(324)
    expect(r.dataset).toBe('beans')
    expect(r.sessionTreeRoot).toBe(BEANS_ROOT)
    expect(r.modeCMountMs).toBeGreaterThan(0)
    expect(r.mount.dataNodeCount).toBe(324)

    const chain = await page.evaluate(() => window.spike3.buildNavigationChain(2))
    expect(chain[0]).toBe(BEANS_ROOT)
    expect(chain.length).toBeGreaterThanOrEqual(2)

    const target = chain[1]
    await clickGraphId(page, target)
    await page.waitForFunction(
        (id) => window.spike3.getFocusId() === id && window.spike3.getCenterGraphId() === id,
        target,
        { timeout: 30_000 },
    )

    expectNoErrors(errors)
})