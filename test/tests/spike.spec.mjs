import { test, expect } from '@playwright/test'
import { collectErrors, expectNoErrors } from './helpers.mjs'

const SPIKE_URL = 'http://localhost:4180/docs/spike/harness/index.html'

const openSpike = async (page, mode) => {
    await page.goto(`${SPIKE_URL}?mode=${mode}`)
    await page.waitForFunction(() => document.body.getAttribute('data-spike-done') === '1' || document.body.getAttribute('data-spike-error') === '1', { timeout: 120_000 })
    const err = await page.evaluate(() => document.body.getAttribute('data-spike-error'))
    if (err) throw new Error(await page.evaluate(() => window.spikeResults?.error || 'spike error'))
}

test('spike exp2: 500–1000 nodes, public navigation API', async ({ page }) => {
    test.setTimeout(180_000)
    const errors = collectErrors(page)
    await openSpike(page, 'exp2')
    const r = await page.evaluate(() => window.spikeResults.exp2)
    expect(r.nodeCount).toBeGreaterThanOrEqual(500)
    expect(r.nodeCount).toBeLessThanOrEqual(1000)
    expect(r.apisUsed).toContain('api.gotoNode')
    expect(r.focusPublic).toBeTruthy()
    expect(r.transitionSmooth).toBe(true)
    expectNoErrors(errors)
})

test('spike exp3: independence checks complete', async ({ page }) => {
    test.setTimeout(120_000)
    const errors = collectErrors(page)
    await openSpike(page, 'exp3')
    const r = await page.evaluate(() => window.spikeResults.exp3)
    expect(r.checks).toHaveLength(6)
    expect(r.mathOnlyDemo.transformOk).toBe(true)
    expectNoErrors(errors)
})

test('spike exp4: graph projection and identity', async ({ page }) => {
    test.setTimeout(180_000)
    const errors = collectErrors(page)
    await openSpike(page, 'exp4')
    const r = await page.evaluate(() => window.spikeResults.exp4)
    expect(r.vertexCount).toBeGreaterThanOrEqual(30)
    expect(r.edgeCount).toBeGreaterThanOrEqual(30)
    expect(r.graphPayloadSeparate).toBe(true)
    expect(r.records.length).toBeGreaterThan(0)
    expectNoErrors(errors)
})

test('spike exp5: graph edge layer and scaling', async ({ page }) => {
    test.setTimeout(180_000)
    const errors = collectErrors(page)
    await openSpike(page, 'exp5')
    const r = await page.evaluate(() => window.spikeResults.exp5)
    expect(r.scenarios).toHaveLength(4)
    expect(r.selectionWorks).toBe(true)
    expect(r.typesDistinct).toBe(true)
    expectNoErrors(errors)
})

test('spike graph demo renders nodes and extra edges', async ({ page }) => {
    test.setTimeout(120_000)
    const errors = collectErrors(page)
    await openSpike(page, 'graph')
    const counts = await page.evaluate(() => ({
        nodes: document.querySelectorAll('[id="nodes"] circle').length,
        graphEdges: document.querySelectorAll('#graph-edges path').length,
    }))
    expect(counts.nodes).toBeGreaterThan(10)
    expect(counts.graphEdges).toBeGreaterThan(5)
    await expect(page).toHaveScreenshot('spike-graph-demo.png', { maxDiffPixels: 800 })
    expectNoErrors(errors)
})