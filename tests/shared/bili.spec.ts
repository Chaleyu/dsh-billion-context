import assert from 'node:assert/strict'
import { describe, test } from 'vitest'
import { biliManifestProblemOf, biliReadOf, biliStatusOf, parseBiliStatus } from '../../src/shared/bili'
import { biliManifestFixture, biliReadyFixture, biliStatusFixture } from '../helpers/biliFixture'

function problem(over: Record<string, unknown>): string {
  const parsed = parseBiliStatus(biliStatusFixture(over), 's1')
  assert.ok(!('status' in parsed), JSON.stringify(over))
  return parsed.problem
}

describe('bili status decoding', () => {
  test('a usage status decodes with its sent view and diagnostic link', () => {
    assert.deepEqual(
      biliStatusOf(biliStatusFixture({
        sessionRevision: 'rev-2',
        contextView: { scale: 'estimate', sentTotal: 420, anchor: { tokens: 400, kind: 'usage', at: 9 }, categories: [{ key: 'sysprompt', tokens: 100, pct: 25 }] },
        webUrl: 'http://127.0.0.1:18788/view',
      }), 's1'),
      {
        conversationId: 's1',
        sessionId: 'dsh-1',
        sessionRevision: 'rev-2',
        model: 'fixture-model',
        contextLimit: 1000000,
        contextTokens: 113149,
        contextTokensSource: 'usage',
        contextTokensAt: 1000,
        contextGeneration: 'g1',
        inputTokens: 100,
        cachedTokens: 80,
        outputTokens: 10,
        requests: 28,
        blocks: [{ id: 'b1', tier: 1, active: true }],
        lastSeen: 3000,
        sentView: { sentTotal: 420, anchor: { tokens: 400, kind: 'usage' }, categories: [{ key: 'sysprompt', tokens: 100 }] },
        report: { growth: null, categories: [{ key: 'sysprompt', tokens: 100, pct: 25 }], protectedMass: null, foldCount: null, switchCount: null, compressCreditTokens: null, compressibleRanges: null, panel: null },
        webUrl: 'http://127.0.0.1:18788/view',
      },
    )
  })

test('the report decodes leniently and never fails the status', () => {
    const empty = { growth: null, categories: null, protectedMass: null, foldCount: null, switchCount: null, compressCreditTokens: null, compressibleRanges: null, panel: null }
    assert.deepEqual(biliStatusOf(biliStatusFixture(), 's1')?.report, empty)
    assert.deepEqual(biliStatusOf(biliStatusFixture({
      contextView: {
        growth: 6358,
        categories: [null, { tokens: 5 }, { key: 'tool', tokens: 'many' }, { key: 'text', tokens: 7 }],
        folds: [{ seq: 1 }, { seq: 2 }],
        switches: [{ dim: 'model' }],
        protectedMass: { hardTokens: 4480, hardCount: 3, zoneTokens: 5795, zoneCount: 5, topCarriers: [null, { label: 'x' }, { tokens: 'x' }, { tokens: 900, label: 'system prompt' }] },
      },
      compressCreditTokens: 0,
      compressibleRanges: [null, { startRef: 5, endRef: 'm2', count: 1, tokens: 1 }, { startRef: 'm3', endRef: 6, count: 1, tokens: 1 }, { startRef: 'm4', endRef: 'm5', count: 'x', tokens: 1 }, { startRef: 'm6', endRef: 'm7', count: 1, tokens: 'x' }, { startRef: 'm00001', endRef: 'm00002', count: 3, tokens: 400 }],
      panel: 'REPORT',
    }), 's1')?.report, {
      growth: 6358,
      categories: [{ key: 'text', tokens: 7, pct: null }],
      protectedMass: { hardTokens: 4480, hardCount: 3, zoneTokens: 5795, zoneCount: 5, topCarriers: [{ tokens: 900, label: 'system prompt' }] },
      foldCount: 2,
      switchCount: 1,
      compressCreditTokens: 0,
      compressibleRanges: [{ startRef: 'm00001', endRef: 'm00002', count: 3, tokens: 400 }],
      panel: 'REPORT',
    })
    assert.deepEqual(biliStatusOf(biliStatusFixture({ contextView: { categories: 'none', folds: 'x', switches: 'y', protectedMass: 'z' }, compressibleRanges: 'none', panel: 7 }), 's1')?.report, empty)
  })

  test('estimate and unavailable sources keep their nullable fields', () => {
    const unavailable = biliStatusOf(biliStatusFixture({ contextTokens: null, contextTokensSource: 'unavailable', contextView: { sentTotal: -1, anchor: { tokens: 1 }, categories: 'none' }, webUrl: 'javascript:alert(1)' }), 's1')
    assert.equal(unavailable?.contextTokens, null)
    assert.equal(unavailable?.contextTokensSource, 'unavailable')
    assert.deepEqual(unavailable?.sentView, { sentTotal: null, anchor: null, categories: null })
    assert.equal(unavailable?.webUrl, null)
    assert.equal(biliStatusOf(biliStatusFixture({ webUrl: 'not a url' }), 's1')?.webUrl, null)
    assert.deepEqual(biliStatusOf(biliStatusFixture({ contextView: { categories: [null, { key: 'tool', tokens: 'many' }, { key: 'text', tokens: 7 }] } }), 's1')?.sentView?.categories, [{ key: 'text', tokens: 7 }], 'skips malformed categories')
    assert.equal(biliStatusOf(biliStatusFixture({ contextTokensSource: 'estimate' }), 's1')?.contextTokens, 113149)
  })

  test('every broken payload names its problem', () => {
    assert.deepEqual(parseBiliStatus(null, 's1'), { problem: 'status payload is not an object' })
    assert.equal(problem({ ok: false }), 'ok is not true')
    assert.equal(problem({ conversationId: 'other' }), 'conversationId does not match the request')
    assert.equal(problem({ contextTokensSource: 'guess' }), 'contextTokensSource is not usage, estimate or unavailable')
    assert.equal(problem({ contextTokens: 'many' }), 'contextTokens is not a non-negative number or null')
    assert.equal(problem({ contextTokens: -1 }), 'contextTokens is not a non-negative number or null')
    assert.equal(problem({ contextTokens: null }), 'usage source without a token count')
    assert.equal(problem({ contextTokens: 50, contextTokensSource: 'unavailable' }), 'unavailable source with a token count')
    assert.equal(problem({ requests: Number.NaN }), 'a required count is not a finite number')
    assert.equal(problem({ sessionRevision: 7 }), 'a nullable field has the wrong type')
    assert.equal(problem({ model: null }), 'sessionId or model is not a string')
    assert.equal(problem({ blocks: [{ id: 'b1', tier: 1, active: 'yes' }] }), 'blocks is not an array of {id, tier, active}')
    assert.equal(problem({ blocks: [null] }), 'blocks is not an array of {id, tier, active}')
    assert.equal(problem({ blocks: [{ id: 'b1', tier: 'x', active: true }] }), 'blocks is not an array of {id, tier, active}')
    assert.equal(problem({ blocks: 'none' }), 'blocks is not an array of {id, tier, active}')
    assert.equal(biliStatusOf(biliStatusFixture(), 'other'), null)
  })
})

