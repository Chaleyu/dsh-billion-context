import { asPlainObject } from './decode'

export type BiliSource = 'usage' | 'estimate' | 'unavailable'

export const BILI_PROTOCOL_VERSION = 1

export interface BiliBlock {
  id: string
  tier: number
  active: boolean
}

export interface BiliCategory {
  key: string
  tokens: number
}

export interface BiliSentView {
  sentTotal: number | null
  anchor: { tokens: number; kind: string } | null
  categories: BiliCategory[] | null
}

export interface BiliReportCategory {
  key: string
  tokens: number
  pct: number | null
}

export interface BiliCarrier {
  tokens: number
  label: string
}

export interface BiliProtectedMass {
  hardTokens: number | null
  hardCount: number | null
  zoneTokens: number | null
  zoneCount: number | null
  topCarriers: BiliCarrier[] | null
}

export interface BiliCompressibleRange {
  startRef: string
  endRef: string
  count: number
  tokens: number
}

export interface BiliReport {
  growth: number | null
  categories: BiliReportCategory[] | null
  protectedMass: BiliProtectedMass | null
  foldCount: number | null
  switchCount: number | null
  compressCreditTokens: number | null
  compressibleRanges: BiliCompressibleRange[] | null
  panel: string | null
}

export interface BiliStatus {
  conversationId: string
  sessionId: string
  sessionRevision: string | null
  model: string
  contextLimit: number
  contextTokens: number | null
  contextTokensSource: BiliSource
  contextTokensAt: number | null
  contextGeneration: string | null
  inputTokens: number
  cachedTokens: number
  outputTokens: number
  requests: number
  blocks: BiliBlock[]
  lastSeen: number
  sentView: BiliSentView | null
  report: BiliReport
  webUrl: string | null
}

export interface BiliManifest {
  protocolVersion: number
  version: string
  commit: string
  statusEndpoint: string
}

export interface BiliReady {
  state: 'ready'
  origin: string
  version: string
  commit: string
  status: BiliStatus
  readAt: number
}

export type BiliUnavailableReason = 'no-origin' | 'origin' | 'manifest' | 'status' | 'invalid'

export interface BiliUnavailable {
  state: 'unavailable'
  reason: BiliUnavailableReason
  detail: string
}

export type BiliRead = BiliReady | BiliUnavailable

export interface BiliReadyWire {
  state: 'ready'
  origin: string
  version: string
  commit: string
  status: Record<string, unknown>
  readAt: number
}

export type BiliWire = BiliReadyWire | BiliUnavailable

export type BiliStatusParse = { status: BiliStatus } | { problem: string }

const REASONS: readonly BiliUnavailableReason[] = ['no-origin', 'origin', 'manifest', 'status', 'invalid']

function finiteOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function nullableStringOf(value: unknown): string | null | undefined {
  if (value === null) return null
  return typeof value === 'string' ? value : undefined
}

function nullableNumberOf(value: unknown): number | null | undefined {
  if (value === null) return null
  const number = finiteOf(value)
  return number === null ? undefined : number
}

function biliSourceOf(value: unknown): BiliSource | null {
  return value === 'usage' || value === 'estimate' || value === 'unavailable' ? value : null
}

function biliBlocksOf(value: unknown): BiliBlock[] | null {
  if (!Array.isArray(value)) return null
  const blocks: BiliBlock[] = []
  for (const item of value) {
    const record = asPlainObject(item)
    const tier = record === null ? null : finiteOf(record.tier)
    if (record === null || typeof record.id !== 'string' || tier === null || typeof record.active !== 'boolean') return null
    blocks.push({ id: record.id, tier, active: record.active })
  }
  return blocks
}

