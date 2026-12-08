import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { asPlainObject, stringOf } from '../shared/decode'
import { biliManifestProblemOf, parseBiliStatus, type BiliManifest, type BiliWire } from '../shared/bili'
import { failure, mountPostRoute, readBody, reply } from './postRoute'

export const BILI_ROUTE = '/api/dsh-context/bili'

const MANIFEST_PATH = '/__bili/plugin/manifest'
const MANIFEST_TTL_MS = 60_000
const FETCH_TIMEOUT_MS = 2_000
const DETAIL_LIMIT = 120
const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '[::1]']

type BiliFetcher = (url: string, init: RequestInit) => Promise<Response>
type OriginReader = () => Promise<string | null>
export type BiliWarn = (message: string) => void
type ManifestRead = { manifest: BiliManifest } | { problem: string }

const defaultFetcher: BiliFetcher = (url, init) => fetch(url, init)
let fetcher: BiliFetcher = defaultFetcher
const defaultOriginReader: OriginReader = () => readOriginFile(biliOriginPath())
let originReader: OriginReader = defaultOriginReader
let cachedManifest: { origin: string; at: number; manifest: BiliManifest } | null = null
let lastWarning: string | null = null

export function biliOriginPath(): string {
  return join(homedir(), '.local', 'state', 'billion-context', 'proxy-origin')
}

export async function readOriginFile(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch {
    return null
  }
}

export function loopbackOriginOf(text: string): string | null {
  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
  if (url.username !== '' || url.password !== '' || url.search !== '' || url.hash !== '' || url.pathname !== '/') return null
  return LOOPBACK_HOSTS.includes(url.hostname) ? url.origin : null
}

export function setBiliFetcher(next: BiliFetcher | null): void {
  fetcher = next ?? defaultFetcher
}

export function setBiliOriginReader(next: OriginReader | null): void {
  originReader = next ?? defaultOriginReader
}

export function resetBiliCache(): void {
  cachedManifest = null
  lastWarning = null
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

function detailOf(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).slice(0, DETAIL_LIMIT)
}

function warnOnce(warn: BiliWarn, message: string): void {
  if (message === lastWarning) return
  lastWarning = message
  warn(message)
}

async function manifestOf(origin: string): Promise<ManifestRead> {
  if (cachedManifest !== null && cachedManifest.origin === origin && Date.now() - cachedManifest.at < MANIFEST_TTL_MS) {
    return { manifest: cachedManifest.manifest }
  }
  try {
    const response = await fetcher(origin + MANIFEST_PATH, { redirect: 'error', signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    if (!response.ok) return { problem: `HTTP ${response.status}` }
    const payload: unknown = await response.json()
    const problem = biliManifestProblemOf(payload)
    if (problem !== null) return { problem }
    const record = asPlainObject(payload) as { protocolVersion: number; version: string; commit: string; statusEndpoint: string }
    const manifest: BiliManifest = {
      protocolVersion: record.protocolVersion,
      version: record.version,
      commit: record.commit,
      statusEndpoint: record.statusEndpoint,
    }
    cachedManifest = { origin, at: Date.now(), manifest }
    return { manifest }
  } catch {
    return { problem: 'fetch failed' }
  }
}

export async function readBili(sessionId: string, warn: BiliWarn): Promise<BiliWire> {
  const text = await originReader()
  const rawOrigin = text === null ? undefined : stringOf(asPlainObject(parseJson(text))?.origin)
  if (rawOrigin === undefined) return { state: 'unavailable', reason: 'no-origin', detail: '' }
  const origin = loopbackOriginOf(rawOrigin)
  if (origin === null) {
    warnOnce(warn, `dsh-context: billion-context origin "${rawOrigin.slice(0, DETAIL_LIMIT)}" is not a loopback origin`)
    return { state: 'unavailable', reason: 'origin', detail: rawOrigin.slice(0, DETAIL_LIMIT) }
  }
  const read = await manifestOf(origin)
  if (!('manifest' in read)) {
    warnOnce(warn, `dsh-context: billion-context manifest at ${origin} is unavailable (${read.problem})`)
    return { state: 'unavailable', reason: 'manifest', detail: read.problem.slice(0, DETAIL_LIMIT) }
  }
  const { manifest } = read
  try {
    const response = await fetcher(origin + manifest.statusEndpoint + '?conversationId=' + encodeURIComponent(sessionId), {
      redirect: 'error',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })
    if (!response.ok) {
      cachedManifest = null
      if (response.status !== 404) warnOnce(warn, `dsh-context: billion-context status for "${sessionId}" answered HTTP ${response.status}`)
      return { state: 'unavailable', reason: 'status', detail: `HTTP ${response.status}` }
    }
    const record = asPlainObject(await response.json())
    if (record === null) {
      const problem = 'status payload is not an object'
      warnOnce(warn, `dsh-context: billion-context status for "${sessionId}" is invalid (${problem})`)
      return { state: 'unavailable', reason: 'invalid', detail: problem }
    }
    const parsed = parseBiliStatus(record, sessionId)
    if (!('status' in parsed)) {
      warnOnce(warn, `dsh-context: billion-context status for "${sessionId}" is invalid (${parsed.problem})`)
      return { state: 'unavailable', reason: 'invalid', detail: parsed.problem.slice(0, DETAIL_LIMIT) }
    }
    return { state: 'ready', origin, version: manifest.version, commit: manifest.commit, status: record, readAt: Date.now() }
  } catch (error) {
    cachedManifest = null
    warnOnce(warn, `dsh-context: billion-context status for "${sessionId}" could not be read (${detailOf(error)})`)
    return { state: 'unavailable', reason: 'status', detail: detailOf(error) }
  }
}

export function watchBiliChannel(ctx: Context): void {
  mountPostRoute({
    ctx,
    deps: ['connection'],
    path: BILI_ROUTE,
    label: 'dsh-context: bili route',
    handler: () => async (request: Request): Promise<Response> => {
      const read = await readBody(request)
      if (!read.ok) return read.response
      const sessionId = stringOf(asPlainObject(read.body)?.sessionId)
      if (sessionId === undefined) return failure('dsh-context/bad-request', 'missing sessionId')
      return reply({ ok: true, value: await readBili(sessionId, (message) => { ctx.logger.warn(message) }) })
    },
  })
}
