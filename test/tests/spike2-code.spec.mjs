import { test, expect } from '@playwright/test'
import { collectErrors, expectNoErrors } from './helpers.mjs'

const SPIKE2_URL = 'http://localhost:4180/docs/spike2/harness/index.html'

const openSpike2 = async (page, search = 'mode=code&compare=1') => {
    await page.goto(`${SPIKE2_URL}?${search}`)
    await page.waitForFunction(
        () => document.body.getAttribute('data-spike2-done') === '1' || document.body.getAttribute('data-spike2-error') === '1',
        { timeout: 180_000 },
    )
    const err = await page.evaluate(() => document.body.getAttribute('data-spike2-error'))
    if (err) throw new Error(await page.evaluate(() => window.spike2Results?.error || 'spike2 error'))
}

test('spike2 code: java graph harness and A/B compare', async ({ page }) => {
    test.setTimeout(300_000)
    const errors = collectErrors(page)
    await openSpike2(page)
    const r = await page.evaluate(() => window.spike2Results)
    expect(r.vertexCount).toBeGreaterThanOrEqual(20)
    expect(r.edgeCount).toBeGreaterThanOrEqual(50)
    expect(r.compare?.a?.length).toBeGreaterThan(0)
    expect(r.compare?.b?.length).toBe(r.compare?.a?.length)
    const nodes = await page.evaluate(() => document.querySelectorAll('[id="nodes"] circle').length)
    const graphEdges = await page.evaluate(() => document.querySelectorAll('#graph-edges path').length)
    expect(nodes).toBeGreaterThan(3)
    expect(graphEdges).toBeGreaterThan(2)
    expectNoErrors(errors)
})