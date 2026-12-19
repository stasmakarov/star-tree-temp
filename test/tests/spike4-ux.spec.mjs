import { test, expect } from '@playwright/test'
import { collectErrors, expectNoErrors } from './helpers.mjs'

const SPIKE4_URL = 'http://localhost:4180/docs/spike4/harness/index.html'
const AAC = 'org.springframework.context.support.AbstractApplicationContext'
const DLBF = 'org.springframework.beans.factory.support.DefaultListableBeanFactory'

const waitFocusNav = (page, id) => page.waitForFunction(
    (fqcn) => {
        const step = window.spike4Results?.lastStep
        return window.spike4.getFocusId() === fqcn
            && step?.targetId === fqcn
            && step?.mechanism != null
            && step.mechanism !== 'c-fallback'
    },
    id,
    { timeout: 120_000 },
)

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
    await waitFocusNav(page, DLBF)
    await page.waitForFunction(() => window.spike4.canHistoryBack(), { timeout: 60_000 })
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
    await waitFocusNav(page, targetFqcn)
    await page.waitForFunction(() => window.spike4.canHistoryBack(), { timeout: 60_000 })

    await page.selectOption('#sel-hubs', 'show')
    await page.waitForFunction(
        () => window.spike4Results?.hubsMode === 'show'
            && window.spike4Results?.mountedVertexCount === 1575
            && window.spike4.getRebuildCount() === 1,
        { timeout: 120_000 },
    )

    await page.selectOption('#sel-hubs', 'hide')
    await page.waitForFunction(
        () => window.spike4Results?.hubsMode === 'hide'
            && window.spike4Results?.mountedVertexCount === 1555
            && window.spike4.getRebuildCount() === 2,
        { timeout: 120_000 },
    )
    await page.waitForFunction((id) => window.spike4.getFocusId() === id, targetFqcn, { timeout: 60_000 })

    await page.fill('#search', 'DefaultListableBeanFactory')
    await page.keyboard.press('Enter')
    await waitFocusNav(page, DLBF)
    await page.waitForFunction(() => window.spike4.canHistoryBack(), { timeout: 60_000 })

    await page.waitForFunction((id) => window.spike4.peekHistoryBackTarget() === id, targetFqcn, { timeout: 60_000 })
    await page.locator('#btn-back').click()
    await page.waitForFunction(
        (id) => window.spike4.getFocusId() === id && window.spike4.canHistoryForward(),
        targetFqcn,
        { timeout: 120_000 },
    )

    await page.locator('#btn-forward').click()
    await waitFocusNav(page, DLBF)

    expectNoErrors(errors)
})