import { test, expect } from '@playwright/test'
import { collectErrors, expectNoErrors } from './helpers.mjs'

const SPIKE2_URL = 'http://localhost:4180/docs/spike2/harness/index.html'
const TS_BUILDER = 'org.apache.commons.lang3.builder.ToStringBuilder'
const TS_STYLE = 'org.apache.commons.lang3.builder.ToStringStyle'

const openSpike2 = async (page, search = 'mode=code&nav=b') => {
    await page.goto(`${SPIKE2_URL}?${search}`)
    await page.waitForFunction(
        () => document.body.getAttribute('data-spike2-done') === '1' || document.body.getAttribute('data-spike2-error') === '1',
        { timeout: 180_000 },
    )
    const err = await page.evaluate(() => document.body.getAttribute('data-spike2-error'))
    if (err) throw new Error(await page.evaluate(() => window.spike2Results?.error || 'spike2 error'))
}

test('spike2 interactive: click neighbor, back, sync, stem hidden', async ({ page }) => {
    test.setTimeout(120_000)
    const errors = collectErrors(page)
    await openSpike2(page, 'mode=code&nav=b')

    expect(await page.locator('#stem-path').count()).toBe(0)

    const back = page.locator('#back')
    await expect(back).toBeVisible()

    const styleLabel = page.locator('#tree text.caption', { hasText: /^↔ ToStringStyle$/ })
    await expect(styleLabel).toBeVisible({ timeout: 15_000 })
    const box = await styleLabel.boundingBox()
    expect(box).toBeTruthy()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)

    await page.waitForFunction(
        (id) => window.spike2?.getFocusId() === id,
        TS_STYLE,
        { timeout: 30_000 },
    )

    expect(await page.evaluate(() => window.spike2.getFocusId())).toBe(TS_STYLE)
    expect(await page.evaluate(() => document.getElementById('focus').value)).toBe(TS_STYLE)
    expect(await page.evaluate(() => window.spike2.getCenterGraphId())).toBe(TS_STYLE)
    expect(await page.evaluate(() => window.spike2.getLastMechanism())).toBe('b-goto')

    const centerLabel = await page.evaluate(() => window.spike2Results.sample?.centerLabel)
    expect(centerLabel).toMatch(/^ToStringStyle|^←|^→|^↔/)

    await page.locator('#tree').hover({ position: { x: 450, y: 30 } })
    await back.click()
    await page.waitForFunction(
        (id) => window.spike2?.getFocusId() === id,
        TS_BUILDER,
        { timeout: 30_000 },
    )
    expect(await page.evaluate(() => document.getElementById('focus').value)).toBe(TS_BUILDER)

    expectNoErrors(errors)
})

test('spike2 nav ab: center matches after hybrid step', async ({ page }) => {
    test.setTimeout(120_000)
    const errors = collectErrors(page)
    await openSpike2(page, 'mode=code&nav=ab')

    const styleLabel = page.locator('#tree text.caption', { hasText: /^↔ ToStringStyle$/ })
    const box = await styleLabel.boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForFunction((id) => window.spike2?.getFocusId() === id, TS_STYLE, { timeout: 30_000 })

    expect(await page.evaluate(() => window.spike2.getLastMechanism())).toBe('b-rebuild')
    expect(await page.evaluate(() => window.spike2.getCenterGraphId())).toBe(TS_STYLE)
    expect(await page.evaluate(() => window.spike2Results.missingNeighbors)).toBe(0)

    expectNoErrors(errors)
})

test('spike2 code: compare smoke a/b/ab', async ({ page }) => {
    test.setTimeout(300_000)
    const errors = collectErrors(page)
    await openSpike2(page, 'mode=code&compare=1')
    const r = await page.evaluate(() => window.spike2Results)
    expect(r.vertexCount).toBe(47)
    expect(r.edgeCount).toBe(107)
    expect(r.compare?.a?.length).toBe(5)
    expect(r.compare?.b?.length).toBe(5)
    expect(r.compare?.ab?.length).toBe(5)
    const bGoto = r.compare.b.filter(s => s.mechanism === 'b-goto').length
    expect(bGoto).toBeGreaterThan(0)
    const abRebuild = r.compare.ab.filter(s => s.mechanism === 'b-rebuild').length
    expect(abRebuild).toBeGreaterThan(0)
    const nodes = await page.evaluate(() => document.querySelectorAll('[id="nodes"] circle').length)
    expect(nodes).toBeGreaterThan(3)
    expectNoErrors(errors)
})