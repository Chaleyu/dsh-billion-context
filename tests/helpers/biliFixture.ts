import { biliStatusOf, type BiliReady } from '../../src/shared/bili'

export const BILI_ORIGIN = 'http://127.0.0.1:18788'

export function biliStatusFixture(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    ok: true,
    conversationId: 's1',
    sessionId: 'dsh-1',
    sessionRevision: null,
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
    contextView: null,
    webUrl: null,
    ...over,
  }
}

export function biliManifestFixture(over: Record<string, unknown> = {}): Record<string, unknown> {
  return { ok: true, protocolVersion: 1, version: '0.1.219', commit: '9c4e7d4b', statusEndpoint: '/__bili/plugin/status', toolNames: ['compress'], ...over }
}

export function biliReadyFixture(sessionId = 's1', over: Record<string, unknown> = {}): BiliReady {
  const status = biliStatusOf(biliStatusFixture({ conversationId: sessionId, ...over }), sessionId)
  if (status === null) throw new Error('invalid bili status fixture')
  return { state: 'ready', origin: BILI_ORIGIN, version: '0.1.219', commit: '9c4e7d4b', status, readAt: 5 }
}
