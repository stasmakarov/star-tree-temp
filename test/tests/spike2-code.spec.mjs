import { test, expect } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { collectErrors, expectNoErrors } from './helpers.mjs'

const OBS_PATH = join(process.cwd(), '..', 'docs', 'spike2', 'reports', 'observations.json')

const SPIKE2_URL = 'http://localhost:4180/docs/spike2/harness/index.html'
const TS_BUILDER = 'org.apache.commons.lang3.builder.ToStringBuilder'
const TS_STYLE = 'org.apache.commons.lang3.builder.ToStringStyle'
const STD_STYLE = 'org.apache.commons.lang3.builder.StandardToStringStyle'

const openSpike2 = async (page, search = 'mode=code&nav=b') => {
    await page.goto(`${SPIKE2_URL}?${search}`)
    await page.waitForFunction(
        () => document.body.getAttribute('data-spike2-done') === '1' || document.body.getAttribute('data-spike2-error') === '1',
        { timeout: 180_000 },
    )
    const err = await page.evaluate(() => document.body.getAttribute('data-spike2-error'))
    if (err) throw new Error(await page.evaluate(() => window.spike2Results?.error || 'spike2 error'))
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
    test.setTimeout(400_000)
    const errors = collectErrors(page)
    await openSpike2(page, 'mode=code&compare=1')
    const r = await page.evaluate(() => window.spike2Results)
    expect(r.vertexCount).toBe(47)
    for (const mode of ['a', 'b', 'ab', 'c']) {
        expect(r.compare?.[mode]?.length).toBe(5)
    }
    for (const sample of r.compare.a) {
        expect(sample.renderedCenterDistance).toBeLessThan(0.22)
    }
    for (const sample of r.compare.b.filter(s => s.mechanism === 'b-goto')) {
        expect(sample.renderedCenterDistance).toBeLessThan(0.16)
        expect(sample.starNearTarget).toBe(true)
    }
    for (const sample of r.compare.ab.filter(s => s.mechanism === 'b-rebuild')) {
        expect(sample.renderedCenterDistance).toBeLessThan(0.22)
    }
    for (const sample of r.compare.c) {
        expect(sample.renderedCenterDistance).toBeLessThan(0.25)
    }
    expect(r.compare.c.filter(s => s.rebuildReason).length).toBeLessThanOrEqual(4)

    writeFileSync(OBS_PATH, JSON.stringify({
        generatedAt: new Date().toISOString(),
        vertexCount: r.vertexCount,
        compare: r.compare,
    }, null, 2))

    expectNoErrors(errors)
})

test('spike2 nav c: context snapshot after chain clicks', async ({ page }) => {
    test.setTimeout(180_000)
    const errors = collectErrors(page)
    await openSpike2(page, 'mode=code&nav=c')

    await clickCaption(page, /^↔ ToStringStyle$/)
    await page.waitForFunction((id) => window.spike2?.getFocusId() === id, TS_STYLE, { timeout: 30_000 })
    const snap1 = await page.evaluate(() => window.spike2.getContextSnapshot())
    expect(snap1.navMode).toBe('c')

    const edges = await page.evaluate(() => document.querySelectorAll('#graph-edges path').length)
    expect(edges).toBeGreaterThan(2)
    expect(snap1.directNeighbors).toBeTruthy()
    expect(snap1.rebuildCount).toBeLessThanOrEqual(3)

    expectNoErrors(errors)
})