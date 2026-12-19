import { test, expect } from '@playwright/test'
import { collectErrors, expectNoErrors } from './helpers.mjs'

const SPIKE2_URL = 'http://localhost:4180/docs/spike2/harness/index.html'
const TS_BUILDER = 'org.apache.commons.lang3.builder.ToStringBuilder'
const TS_STYLE = 'org.apache.commons.lang3.builder.ToStringStyle'
const STD_STYLE = 'org.apache.commons.lang3.builder.StandardToStringStyle'
const REFL = 'org.apache.commons.lang3.builder.ReflectionToStringBuilder'
const EQUALS = 'org.apache.commons.lang3.builder.EqualsBuilder'
const CONCURRENT = 'org.apache.commons.lang3.concurrent.ConcurrentUtils'

const C_CHAIN = [TS_STYLE, STD_STYLE, REFL, EQUALS, CONCURRENT]

const openSpike2 = async (page, search = 'mode=code&nav=b') => {
    await page.goto(`${SPIKE2_URL}?${search}`)
    await page.waitForFunction(
        () => document.body.getAttribute('data-spike2-done') === '1' || document.body.getAttribute('data-spike2-error') === '1',
        { timeout: 180_000 },
    )
    const err = await page.evaluate(() => document.body.getAttribute('data-spike2-error'))
    if (err) throw new Error(await page.evaluate(() => window.spike2Results?.error || 'spike2 error'))
}

const clickGraphId = async (page, graphId) => {
    const capVisible = await page.evaluate((id) => window.spike2.isCaptionVisible(id), graphId)
    if (capVisible) {
        const caption = await page.evaluate((id) => window.spike2.captionForGraphId(id), graphId)
        expect(caption, `caption for ${graphId}`).toBeTruthy()
        const escaped = caption.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const label = page.locator('#tree text.caption').filter({ hasText: new RegExp(`^${escaped}$`) })
        await expect(label.first()).toBeVisible({ timeout: 20_000 })
        const box = await label.first().boundingBox()
        expect(box).toBeTruthy()
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    } else {
        const pt = await page.evaluate((id) => window.spike2.diskClickTarget(id), graphId)
        expect(pt, `disk for ${graphId}`).toBeTruthy()
        await page.mouse.click(pt.x, pt.y)
    }
    await page.waitForFunction((id) => window.spike2?.getFocusId() === id, graphId, { timeout: 30_000 })
    await page.waitForTimeout(80)
}

/** Reach target in mode C via real clicks; intermediate hops when caption/disk not visible. */
const reachTargetModeC = async (page, targetId, maxIntermediates = 3) => {
    let intermediates = 0
    let lastClickMs = 0
    while (intermediates <= maxIntermediates) {
        const visible = await page.evaluate((id) => window.spike2?.isTargetVisible?.(id), targetId)
        if (visible) {
            await clickGraphId(page, targetId)
            return { clicksToReach: intermediates + 1, intermediates }
        }
        if (intermediates >= maxIntermediates) {
            await clickGraphId(page, targetId)
            return { clicksToReach: intermediates + 1, intermediates }
        }
        const focus = await page.evaluate(() => window.spike2.getFocusId())
        const path = await page.evaluate(
            ({ from, to }) => window.spike2.treePathToward(from, to),
            { from: focus, to: targetId },
        )
        const idx = path.indexOf(focus)
        const nextId = path[idx + 1]
        expect(nextId, `no tree path from ${focus} toward ${targetId}`).toBeTruthy()
        await clickGraphId(page, nextId)
        intermediates++
    }
    throw new Error(`target ${targetId} unreachable after ${maxIntermediates} intermediate clicks`)
}

const clickCaption = async (page, textRegex) => {
    const label = page.locator('#tree text.caption').filter({ hasText: textRegex })
    await expect(label.first()).toBeVisible({ timeout: 15_000 })
    const box = await label.first().boundingBox()
    expect(box).toBeTruthy()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}

