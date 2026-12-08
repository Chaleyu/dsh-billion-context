import assert from 'node:assert/strict'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, test, vi } from 'vitest'
import { BILI_ROUTE, biliOriginPath, loopbackOriginOf, readBili, readOriginFile, resetBiliCache, setBiliFetcher, setBiliOriginReader, watchBiliChannel, type BiliWarn } from '../../src/host/bili'
import { BILI_ORIGIN as ORIGIN, biliManifestFixture, biliStatusFixture } from '../helpers/biliFixture'
import { fakeCtx, postJson } from './helpers/ctx'

const MANIFEST = biliManifestFixture()
const ok = (sessionId = 's1'): Record<string, unknown> => biliStatusFixture({ conversationId: sessionId })

interface FetchLog {
  url: string
  redirect: RequestInit['redirect'] | undefined
}

type Reply = Record<string, unknown> | Response | (() => Promise<unknown>) | 'reject' | 'status'

function stubProxy(origin: string | null, manifest: Reply, replies: Reply[]): { log: FetchLog[]; origins: () => number } {
  const log: FetchLog[] = []
  let originReads = 0
  setBiliOriginReader(async () => {
    originReads += 1
    return origin === null ? null : JSON.stringify({ origin })
  })
  setBiliFetcher(async (url, init) => {
    log.push({ url, redirect: init.redirect })
    const reply = url.endsWith('/__bili/plugin/manifest') ? manifest : replies.shift()
    if (reply === 'reject') throw 'down'
    if (reply === 'status') return new Response(null, { status: 404 })
    if (reply instanceof Response) return reply
    if (typeof reply === 'function') return { ok: true, status: 200, json: reply } as unknown as Response
    return Response.json(reply ?? {})
  })
  return { log, origins: () => originReads }
}

const unavailable = (reason: string, detail: unknown): unknown => ({ state: 'unavailable', reason, detail })

let warns: string[]
const warn: BiliWarn = message => { warns.push(message) }

beforeEach(() => {
  warns = []
  resetBiliCache()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(1_000_000)
})

afterEach(() => {
  setBiliFetcher(null)
  setBiliOriginReader(null)
  resetBiliCache()
  vi.useRealTimers()
})

describe('loopbackOriginOf', () => {
  test('it accepts credential-less http origins on loopback and nothing else', () => {
    assert.equal(loopbackOriginOf('http://127.0.0.1:18788'), 'http://127.0.0.1:18788')
    assert.equal(loopbackOriginOf('https://localhost:8443/'), 'https://localhost:8443')
    assert.equal(loopbackOriginOf('http://[::1]:18788'), 'http://[::1]:18788')
    for (const bad of ['http://192.168.1.2:18788', 'ftp://127.0.0.1', 'http://user:pass@127.0.0.1:18788', 'http://127.0.0.1:18788/?x=1', 'http://127.0.0.1:18788/#x', 'http://127.0.0.1:18788/status', 'not a url']) {
      assert.equal(loopbackOriginOf(bad), null, bad)
    }
  })
})

describe('origin file', () => {
  test('it lives in the user state directory and an unreadable file is absent', async () => {
    assert.equal(biliOriginPath(), join(homedir(), '.local', 'state', 'billion-context', 'proxy-origin'))
    assert.match((await readOriginFile(join(process.cwd(), 'package.json'))) ?? '', /"name"/)
    assert.equal(await readOriginFile(join(process.cwd(), '.tmp', 'no-such-origin')), null)
  })

  test('a missing or malformed file makes the read silently unavailable', async () => {
    vi.stubEnv('HOME', join(process.cwd(), '.tmp', 'no-such-home'))
    try {
      assert.deepEqual(await readBili('s1', warn), unavailable('no-origin', ''))
    } finally {
      vi.unstubAllEnvs()
    }
    setBiliOriginReader(async () => '{not json')
    assert.deepEqual(await readBili('s1', warn), unavailable('no-origin', ''))
    assert.equal(warns.length, 0, 'an uninstalled proxy is not a fault')
  })
})