function sentViewOf(value: unknown): BiliSentView | null {
  const view = asPlainObject(value)
  if (view === null) return null
  const anchorRecord = asPlainObject(view.anchor)
  const anchorTokens = anchorRecord === null ? null : finiteOf(anchorRecord.tokens)
  const anchor = anchorRecord === null || anchorTokens === null || typeof anchorRecord.kind !== 'string' ? null : { tokens: anchorTokens, kind: anchorRecord.kind }
  const categories: BiliCategory[] = []
  for (const item of Array.isArray(view.categories) ? view.categories : []) {
    const record = asPlainObject(item)
    const tokens = record === null ? null : finiteOf(record.tokens)
    if (record !== null && typeof record.key === 'string' && tokens !== null) categories.push({ key: record.key, tokens })
  }
  const sentTotal = finiteOf(view.sentTotal)
  return {
    sentTotal: sentTotal !== null && sentTotal >= 0 ? sentTotal : null,
    anchor,
    categories: Array.isArray(view.categories) ? categories : null,
  }
}

function reportCategoriesOf(value: unknown): BiliReportCategory[] | null {
  if (!Array.isArray(value)) return null
  const categories: BiliReportCategory[] = []
  for (const item of value) {
    const record = asPlainObject(item)
    const tokens = record === null ? null : finiteOf(record.tokens)
    if (record !== null && typeof record.key === 'string' && tokens !== null) categories.push({ key: record.key, tokens, pct: finiteOf(record.pct) })
  }
  return categories
}

function carriersOf(value: unknown): BiliCarrier[] | null {
  if (!Array.isArray(value)) return null
  const carriers: BiliCarrier[] = []
  for (const item of value) {
    const record = asPlainObject(item)
    const tokens = record === null ? null : finiteOf(record.tokens)
    if (record !== null && typeof record.label === 'string' && tokens !== null) carriers.push({ tokens, label: record.label })
  }
  return carriers
}

function protectedMassOf(value: unknown): BiliProtectedMass | null {
  const record = asPlainObject(value)
  if (record === null) return null
  return {
    hardTokens: finiteOf(record.hardTokens),
    hardCount: finiteOf(record.hardCount),
    zoneTokens: finiteOf(record.zoneTokens),
    zoneCount: finiteOf(record.zoneCount),
    topCarriers: carriersOf(record.topCarriers),
  }
}

function countOf(value: unknown): number | null {
  return Array.isArray(value) ? value.length : null
}

function rangesOf(value: unknown): BiliCompressibleRange[] | null {
  if (!Array.isArray(value)) return null
  const ranges: BiliCompressibleRange[] = []
  for (const item of value) {
    const record = asPlainObject(item)
    const count = record === null ? null : finiteOf(record.count)
    const tokens = record === null ? null : finiteOf(record.tokens)
    if (record === null || typeof record.startRef !== 'string' || typeof record.endRef !== 'string' || count === null || tokens === null) continue
    ranges.push({ startRef: record.startRef, endRef: record.endRef, count, tokens })
  }
  return ranges
}

function reportOf(record: Record<string, unknown>): BiliReport {
  const view = asPlainObject(record.contextView)
  return {
    growth: view === null ? null : finiteOf(view.growth),
    categories: view === null ? null : reportCategoriesOf(view.categories),
    protectedMass: view === null ? null : protectedMassOf(view.protectedMass),
    foldCount: view === null ? null : countOf(view.folds),
    switchCount: view === null ? null : countOf(view.switches),
    compressCreditTokens: finiteOf(record.compressCreditTokens),
    compressibleRanges: rangesOf(record.compressibleRanges),
    panel: typeof record.panel === 'string' ? record.panel : null,
  }
}

function webUrlOf(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null
  } catch {
    return null
  }
}