test('spike2 interactive: click neighbor, back, sync, stem hidden', async ({ page }) => {
    test.setTimeout(120_000)
    const errors = collectErrors(page)
    await openSpike2(page, 'mode=code&nav=b')

    expect(await page.locator('#stem-path').count()).toBe(0)

    const back = page.locator('#back')
    await expect(back).toBeVisible()

    await clickCaption(page, /^↔ ToStringStyle$/)

    await page.waitForFunction((id) => window.spike2?.getFocusId() === id, TS_STYLE, { timeout: 30_000 })

    const afterStyle = await page.evaluate(() => window.spike2.measureRenderedFocus())
    expect(afterStyle.centerGraphId).toBe(TS_STYLE)
    expect(afterStyle.centerDistance).toBeLessThan(0.12)
    expect(afterStyle.starNearTarget).toBe(true)

    const labels = await page.evaluate(() => [...document.querySelectorAll('#tree text.caption')].map(t => t.textContent))
    expect(labels).toContain('ToStringStyle')
    expect(labels.some(t => t?.startsWith('←') || t?.startsWith('→') || t?.startsWith('↔'))).toBe(true)

    await page.locator('#tree').hover({ position: { x: 450, y: 40 } })
    await back.click()
    await page.waitForFunction((id) => window.spike2?.getFocusId() === id, TS_BUILDER, { timeout: 30_000 })
    expect(await page.evaluate(() => document.getElementById('focus').value)).toBe(TS_BUILDER)

    const edgeCount = await page.evaluate(() => document.querySelectorAll('#graph-edges path').length)
    expect(edgeCount).toBeGreaterThan(2)

    expectNoErrors(errors)
})

const assertFocusSynced = async (page, targetId) => {
    await page.waitForFunction(
        ({ id }) => window.spike2.getFocusId() === id && window.spike2.getCenterGraphId() === id,
        { id: targetId },
        { timeout: 30_000 },
    )
    expect(await page.evaluate(() => document.getElementById('focus').value)).toBe(targetId)
    const d = await page.evaluate((id) => window.spike2.measureRenderedFocus(id).centerDistance, targetId)
    expect(d).toBeLessThan(0.05)
}

const navFocusDropdown = async (page, targetId) => {
    await page.selectOption('#focus', targetId)
    await assertFocusSynced(page, targetId)
}

test('spike2 nav b: dropdown stays synced through a-fallback hops', async ({ page }) => {
    test.setTimeout(90_000)
    const errors = collectErrors(page)
    await openSpike2(page, 'mode=code&nav=b')
    await navFocusDropdown(page, REFL)
    await navFocusDropdown(page, EQUALS)
    expect(await page.evaluate(() => window.spike2.getLastMechanism())).toBe('a-fallback')
    await navFocusDropdown(page, CONCURRENT)
    expectNoErrors(errors)
})

test('spike2 nav ab: dropdown stays synced through a-fallback hops', async ({ page }) => {
    test.setTimeout(90_000)
    const errors = collectErrors(page)
    await openSpike2(page, 'mode=code&nav=ab')
    await navFocusDropdown(page, REFL)
    await navFocusDropdown(page, EQUALS)
    await navFocusDropdown(page, CONCURRENT)
    expectNoErrors(errors)
})

test('spike2 nav ab: center matches after hybrid step', async ({ page }) => {
    test.setTimeout(120_000)
    const errors = collectErrors(page)
    await openSpike2(page, 'mode=code&nav=ab')

    await clickCaption(page, /^↔ ToStringStyle$/)
    await page.waitForFunction((id) => window.spike2?.getFocusId() === id, TS_STYLE, { timeout: 30_000 })

    expect(await page.evaluate(() => window.spike2.getLastMechanism())).toBe('b-rebuild')
    const m = await page.evaluate(() => window.spike2.measureRenderedFocus())
    expect(m.centerDistance).toBeLessThan(0.12)
    expect(await page.evaluate(() => window.spike2Results.missingNeighbors)).toBe(0)

    expectNoErrors(errors)
})

test('spike2 code: compare smoke a/b/ab/c', async ({ page }) => {
    test.setTimeout(120_000)
    const errors = collectErrors(page)
    await openSpike2(page, 'mode=code&compare=1')
    const r = await page.evaluate(() => window.spike2Results)
    expect(r.vertexCount).toBe(47)
    expect(r.modeCMountMs).toBeGreaterThan(0)
    for (const mode of ['a', 'b', 'ab', 'c']) {
        expect(r.compare?.[mode]?.length).toBe(5)
    }
    expect(r.navMode).toBe('c')
    expect(r.focusId).toBe(r.centerGraphId)
    expect(r.sample.visibleNodes).toBeGreaterThanOrEqual(30)

    for (const sample of [...r.compare.a, ...r.compare.b, ...r.compare.ab, ...r.compare.c]) {
        expect(sample.renderedCenterDistance).toBeLessThan(0.05)
    }
    for (const sample of r.compare.c.filter(s => s.mechanism === 'c-goto')) {
        expect(sample.gotoSettleMs).toBeLessThanOrEqual(450)
    }
    expect(r.compare.c.filter(s => s.mechanism === 'c-rebuild').length).toBe(0)

    expectNoErrors(errors)
})

