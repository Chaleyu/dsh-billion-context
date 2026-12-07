import { type ReactElement } from 'react'
import type { BiliSentView } from '../../shared/bili'
import type { BiliSnapshot } from '../bili'
import type { Translate } from '../i18n'
import type { ViewKit } from '../viewkit'

export interface BiliLineProps {
  bili: BiliSnapshot
}

const SOURCE_KEYS = {
  usage: 'bili.source.usage',
  estimate: 'bili.source.estimate',
  unavailable: 'bili.source.unavailable',
}

function sentTipOf(t: Translate, fmt: ViewKit['fmt'], sent: BiliSentView | null): string {
  if (sent === null) return ''
  const parts: string[] = []
  if (sent.anchor !== null) parts.push(t('bili.anchor', { kind: sent.anchor.kind, n: fmt(sent.anchor.tokens) }))
  if (sent.categories !== null) parts.push(sent.categories.map(category => category.key + ' ' + fmt(category.tokens)).join(' · '))
  return parts.join('\n')
}

export function makeBiliLine(kit: ViewKit): (props: BiliLineProps) => ReactElement | null {
  const { t, fmt } = kit
  return function BiliLine(props: BiliLineProps): ReactElement | null {
    const bili = props.bili
    if (bili === null) return null
    if (bili === 'pending') {
      return <div className="lc-bili" title={t('bili.tip')}><span className="lc-bili-label">{t('bili.label')}</span><b>—</b></div>
    }
    const status = bili.read.status
    const sent = status.sentView
    const tip = [t('bili.tip'), sentTipOf(t, fmt, sent)].filter(part => part !== '').join('\n')
    return (
      <div className={'lc-bili' + (bili.stale ? ' lc-bili-stale' : '')} title={tip}>
        <span className="lc-bili-label">{t('bili.label')}</span>
        <b>{status.contextTokens === null ? '—' : fmt(status.contextTokens)}</b>
        <span>{' / ' + fmt(status.contextLimit) + ' tokens'}</span>
        <span className="lc-bili-source">{t(SOURCE_KEYS[status.contextTokensSource])}</span>
        {bili.stale ? <span className="lc-bili-badge">{t('bili.stale')}</span> : null}
        {sent !== null && sent.sentTotal !== null ? <span className="lc-bili-meta">{'≈ ' + fmt(sent.sentTotal) + ' ' + t('bili.source.estimate')}</span> : null}
        {status.webUrl === null
          ? null
          : <a href={status.webUrl} target="_blank" rel="noreferrer">{t('bili.open')}</a>}
      </div>
    )
  }
}
