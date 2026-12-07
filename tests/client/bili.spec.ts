import { act, createElement as h } from 'react'
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import { BILI_POLL_MS, readBili, resetBili, subscribeBili, useBili, type BiliSnapshot, type BiliView } from '../../src/client/bili'
import { biliReadyFixture } from '../helpers/biliFixture'
import { flush, mount } from './helpers/kit'

const NO_ORIGIN: Record<string, unknown> = { state: 'unavailable', reason: 'no-origin', detail: '' }
const ready = (sessionId: string, over: Record<string, unknown> = {}): Record<string, unknown> => biliReadyFixture(sessionId, over) as unknown as Record<string, unknown>

type Outcome = Record<string, unknown> | { hold: Outcome } | 'echo' | 'throw' | 'bad-json' | 'not-ok' | null

interface Route {
  bodies: string[]
  release: () => void
  pending: () => number
}

function stubRoute(outcomes: Outcome[]): Route {
  const bodies: string[] = []
  const held: (() => void)[] = []
  const json = async (outcome: Outcome | undefined, sessionId: string): Promise<unknown> => {
    if (outcome === 'echo') return { ok: true, value: ready(sessionId) }
    if (outcome === 'bad-json') throw new SyntaxError('not json')
    if (outcome === 'not-ok') return { ok: false }
    if (outcome === null || typeof outcome !== 'object' || !('hold' in outcome)) return { ok: true, value: outcome }
    await new Promise<void>(resolve => { held.push(resolve) })
    return json((outcome as { hold: Outcome }).hold, sessionId)
  }
  vi.stubGlobal('fetch', async (_input: unknown, init?: { body?: string }) => {
    bodies.push(init?.body ?? '')
    const outcome = outcomes.shift()
    if (outcome === 'throw') throw new Error('down')
    const sessionId = (JSON.parse(init?.body ?? '{}') as { sessionId?: string }).sessionId ?? ''
    return { ok: true, status: 200, json: () => json(outcome, sessionId) }
  })
  return { bodies, release: () => { held.shift()?.() }, pending: () => bodies.length }
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
  await flush()
}

let visibility: DocumentVisibilityState

beforeEach(() => {
  resetBili()
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(10_000)
})

afterEach(() => {
  resetBili()
  vi.useRealTimers()
  delete (document as { visibilityState?: unknown }).visibilityState
})

const tokensOf = (read: unknown): number => (read as { status: { contextTokens: number } }).status.contextTokens

describe('readBili', () => {
  test('in-flight reads are shared and a ready read is cached for the poll interval', async () => {
    const route = stubRoute([{ hold: ready('a', { contextTokens: 2 }) }, ready('a', { contextTokens: 3 }), ready('a', { contextTokens: 4 })])
    const first = readBili('a')
    void readBili('a')
    assert.equal(route.pending(), 1, 'in-flight reads are shared')
    await flush()
    route.release()
    const one = await first
    assert.equal(tokensOf(one), 2)
    assert.equal(await readBili('a'), one, 'a fresh read is served from the cache')
    assert.equal(route.pending(), 1)
    vi.setSystemTime(10_000 + BILI_POLL_MS - 1)
    assert.equal(await readBili('a'), one)
    assert.equal(route.pending(), 1)
    vi.setSystemTime(10_000 + BILI_POLL_MS)
    assert.equal(tokensOf(await readBili('a')), 3, 'an expired read is read again')
    assert.equal(tokensOf(await readBili('a', true)), 4, 'a forced read bypasses the cache')
    assert.deepEqual(route.bodies, [1, 2, 3].map(() => JSON.stringify({ sessionId: 'a' })))
  })

  test('failed and malformed route reads surface as null and are read again at the next poll', async () => {
    stubRoute(['throw', 'bad-json', 'not-ok', { state: 'pending' }, null])
    for (const sessionId of ['a', 'a', 'b', 'c', 'd']) assert.equal(await readBili(sessionId), null)
    vi.setSystemTime(10_000 + BILI_POLL_MS - 1)
    assert.equal(await readBili('a'), null)
    assert.equal(await readBili('b'), null)
  })

  test('the ready cache keeps the sixteen most recently read sessions', async () => {
    const route = stubRoute(Array.from({ length: 40 }, () => 'echo' as Outcome))
    for (let index = 0; index < 17; index += 1) assert.equal((await readBili(`s${index}`))?.state, 'ready')
    assert.equal((await readBili('s16'))?.state, 'ready', 'the newest entry is cached')
    assert.equal(route.pending(), 17)
    assert.equal((await readBili('s0'))?.state, 'ready', 'the evicted entry is read again')
    assert.equal(route.pending(), 18)
  })

  test('a read that lands after a reset neither refills the cache nor drops a newer in-flight read', async () => {
    const route = stubRoute([{ hold: ready('a', { contextTokens: 1 }) }, { hold: ready('a', { contextTokens: 2 }) }])
    void readBili('a')
    await flush()
    resetBili()
    const newer = readBili('a')
    await flush()
    route.release()
    await flush()
    void readBili('a')
    assert.equal(route.pending(), 2, 'the newer in-flight read is still shared')
    route.release()
    const latest = await newer
    assert.equal(tokensOf(latest), 2)
    assert.equal(await readBili('a'), latest, 'the cache holds the newer read only')
  })
})