describe('readBili', () => {
  test('every unreadable step degrades to a named reason and records one diagnostic', async () => {
    const cases: [string, () => void, unknown][] = [
      ['non-loopback origin', () => stubProxy('http://192.168.1.2:18788', MANIFEST, []), unavailable('origin', 'http://192.168.1.2:18788')],
      ['manifest HTTP error', () => stubProxy(ORIGIN, 'status', []), unavailable('manifest', 'HTTP 404')],
      ['manifest offline', () => stubProxy(ORIGIN, 'reject', []), unavailable('manifest', 'fetch failed')],
      ['manifest mistyped', () => stubProxy(ORIGIN, {}, []), unavailable('manifest', 'a required manifest field is missing or mistyped')],
      ['manifest protocol', () => stubProxy(ORIGIN, biliManifestFixture({ protocolVersion: 2 }), []), unavailable('manifest', 'unsupported protocolVersion 2')],
      ['status offline', () => stubProxy(ORIGIN, MANIFEST, ['reject']), unavailable('status', 'down')],
      ['status error', () => stubProxy(ORIGIN, MANIFEST, [() => { throw new Error('timed out') }]), unavailable('status', 'timed out')],
      ['status HTTP error', () => stubProxy(ORIGIN, MANIFEST, [new Response(null, { status: 503 })]), unavailable('status', 'HTTP 503')],
      ['non-error rejection', () => { setBiliOriginReader(async () => JSON.stringify({ origin: ORIGIN })); setBiliFetcher(async url => { if (url.endsWith('/manifest')) return Response.json(MANIFEST); throw 'offline' }) }, unavailable('status', 'offline')],
    ]
    for (const [label, arrange, expected] of cases) {
      resetBiliCache()
      warns = []
      arrange()
      assert.deepEqual(await readBili('s1', warn), expected, label)
      assert.equal(warns.length, 1, label)
    }
  })

  test('the same diagnostic is recorded once', async () => {
    stubProxy(ORIGIN, 'status', ['reject', 'reject'])
    await readBili('s1', warn)
    await readBili('s1', warn)
    assert.equal(warns.length, 1, 'an unreachable manifest is reported once')
    resetBiliCache()
    stubProxy(ORIGIN, MANIFEST, ['reject', 'reject'])
    await readBili('s1', warn)
    await readBili('s1', warn)
    assert.equal(warns.length, 2, 'and so is a status read that keeps failing')
  })


  test('an unknown session is quiet, a failed status drops the cached manifest, and an invalid payload names its problem', async () => {
    const { log } = stubProxy(ORIGIN, MANIFEST, ['status', ok(), async () => null, { ok: false }, ok('other')])
    assert.deepEqual(await readBili('s1', warn), unavailable('status', 'HTTP 404'))
    assert.equal(warns.length, 0, 'a 404 is an unknown session, not a fault')
    assert.deepEqual(await readBili('s1', warn), { state: 'ready', origin: ORIGIN, version: MANIFEST.version, commit: MANIFEST.commit, status: ok(), readAt: 1_000_000 })
    assert.equal(log.filter(entry => entry.url.endsWith('/manifest')).length, 2, 'the failed status re-reads the manifest')
    assert.deepEqual(await readBili('s1', warn), unavailable('invalid', 'status payload is not an object'))
    assert.deepEqual(await readBili('s1', warn), unavailable('invalid', 'ok is not true'))
    assert.deepEqual(await readBili('s1', warn), unavailable('invalid', 'conversationId does not match the request'))
    assert.ok(warns[0].endsWith('is invalid (status payload is not an object)'))
    assert.ok(warns[1].endsWith('is invalid (ok is not true)'))
    assert.ok(warns[2].endsWith('is invalid (conversationId does not match the request)'))
    assert.ok(log.every(entry => entry.redirect === 'error'), 'the proxy is never followed off the loopback')
    assert.equal(log[0].url, ORIGIN + '/__bili/plugin/manifest')
    assert.equal(log[1].url, ORIGIN + '/__bili/plugin/status?conversationId=s1')
  })

  test('the manifest is cached per origin for sixty seconds', async () => {
    const { log, origins } = stubProxy(ORIGIN, MANIFEST, [ok(), ok(), ok()])
    await readBili('s1', warn)
    await readBili('s1', warn)
    assert.equal(log.length, 3, 'one manifest read serves two status reads')
    assert.equal(origins(), 2, 'the origin file is read on every request')
    vi.setSystemTime(1_060_000)
    await readBili('s1', warn)
    assert.equal(log.length, 5, 'the expired manifest is read again')
    let origin = ORIGIN
    setBiliOriginReader(async () => JSON.stringify({ origin }))
    let manifests = 0
    setBiliFetcher(async url => {
      if (url.endsWith('/manifest')) { manifests += 1; return Response.json(MANIFEST) }
      return Response.json(ok())
    })
    resetBiliCache()
    await readBili('s1', warn)
    await readBili('s1', warn)
    origin = 'http://localhost:18788'
    await readBili('s1', warn)
    assert.equal(manifests, 2, 'a manifest cached for one origin is not reused for another')
  })

  test('the default fetcher reads the proxy through the global fetch', async () => {
    setBiliOriginReader(async () => JSON.stringify({ origin: ORIGIN }))
    const inits: RequestInit[] = []
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      inits.push(init)
      return url.endsWith('/manifest') ? Response.json(MANIFEST) : Response.json(ok())
    })
    setBiliFetcher(null)
    assert.equal((await readBili('s1', warn)).state, 'ready')
    assert.deepEqual(inits.map(init => init.redirect), ['error', 'error'])
    vi.unstubAllGlobals()
  })
})

describe('bili route', () => {
  test('it serves the read of a session id, records diagnostics and rejects malformed requests', async () => {
    const logged: string[] = []
    const { ctx, captured } = fakeCtx({ connection: { fetch: { register: () => () => {} } } }, { logger: { warn: (message: string) => { logged.push(message) } } })
    watchBiliChannel(ctx)
    stubProxy(ORIGIN, MANIFEST, [ok(), 'reject'])
    const reply = await postJson(captured, BILI_ROUTE, { sessionId: 's1' })
    assert.equal(reply.ok, true)
    assert.equal(((reply.value as Record<string, unknown>).status as { conversationId: string }).conversationId, 's1')
    const malformed = await captured.fetch!(new Request('http://dsh.test' + BILI_ROUTE, { method: 'POST', body: '{not json' }))
    assert.equal(malformed.status, 200)
    assert.deepEqual(await malformed.json(), { ok: false, error: { code: 'dsh-context/bad-request', message: 'body is not JSON' } })
    const missing = await postJson(captured, BILI_ROUTE, {})
    assert.equal(missing.ok, false)
    assert.equal((missing.error as Record<string, unknown>).code, 'dsh-context/bad-request')
    assert.equal(((await postJson(captured, BILI_ROUTE, { sessionId: 's1' })).value as { reason: string }).reason, 'status')
    assert.equal(logged.length, 1)
    assert.ok(logged[0].includes('could not be read (down)'))
  })
})