export function parseBiliStatus(value: unknown, conversationId: string): BiliStatusParse {
  const record = asPlainObject(value)
  if (record === null) return { problem: 'status payload is not an object' }
  if (record.ok !== true) return { problem: 'ok is not true' }
  if (record.conversationId !== conversationId) return { problem: 'conversationId does not match the request' }
  const source = biliSourceOf(record.contextTokensSource)
  if (source === null) return { problem: 'contextTokensSource is not usage, estimate or unavailable' }
  const contextTokens = nullableNumberOf(record.contextTokens)
  if (contextTokens === undefined || (contextTokens !== null && contextTokens < 0)) return { problem: 'contextTokens is not a non-negative number or null' }
  if (source === 'usage' && contextTokens === null) return { problem: 'usage source without a token count' }
  if (source === 'unavailable' && contextTokens !== null) return { problem: 'unavailable source with a token count' }
  const contextLimit = finiteOf(record.contextLimit)
  const inputTokens = finiteOf(record.inputTokens)
  const cachedTokens = finiteOf(record.cachedTokens)
  const outputTokens = finiteOf(record.outputTokens)
  const requests = finiteOf(record.requests)
  const lastSeen = finiteOf(record.lastSeen)
  const missing = contextLimit === null || inputTokens === null || cachedTokens === null
  if (missing || outputTokens === null || requests === null || lastSeen === null) {
    return { problem: 'a required count is not a finite number' }
  }
  const sessionRevision = nullableStringOf(record.sessionRevision)
  const contextGeneration = nullableStringOf(record.contextGeneration)
  const contextTokensAt = nullableNumberOf(record.contextTokensAt)
  if (sessionRevision === undefined || contextGeneration === undefined || contextTokensAt === undefined) return { problem: 'a nullable field has the wrong type' }
  if (typeof record.sessionId !== 'string' || typeof record.model !== 'string') return { problem: 'sessionId or model is not a string' }
  const blocks = biliBlocksOf(record.blocks)
  if (blocks === null) return { problem: 'blocks is not an array of {id, tier, active}' }
  return {
    status: {
      conversationId,
      sessionId: record.sessionId,
      sessionRevision,
      model: record.model,
      contextLimit,
      contextTokens,
      contextTokensSource: source,
      contextTokensAt,
      contextGeneration,
      inputTokens,
      cachedTokens,
      outputTokens,
      requests,
      blocks,
      lastSeen,
      sentView: sentViewOf(record.contextView),
      report: reportOf(record),
      webUrl: webUrlOf(record.webUrl),
    },
  }
}

export function biliStatusOf(value: unknown, conversationId: string): BiliStatus | null {
  const parsed = parseBiliStatus(value, conversationId)
  return 'status' in parsed ? parsed.status : null
}

export function biliManifestProblemOf(value: unknown): string | null {
  const record = asPlainObject(value)
  if (record === null) return 'manifest payload is not an object'
  const protocolVersion = finiteOf(record.protocolVersion)
  const statusEndpoint = record.statusEndpoint
  if (protocolVersion === null || typeof record.version !== 'string' || typeof record.commit !== 'string' || !Array.isArray(record.toolNames)) {
    return 'a required manifest field is missing or mistyped'
  }
  if (protocolVersion !== BILI_PROTOCOL_VERSION) return `unsupported protocolVersion ${protocolVersion}`
  if (typeof statusEndpoint !== 'string' || !statusEndpoint.startsWith('/') || statusEndpoint.startsWith('//') || statusEndpoint.includes('?') || statusEndpoint.includes('#')) {
    return 'statusEndpoint is not a root-relative path'
  }
  return null
}

export function biliReadOf(value: unknown, conversationId: string): BiliRead | null {
  const record = asPlainObject(value)
  if (record === null) return null
  if (record.state === 'ready') {
    const readAt = finiteOf(record.readAt)
    const status = biliStatusOf({ ok: true, ...asPlainObject(record.status) }, conversationId)
    if (typeof record.origin !== 'string' || typeof record.version !== 'string' || typeof record.commit !== 'string' || readAt === null || status === null) return null
    return { state: 'ready', origin: record.origin, version: record.version, commit: record.commit, status, readAt }
  }
  if (record.state === 'unavailable' && REASONS.includes(record.reason as BiliUnavailableReason) && typeof record.detail === 'string') {
    return { state: 'unavailable', reason: record.reason as BiliUnavailableReason, detail: record.detail }
  }
  return null
}