describe('subscribeBili', () => {
  test('a watched session polls every ten seconds while the tab is visible', async () => {
    const route = stubRoute([ready('a'), ready('a'), ready('a', { contextGeneration: 'g2' })])
    const commits: number[] = []
    subscribeBili('a', () => { commits.push(route.pending()) })
    await flush()
    assert.deepEqual(commits, [1])
    await advance(BILI_POLL_MS - 1)
    assert.deepEqual(commits, [1])
    await advance(1)
    assert.deepEqual([commits, route.pending()], [[1], 2], 'an unchanged observation keeps the view')
    await advance(BILI_POLL_MS)
    assert.deepEqual(commits, [1, 3], 'a new observation is published')
  })

  test('an unchanged unavailable read commits nothing until a ready read lands', async () => {
    const route = stubRoute([NO_ORIGIN, NO_ORIGIN, ready('a')])
    let commits = 0
    subscribeBili('a', () => { commits += 1 })
    await flush()
    assert.equal(commits, 0)
    await advance(BILI_POLL_MS)
    assert.deepEqual([commits, route.pending()], [0, 2], 'the same unavailable read is silent')
    await advance(BILI_POLL_MS)
    assert.equal(commits, 1)
  })

  test('a hidden tab schedules nothing and refreshes at once when it becomes visible', async () => {
    const route = stubRoute([ready('a'), ready('a', { contextGeneration: 'g2' }), ready('a', { contextGeneration: 'g3' })])
    visibility = 'hidden'
    subscribeBili('a', () => {})
    await flush()
    await advance(BILI_POLL_MS * 3)
    assert.equal(route.pending(), 1, 'no polling while hidden')
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    await flush()
    assert.equal(route.pending(), 2, 'visible again reads immediately')
    visibility = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
    await flush()
    assert.equal(route.pending(), 2, 'a hidden tab ignores the event')
    await advance(BILI_POLL_MS)
    assert.equal(route.pending(), 3, 'the poll scheduled before hiding still fires')
    await advance(BILI_POLL_MS * 2)
    assert.equal(route.pending(), 3, 'and schedules nothing further while hidden')
  })

  test('subscribers share one poll, and the visibility listener leaves with the last session', async () => {
    const route = stubRoute([ready('a'), ready('b'), ready('b'), ready('b')])
    let alpha = 0
    let beta = 0
    const stopAlpha = subscribeBili('a', () => { alpha += 1 })
    const stopAlphaToo = subscribeBili('a', () => { alpha += 1 })
    const stopBeta = subscribeBili('b', () => { beta += 1 })
    await flush()
    assert.deepEqual([alpha, beta, route.pending()], [2, 1, 2])
    stopAlpha()
    stopAlpha()
    stopAlphaToo()
    await advance(BILI_POLL_MS)
    assert.deepEqual([alpha, beta, route.pending()], [2, 1, 3], 'a repeated stop is harmless, the other session keeps polling and an unchanged observation commits nothing')
    stopBeta()
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    await flush()
    assert.equal(route.pending(), 3, 'no timer and no visibility listener remain')
  })

  test('unsubscribing during a pending read neither emits nor reschedules', async () => {
    const route = stubRoute([{ hold: ready('a') }])
    let commits = 0
    const stop = subscribeBili('a', () => { commits += 1 })
    await flush()
    stop()
    route.release()
    await flush()
    await advance(BILI_POLL_MS * 2)
    assert.deepEqual([commits, route.pending()], [0, 1])
  })
})

