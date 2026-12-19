import { test, expect } from '@playwright/test'
import { collectErrors, expectNoErrors } from './helpers.mjs'

const SPIKE4_URL = 'http://localhost:4180/docs/spike4/harness/index.html'
const AAC = 'org.springframework.context.support.AbstractApplicationContext'
const DLBF = 'org.springframework.beans.factory.support.DefaultListableBeanFactory'

const openSpike4 = async (page, search = 'mode=code&edges=focus&hubs=hide&labels=priority&nodes=all') => {
    await page.goto(`${SPIKE4_URL}?${search}`)
    await page.waitForFunction(
        () => document.body.getAttribute('data-spike4-done') === '1'
            || document.body.getAttribute('data-spike4-error') === '1',
        { timeout: 180_000 },
    )
    const err = await page.evaluate(() => document.body.getAttribute('data-spike4-error'))
    if (err) throw new Error(await page.evaluate(() => window.spike4Results?.error || 'spike4 error'))
}

test('spike4 UX smoke: H4 mount, search, history, neighborhood', async ({ page }) => {
    test.setTimeout(180_000)
    // Harness layout is 900px hypertree + right panel; default 900×900 viewport clips the panel.
    await page.setViewportSize({ width: 1280, height: 960 })
    const errors = collectErrors(page)
    await openSpike4(page)

    const r = await page.evaluate(() => window.spike4Results)
    expect(r.diagnostics.edges).toBe('focus')
    expect(r.hubsMode).toBe('hide')
    expect(r.mountedVertexCount).toBe(1555)
    expect(r.focusId).toBe(AAC)
    expect(r.rebuildCount).toBe(0)

    await page.fill('#search', 'DefaultListableBeanFactory')
    await page.keyboard.press('Enter')
    await page.waitForFunction(
        (id) => window.spike4.getFocusId() === id && window.spike4.getLastMechanism() === 'c-goto',
        DLBF,
        { timeout: 60_000 },
    )
    await page.waitForFunction(
        () => !document.getElementById('btn-back').disabled,
        { timeout: 60_000 },
    )
    expect(await page.evaluate(() => window.spike4.getRebuildCount())).toBe(0)

    const hood = await page.evaluate(() => window.spike4.getNeighborhood())
    expect(hood.callers.length + hood.callees.length + hood.both.length).toBeGreaterThan(0)
    const hiddenText = hood.hiddenHubs.map(h => h.simpleName).join(' ')
    expect(hiddenText.includes('Nullable') || hiddenText.includes('Assert')).toBeTruthy()

    const panelNeighbor = page.locator('#panel li button[data-fqcn]:not([disabled])').first()
    await page.locator('#panel').scrollIntoViewIfNeeded()
    await expect(panelNeighbor).toBeVisible({ timeout: 20_000 })
    const targetFqcn = await panelNeighbor.getAttribute('data-fqcn')
    expect(targetFqcn).toBeTruthy()
    await panelNeighbor.click()
    await page.waitForFunction(
        (id) => window.spike4.getFocusId() === id && window.spike4.getLastMechanism() === 'c-goto',
        targetFqcn,
        { timeout: 60_000 },
    )

    await page.selectOption('#sel-hubs', 'show')
    await page.waitForFunction(() => window.spike4.getMountedVertexCount() === 1575, { timeout: 120_000 })
    expect(await page.evaluate(() => window.spike4.getRebuildCount())).toBeGreaterThan(0)

    await page.selectOption('#sel-hubs', 'hide')
    await page.waitForFunction(() => window.spike4.getMountedVertexCount() === 1555, { timeout: 120_000 })

    await page.fill('#search', 'DefaultListableBeanFactory')
    await page.keyboard.press('Enter')
    await page.waitForFunction((id) => window.spike4.getFocusId() === id, DLBF, { timeout: 60_000 })
    await page.waitForFunction(() => !document.getElementById('btn-back').disabled, { timeout: 60_000 })

    await page.click('#btn-back', { force: true })
    await page.waitForFunction((id) => window.spike4.getFocusId() === id, AAC, { timeout: 30_000 })
    await page.waitForFunction(() => window.spike4.canHistoryForward(), { timeout: 30_000 })

    await page.click('#btn-forward', { force: true })
    await page.waitForFunction((id) => window.spike4.getFocusId() === id, DLBF, { timeout: 30_000 })

    expectNoErrors(errors)
})