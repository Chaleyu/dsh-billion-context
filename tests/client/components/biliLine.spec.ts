import { createElement as h } from 'react'
import assert from 'node:assert/strict'
import { describe, test } from 'vitest'
import { makeBiliLine } from '../../../src/client/components/biliLine'
import { biliReadyFixture } from '../../helpers/biliFixture'
import type { BiliView } from '../../../src/client/bili'

function biliViewFixture(over: Record<string, unknown>, stale = false): BiliView {
  return { read: biliReadyFixture('s1', over), stale }
}
import { makeKit, mount, query, queryAll, text } from '../helpers/kit'

describe('BiliLine', () => {
  const BiliLine = makeBiliLine(makeKit())

  test('nothing renders without a session', async () => {
    const m = await mount(h(BiliLine, { bili: null }))
    assert.equal(m.container.childElementCount, 0)
  })

  test('a pending read reserves the row with a dash', async () => {
    const m = await mount(h(BiliLine, { bili: 'pending' }))
    const line = query(m.container, '.lc-bili')
    assert.equal(text(query(line, '.lc-bili-label')), 'billion-context')
    assert.equal(text(query(line, 'b')), '—')
    assert.equal(line.title, 'Context tokens measured by the local billion-context proxy for this session, separate from the harness estimate.')
  })

  test('a ready read shows the measured tokens, their source, the sent view and the diagnostic link', async () => {
    const m = await mount(h(BiliLine, { bili: biliViewFixture({ contextView: { sentTotal: 420, anchor: { tokens: 400, kind: 'usage' }, categories: [{ key: 'sysprompt', tokens: 100 }, { key: 'tool', tokens: 20 }] }, webUrl: 'http://127.0.0.1:18788/view' }) }))
    const line = query(m.container, '.lc-bili')
    assert.equal(line.classList.contains('lc-bili-stale'), false)
    assert.equal(text(query(line, 'b')), '113.1k')
    assert.equal(text(query(line, '.lc-bili-source')), 'usage')
    assert.ok(text(line).includes('/ 1.0M tokens'))
    assert.ok(text(line).includes('≈ 420 estimate'))
    assert.equal(queryAll(line, '.lc-bili-badge').length, 0)
    assert.deepEqual(line.title.split('\n').slice(1), ['anchor: usage 400', 'sysprompt 100 · tool 20'])
    const link = query<HTMLAnchorElement>(line, 'a')
    assert.equal(link.href, 'http://127.0.0.1:18788/view')
    assert.equal(link.target, '_blank')
    assert.equal(link.rel, 'noreferrer')
  })

  test('a stale read is flagged, an unavailable count shows a dash and the sent total is shown for every source', async () => {
    const m = await mount(h(BiliLine, { bili: biliViewFixture({ contextTokens: null, contextTokensSource: 'unavailable' }, true) }))
    const line = query(m.container, '.lc-bili')
    assert.equal(line.classList.contains('lc-bili-stale'), true)
    assert.equal(text(query(line, 'b')), '—')
    assert.equal(text(query(line, '.lc-bili-source')), 'unavailable')
    assert.equal(text(query(line, '.lc-bili-badge')), 'stale')
    assert.equal(queryAll(line, '.lc-bili-meta').length, 0)
    assert.equal(queryAll(line, 'a').length, 0)
    assert.equal(line.title, 'Context tokens measured by the local billion-context proxy for this session, separate from the harness estimate.')
    await m.update(h(BiliLine, { bili: biliViewFixture({ contextTokens: 50, contextTokensSource: 'estimate', contextView: { sentTotal: 420 } }) }))
    const estimate = query(m.container, '.lc-bili')
    assert.equal(text(query(estimate, 'b')), '50')
    assert.equal(text(query(estimate, '.lc-bili-meta')), '≈ 420 estimate')
  })
})