describe('useBili', () => {
  const seen: BiliSnapshot[] = []

  function Probe(props: { sessionId: string | undefined }): null {
    seen.push(useBili(props.sessionId))
    return null
  }

  const latest = (): BiliSnapshot => seen[seen.length - 1]

  beforeEach(() => { seen.length = 0 })

  test('a blank session id opens no channel', async () => {
    const route = stubRoute([])
    const m = await mount(h(Probe, { sessionId: '' }))
    await m.update(h(Probe, { sessionId: undefined }))
    assert.equal(route.pending(), 0)
    assert.deepEqual(seen, [null, null])
  })

  test('the snapshot goes pending, fresh, stale and fresh again', async () => {
    const route = stubRoute([ready('a'), NO_ORIGIN, ready('a', { contextGeneration: 'g2' })])
    const m = await mount(h(Probe, { sessionId: 'a' }))
    assert.equal(seen[0], 'pending', 'the row is reserved before the first read')
    await flush()
    const view = (): BiliView | undefined => {
      const snapshot = latest()
      return snapshot !== null && snapshot !== 'pending' ? snapshot : undefined
    }
    const fresh = view()
    assert.equal(fresh?.stale, false)
    assert.equal(fresh?.read.status.contextTokens, 113149)
    assert.equal(route.pending(), 1)
    await advance(BILI_POLL_MS)
    assert.equal(view()?.stale, true, 'the last ready read stays on screen, marked stale')
    assert.equal(view()?.read, fresh?.read)
    await advance(BILI_POLL_MS)
    assert.equal(view()?.stale, false)
    assert.equal(view()?.read.status.contextGeneration, 'g2')
    await m.unmount()
  })

  test('an unchanged observation does not render again', async () => {
    const route = stubRoute([ready('a'), ready('a')])
    const m = await mount(h(Probe, { sessionId: 'a' }))
    await flush()
    const renders = seen.length
    await advance(BILI_POLL_MS)
    assert.equal(route.pending(), 2, 'the poll still happened')
    assert.equal(seen.length, renders)
    await m.unmount()
  })
})

describe('resetBili', () => {
  test('it clears timers, cached reads and the visibility listener, and is safe to repeat', async () => {
    const route = stubRoute([ready('a'), { hold: ready('b') }])
    const stopA = subscribeBili('a', () => {})
    await flush()
    const stopB = subscribeBili('b', () => {})
    await flush()
    stopA()
    resetBili()
    resetBili()
    route.release()
    await flush()
    stopB()
    await advance(BILI_POLL_MS * 2)
    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    await flush()
    assert.equal(route.pending(), 2)
    vi.stubGlobal('fetch', async () => ({ ok: true, status: 200, json: async () => ({ ok: true, value: NO_ORIGIN }) }))
    assert.deepEqual(await readBili('b'), NO_ORIGIN, 'a read that lands after the reset is dropped')
    assert.deepEqual(await readBili('a'), NO_ORIGIN, 'the cache was dropped')
  })
})