const assertModeCTree = async (page) => {
    const s = await page.evaluate(() => ({
        nodes: window.spike2Results.sample.visibleNodes,
        mechanism: window.spike2.getLastMechanism(),
        rebuild: window.spike2.getContextSnapshot().rebuildCount,
        focus: window.spike2.getFocusId(),
        center: window.spike2.getCenterGraphId(),
        nav: window.spike2Results.navMode,
    }))
    expect(s.nodes).toBeGreaterThanOrEqual(30)
    expect(s.rebuild).toBe(0)
    if (s.mechanism != null) expect(s.mechanism).toBe('c-goto')
    expect(s.focus).toBe(s.center)
    expect(s.nav).toBe('c')
    return s
}

test('spike2 nav c: dropdown B to C loads spanning tree', async ({ page }) => {
    test.setTimeout(60_000)
    const errors = collectErrors(page)
    await openSpike2(page, 'mode=code&nav=b')
    expect(await page.evaluate(() => window.spike2Results.sample.visibleNodes)).toBeLessThan(20)
    await page.selectOption('#nav-mode', 'c')
    await page.waitForFunction(() => window.spike2Results.sample.visibleNodes >= 30, { timeout: 30_000 })
    await assertModeCTree(page)
    expectNoErrors(errors)
})

test('spike2 nav c: C A C round trip and deep clicks', async ({ page }) => {
    test.setTimeout(120_000)
    const errors = collectErrors(page)
    await openSpike2(page, 'mode=code&nav=c')
    await assertModeCTree(page)
    await page.selectOption('#nav-mode', 'a')
    await page.waitForFunction(() => window.spike2.getLastMechanism() === 'a')
    await page.selectOption('#nav-mode', 'c')
    await page.waitForFunction(() => window.spike2Results.sample.visibleNodes >= 30)
    await assertModeCTree(page)
    await clickGraphId(page, REFL)
    await assertModeCTree(page)
    await clickGraphId(page, EQUALS)
    await assertModeCTree(page)
    expect(await page.evaluate(() => document.getElementById('focus').value)).toBe(EQUALS)
    expectNoErrors(errors)
})

test('spike2 nav c: context snapshot after chain clicks', async ({ page }) => {
    test.setTimeout(240_000)
    const errors = collectErrors(page)
    await openSpike2(page, 'mode=code&nav=c')

    const chainLog = []
    for (const target of C_CHAIN) {
        const reached = await reachTargetModeC(page, target)
        const mech = await page.evaluate(() => window.spike2.getLastMechanism())
        const focus = await page.evaluate((targetId) => ({
            mechanism: window.spike2.getLastMechanism(),
            center: window.spike2.measureRenderedFocus(targetId),
        }), target)
        expect(mech).toBe('c-goto')
        expect(focus.center.centerDistance).toBeLessThan(0.05)
        const gotoSettleMs = await page.evaluate(() => window.spike2Results.lastGotoSettleMs)
        expect(gotoSettleMs, `goto settle for ${target}`).toBeLessThanOrEqual(450)
        chainLog.push({ target, ...reached, gotoSettleMs, centerDistance: focus.center.centerDistance })
    }
    test.info().attach('mode-c-chain', { body: JSON.stringify(chainLog, null, 2), contentType: 'application/json' })

    const snap1 = await page.evaluate(() => window.spike2.getContextSnapshot())
    expect(snap1.navMode).toBe('c')

    const edges = await page.evaluate(() => document.querySelectorAll('#graph-edges path').length)
    expect(edges).toBeGreaterThan(2)
    expect(snap1.directNeighbors).toBeTruthy()
    expect(snap1.rebuildCount).toBe(0)

    expectNoErrors(errors)
})