describe('bili manifest validation', () => {
  test('a conforming manifest passes and anything else names the problem', () => {
    assert.equal(biliManifestProblemOf(biliManifestFixture({ toolNames: [] })), null)
    assert.equal(biliManifestProblemOf(null), 'manifest payload is not an object')
    assert.equal(biliManifestProblemOf(biliManifestFixture({ protocolVersion: '1' })), 'a required manifest field is missing or mistyped')
    assert.equal(biliManifestProblemOf(biliManifestFixture({ version: 1 })), 'a required manifest field is missing or mistyped')
    assert.equal(biliManifestProblemOf(biliManifestFixture({ toolNames: 'compress' })), 'a required manifest field is missing or mistyped')
    assert.equal(biliManifestProblemOf(biliManifestFixture({ protocolVersion: 2 })), 'unsupported protocolVersion 2')
    for (const statusEndpoint of ['__bili/plugin/status', '//evil.test/status', '/__bili/plugin/status?x=1', '/__bili/plugin/status#x']) {
      assert.equal(biliManifestProblemOf(biliManifestFixture({ statusEndpoint })), 'statusEndpoint is not a root-relative path', statusEndpoint)
    }
  })
})

describe('bili read decoding', () => {
  test('a ready or unavailable read round-trips and anything else is rejected', () => {
    const ready = biliReadOf(biliReadyFixture(), 's1')
    assert.equal(ready?.state, 'ready')
    assert.deepEqual(ready?.status.blocks, [{ id: 'b1', tier: 1, active: true }])
    assert.deepEqual(biliReadOf({ state: 'unavailable', reason: 'no-origin', detail: '' }, 's1'), { state: 'unavailable', reason: 'no-origin', detail: '' })
    assert.equal(biliReadOf({ state: 'unavailable', reason: 'elsewhere', detail: '' }, 's1'), null)
    assert.equal(biliReadOf({ ...biliReadyFixture(), origin: 7 }, 's1'), null)
    assert.equal(biliReadOf({ ...biliReadyFixture(), status: biliStatusFixture({ conversationId: 'other' }) }, 's1'), null)
    assert.equal(biliReadOf({ state: 'pending' }, 's1'), null)
    assert.equal(biliReadOf(null, 's1'), null)
  })
})
