import { createElement as h } from 'react'
import assert from 'node:assert/strict'
import { describe, test } from 'vitest'
import { makeBiliReport } from '../../../src/client/components/biliReport'
import { biliReadyFixture } from '../../helpers/biliFixture'
import type { BiliView } from '../../../src/client/bili'

function biliViewFixture(over: Record<string, unknown>, stale = false): BiliView {
  return { read: biliReadyFixture('s1', over), stale }
}
import { click, makeKit, mount, query, queryAll, text } from '../helpers/kit'

describe('BiliReport', () => {
  const BiliReport = makeBiliReport(makeKit())

  test('nothing renders without a session, while pending, or without report fields', async () => {
    const m = await mount(h(BiliReport, { bili: null }))
    assert.equal(m.container.childElementCount, 0)
    await m.update(h(BiliReport, { bili: 'pending' }))
    assert.equal(m.container.childElementCount, 0)
    await m.update(h(BiliReport, { bili: biliViewFixture({}) }))
    assert.equal(m.container.childElementCount, 0)
  })

  test('a full report renders metrics, categories, carriers, ranges, blocks and the panel toggle', async () => {
    const m = await mount(h(BiliReport, {
      bili: biliViewFixture({
        contextView: {
          growth: 6358,
          sentTotal: 60395,
          categories: [{ key: 'sysprompt', tokens: 30108, pct: 25 }, { key: 'tool', tokens: 500, pct: 150 }, { key: 'text', tokens: 7, pct: -5 }, { key: 'code', tokens: 9 }],
          folds: [{ seq: 1 }, { seq: 2 }],
          switches: [{ dim: 'model' }],
          protectedMass: { hardTokens: 4480, hardCount: 3, zoneTokens: 5795, zoneCount: 5, topCarriers: [{ tokens: 900, label: 'system prompt' }] },
        },
        compressCreditTokens: 0,
        compressibleRanges: [{ startRef: 'm00001', endRef: 'm00002', count: 3, tokens: 400 }],
        panel: 'REPORT TEXT',
        blocks: [{ id: 'b1', tier: 1, active: true }, { id: 'b2', tier: 2, active: false }],
      }),
    }))
    const card = query(m.container, '[data-lc-bili-report]')
    assert.equal(card.classList.contains('lc-bili-stale'), false)
    assert.equal(queryAll(card, '.lc-bili-badge').length, 0)
    assert.equal(text(query(card, '.lc-card-title-text')).replace(/^\s+|\s+$/g, ''), 'billion-context report')
    assert.deepEqual(queryAll(card, '.lc-bili-metric').map(entry => text(query(entry, 'span')) + '=' + text(query(entry, 'b'))), [
      'growth=+6.4k',
      'cache hit=80.00%',
      'compress credit=0',
      'recent folds=2',
      'recent switches=1',
      'protected=4.5k hard · 5.8k window',
    ])
    const hit = queryAll(card, '.lc-bili-metric')[1]
    assert.equal(hit.title, 'input 100 · cached 80 · output 10 · 28 requests')
    const mass = queryAll(card, '.lc-bili-metric')[5]
    assert.equal(mass.title, 'hard-protected 3 messages · recent window 5 messages')
    assert.equal(queryAll(card, '.lc-bili-metric')[0].title, '')
    const cats = queryAll(card, '.lc-bili-cat')
    assert.deepEqual(cats.map(row => text(query(row, '.lc-bili-cat-key'))), ['sysprompt', 'tool', 'text', 'code'])
    assert.deepEqual(cats.map(row => query<HTMLSpanElement>(row, '.lc-bili-cat-fill').style.width), ['25%', '100%', '0%', '0%'])
    assert.deepEqual(cats.map(row => text(query(row, 'b'))), ['30.1k', '500', '7', '9'])
    assert.deepEqual(cats.map(row => queryAll(row, '.lc-bili-cat-pct').length), [1, 1, 1, 0])
    assert.deepEqual(cats.slice(0, 3).map(row => text(query(row, '.lc-bili-cat-pct'))), ['25%', '150%', '-5%'])
    const groups = queryAll(card, '.lc-bili-group')
    assert.deepEqual(groups.map(group => text(query(group, '.lc-bili-label'))), ['top carriers', 'compressible ranges', 'blocks · 1 active'])
    const carrier = query(groups[0], '.lc-bili-carrier')
    assert.equal(text(query(carrier, 'span')), 'system prompt')
    assert.equal(query(carrier, 'span').title, 'system prompt')
    assert.equal(text(query(carrier, 'b')), '900')
    const range = query(groups[1], '.lc-bili-range')
    assert.deepEqual(queryAll(range, 'span').map(text), ['m00001–m00002', '3 msgs'])
    assert.equal(text(query(range, 'b')), '400')
    const blocks = queryAll(groups[2], '.lc-bili-block')
    assert.deepEqual(blocks.map(text), ['b1', 'b2'])
    assert.deepEqual(blocks.map(block => block.classList.contains('lc-bili-block-on')), [true, false])
    assert.deepEqual(blocks.map(block => block.title), ['tier 1', 'tier 2'])
    assert.equal(queryAll(card, '.lc-bili-pre').length, 0)
    const button = query<HTMLButtonElement>(card, '.lc-bili-panel-btn')
    assert.equal(text(button), 'panel text')
    assert.equal(button.getAttribute('aria-pressed'), 'false')
    assert.equal(button.classList.contains('lc-gran-on'), false)
    await click(button)
    assert.equal(text(query(card, '.lc-bili-pre')), 'REPORT TEXT')
    assert.equal(button.getAttribute('aria-pressed'), 'true')
    assert.equal(button.classList.contains('lc-gran-on'), true)
    await click(button)
    assert.equal(queryAll(card, '.lc-bili-pre').length, 0)
  })

  test('a stale panel-only read keeps the cache metric, blocks and the panel', async () => {
    const m = await mount(h(BiliReport, { bili: biliViewFixture({ panel: 'P' }, true) }))
    const card = query(m.container, '[data-lc-bili-report]')
    assert.equal(card.classList.contains('lc-bili-stale'), true)
    assert.equal(queryAll(card, '.lc-bili-badge').length, 0)
    assert.deepEqual(queryAll(card, '.lc-bili-metric').map(entry => text(query(entry, 'span')) + '=' + text(query(entry, 'b'))), ['cache hit=80.00%'])
    assert.equal(queryAll(card, '.lc-bili-cat').length, 0)
    assert.deepEqual(queryAll(card, '.lc-bili-label').map(text), ['blocks · 1 active'])
    await click(query(card, '.lc-bili-panel-btn'))
    assert.equal(text(query(card, '.lc-bili-pre')), 'P')
  })

  test('partial report shapes fold away cleanly', async () => {
    const m = await mount(h(BiliReport, {
      bili: biliViewFixture({ inputTokens: 0, contextView: { growth: -5, categories: [] }, compressibleRanges: [], blocks: [] }),
    }))
    let card = query(m.container, '[data-lc-bili-report]')
    assert.deepEqual(queryAll(card, '.lc-bili-metric').map(entry => text(query(entry, 'span')) + '=' + text(query(entry, 'b'))), ['growth=-5'])
    assert.equal(queryAll(card, '.lc-bili-cat').length, 0)
    assert.equal(queryAll(card, '.lc-bili-group').length, 0)
    assert.equal(queryAll(card, '.lc-bili-panel-btn').length, 0)
    await m.update(h(BiliReport, { bili: biliViewFixture({ contextView: { growth: 1, protectedMass: { hardTokens: 100 } } }) }))
    card = query(m.container, '[data-lc-bili-report]')
    assert.deepEqual(queryAll(card, '.lc-bili-metric').map(entry => text(query(entry, 'span')) + '=' + text(query(entry, 'b'))), ['growth=+1', 'cache hit=80.00%', 'protected=100 hard'])
    assert.equal(queryAll(card, '.lc-bili-metric')[2].title, 'hard-protected — messages · recent window — messages')
    await m.update(h(BiliReport, { bili: biliViewFixture({ contextView: { growth: 1, protectedMass: { zoneTokens: 50, topCarriers: [] } } }) }))
    card = query(m.container, '[data-lc-bili-report]')
    assert.deepEqual(queryAll(card, '.lc-bili-metric').map(entry => text(query(entry, 'span')) + '=' + text(query(entry, 'b'))), ['growth=+1', 'cache hit=80.00%', 'protected=50 window'])
    assert.equal(queryAll(card, '.lc-bili-group').length, 1)
    assert.equal(text(query(card, '.lc-bili-label')), 'blocks · 1 active')
    await m.update(h(BiliReport, { bili: biliViewFixture({ contextView: { growth: 1, protectedMass: { hardCount: 2 } } }) }))
    card = query(m.container, '[data-lc-bili-report]')
    assert.deepEqual(queryAll(card, '.lc-bili-metric').map(entry => text(query(entry, 'span')) + '=' + text(query(entry, 'b'))), ['growth=+1', 'cache hit=80.00%'])
  })

  test('overlong proxy arrays are capped for display', async () => {
    const ranges = Array.from({ length: 12 }, (_, i) => ({ startRef: 'm0000' + i, endRef: 'm0001' + i, count: 1, tokens: 10 }))
    const carriers = Array.from({ length: 9 }, (_, i) => ({ label: 'c' + i, tokens: 10 }))
    const categories = Array.from({ length: 13 }, (_, i) => ({ key: 'k' + i, tokens: 10, pct: 1 }))
    const m = await mount(h(BiliReport, { bili: biliViewFixture({ compressibleRanges: ranges, contextView: { growth: 1, categories, protectedMass: { hardTokens: 5, topCarriers: carriers } } }) }))
    const card = query(m.container, '[data-lc-bili-report]')
    assert.equal(queryAll(card, '.lc-bili-cat').length, 12)
    assert.equal(queryAll(card, '.lc-bili-carrier').length, 8)
    assert.equal(queryAll(card, '.lc-bili-range').length, 10)
  })
})
