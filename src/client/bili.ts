import { useCallback, useSyncExternalStore } from 'react'
import { BILI_ROUTE } from './apiRoutes'
import { postRouteQuietly } from './route'
import { biliReadOf, type BiliRead, type BiliReady } from '../shared/bili'

export const BILI_POLL_MS = 10_000
const READY_LIMIT = 16

export interface BiliView {
  read: BiliReady
  stale: boolean
}

export type BiliSnapshot = BiliView | 'pending' | null

interface BiliEntry {
  ready: BiliReady | null
  read: BiliRead | null
  at: number
  view: BiliView | null
}

interface BiliWatcher {
  listeners: Set<() => void>
  timer: ReturnType<typeof setTimeout> | null
}

const cache = new Map<string, BiliEntry>()
const watchers = new Map<string, BiliWatcher>()
const inflight = new Map<string, Promise<BiliRead | null>>()
let watchingVisibility = false
let generation = 0

function viewOf(sessionId: string): BiliView | null {
  return cache.get(sessionId)?.view ?? null
}

function snapshotOf(sessionId: string): BiliSnapshot {
  const entry = cache.get(sessionId)
  return entry === undefined ? 'pending' : entry.view
}

function sameObservation(previous: BiliReady | null, next: BiliReady): boolean {
  return previous !== null && previous.status.contextGeneration !== null
    && previous.status.contextGeneration === next.status.contextGeneration
    && previous.status.sessionRevision === next.status.sessionRevision
    && previous.version === next.version && previous.commit === next.commit
}

function entryOf(previous: BiliEntry | undefined, read: BiliRead | null, at: number): BiliEntry {
  const ready = read?.state !== 'ready' ? previous?.ready ?? null : previous !== undefined && sameObservation(previous.ready, read) ? previous.ready : read
  if (ready === null) return { ready: null, read, at, view: null }
  const stale = read?.state !== 'ready'
  const view = previous?.view !== undefined && previous.view !== null && previous.view.read === ready && previous.view.stale === stale
    ? previous.view
    : { read: ready, stale }
  return { ready, read, at, view }
}

function prune(): void {
  if (cache.size <= READY_LIMIT) return
  const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at)
  for (const [sessionId] of oldest.slice(0, cache.size - READY_LIMIT)) cache.delete(sessionId)
}

export async function readBili(sessionId: string, force = false): Promise<BiliRead | null> {
  const entry = cache.get(sessionId)
  if (!force && entry !== undefined && Date.now() - entry.at < BILI_POLL_MS) return entry.read
  const pending = inflight.get(sessionId)
  if (pending !== undefined) return pending
  const epoch = generation
  const promise = postRouteQuietly(BILI_ROUTE, { sessionId }, value => biliReadOf(value, sessionId), { label: 'bili' })
    .then((read) => {
      if (epoch !== generation) return read
      cache.set(sessionId, entryOf(cache.get(sessionId), read, Date.now()))
      prune()
      return read
    })
    .finally(() => {
      if (inflight.get(sessionId) === promise) inflight.delete(sessionId)
    })
  inflight.set(sessionId, promise)
  return promise
}

function emit(sessionId: string): void {
  const watcher = watchers.get(sessionId)
  if (watcher === undefined) return
  for (const listener of watcher.listeners) listener()
}

function schedule(sessionId: string): void {
  const watcher = watchers.get(sessionId)
  if (watcher === undefined) return
  if (watcher.timer !== null) clearTimeout(watcher.timer)
  watcher.timer = null
  if (document.visibilityState === 'hidden') return
  watcher.timer = setTimeout(() => { void poll(sessionId, false) }, BILI_POLL_MS)
}

async function poll(sessionId: string, force: boolean): Promise<void> {
  const before = viewOf(sessionId)
  await readBili(sessionId, force)
  if (before !== viewOf(sessionId)) emit(sessionId)
  schedule(sessionId)
}

function onVisibilityChange(): void {
  if (document.visibilityState !== 'visible') return
  for (const sessionId of watchers.keys()) void poll(sessionId, true)
}

export function subscribeBili(sessionId: string, listener: () => void): () => void {
  let watcher = watchers.get(sessionId)
  if (watcher === undefined) {
    watcher = { listeners: new Set(), timer: null }
    watchers.set(sessionId, watcher)
    void poll(sessionId, false)
  }
  watcher.listeners.add(listener)
  if (!watchingVisibility) {
    watchingVisibility = true
    document.addEventListener('visibilitychange', onVisibilityChange)
  }
  return () => {
    const current = watchers.get(sessionId)
    if (current === undefined) return
    current.listeners.delete(listener)
    if (current.listeners.size > 0) return
    if (current.timer !== null) clearTimeout(current.timer)
    watchers.delete(sessionId)
    if (watchers.size > 0) return
    document.removeEventListener('visibilitychange', onVisibilityChange)
    watchingVisibility = false
  }
}

export function useBili(sessionId: string | undefined): BiliSnapshot {
  const key = sessionId === undefined || sessionId === '' ? null : sessionId
  const subscribe = useCallback((listener: () => void) => (key === null ? () => {} : subscribeBili(key, listener)), [key])
  const getSnapshot = useCallback(() => (key === null ? null : snapshotOf(key)), [key])
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

export function resetBili(): void {
  generation += 1
  for (const watcher of watchers.values()) {
    if (watcher.timer !== null) clearTimeout(watcher.timer)
  }
  watchers.clear()
  cache.clear()
  inflight.clear()
  if (!watchingVisibility) return
  document.removeEventListener('visibilitychange', onVisibilityChange)
  watchingVisibility = false
}
