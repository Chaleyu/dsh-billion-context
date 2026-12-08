import { useState, type ReactElement } from 'react'
import type { BiliSnapshot } from '../bili'
import { cacheHitPercent } from '../format'
import { IconData } from '../primitives'
import type { ViewKit } from '../viewkit'

export interface BiliReportProps {
  bili: BiliSnapshot
}

interface Metric {
  label: string
  value: string
  tip?: string
  wide?: boolean
}

function widthOf(pct: number | null): string {
  return `${pct === null ? 0 : Math.min(100, Math.max(0, pct))}%`
}

export function makeBiliReport(kit: ViewKit): (props: BiliReportProps) => ReactElement | null {
  const { t, fmt } = kit
  return function BiliReport(props: BiliReportProps): ReactElement | null {
    const [panelOpen, setPanelOpen] = useState(false)
    const bili = props.bili
    if (bili === null || bili === 'pending') return null
    const status = bili.read.status
    const report = status.report
    const fresh = report.growth !== null || report.protectedMass !== null || report.foldCount !== null ||
      report.switchCount !== null || report.compressCreditTokens !== null || report.compressibleRanges !== null ||
      report.panel !== null
    if (!fresh) return null
    const mass = report.protectedMass
    const hit = cacheHitPercent(status.cachedTokens, status.inputTokens)
    const metrics: Metric[] = []
    if (report.growth !== null) metrics.push({ label: t('bili.report.growth'), value: (report.growth > 0 ? '+' : '') + fmt(report.growth) })
    if (hit !== null) {
      metrics.push({
        label: t('bili.report.hit'),
        value: hit + '%',
        tip: t('bili.report.hitTip', { input: fmt(status.inputTokens), cached: fmt(status.cachedTokens), output: fmt(status.outputTokens), n: fmt(status.requests) }),
      })
    }
    if (report.compressCreditTokens !== null) metrics.push({ label: t('bili.report.credit'), value: fmt(report.compressCreditTokens) })
    if (report.foldCount !== null) metrics.push({ label: t('bili.report.folds'), value: String(report.foldCount) })
    if (report.switchCount !== null) metrics.push({ label: t('bili.report.switches'), value: String(report.switchCount) })
    if (mass !== null && (mass.hardTokens !== null || mass.zoneTokens !== null)) {
      const parts: string[] = []
      if (mass.hardTokens !== null) parts.push(fmt(mass.hardTokens) + ' ' + t('bili.report.hard'))
      if (mass.zoneTokens !== null) parts.push(fmt(mass.zoneTokens) + ' ' + t('bili.report.zone'))
      metrics.push({
        label: t('bili.report.protected'),
        value: parts.join(' · '),
        tip: t('bili.report.protectedTip', { hardCount: mass.hardCount === null ? '—' : String(mass.hardCount), zoneCount: mass.zoneCount === null ? '—' : String(mass.zoneCount) }),
        wide: true,
      })
    }
    const categories = report.categories === null ? null : report.categories.slice(0, 12)
    const carriers = mass === null || mass.topCarriers === null ? null : mass.topCarriers.slice(0, 8)
    const ranges = report.compressibleRanges === null ? null : report.compressibleRanges.slice(0, 10)
    const blocks = status.blocks
    const active = blocks.filter(block => block.active).length
    return (
      <div className={'lc-card lc-bili-card' + (bili.stale ? ' lc-bili-stale' : '')} data-lc-bili-report>
        <div className="lc-card-title">
          <span className="lc-card-title-text">
            <IconData size={14} />
            {t('bili.report.title')}
          </span>
          {report.panel === null ? null : (
            <button
              type="button"
              className={'lc-gran-btn lc-bili-panel-btn' + (panelOpen ? ' lc-gran-on' : '')}
              aria-pressed={panelOpen}
              onClick={() => { setPanelOpen(open => !open) }}
            >{t('bili.report.panel')}</button>
          )}
        </div>
        <div className="lc-bili-grid">
          {metrics.map(entry => (
            <div className={'lc-bili-metric' + (entry.wide === true ? ' lc-bili-wide' : '')} key={entry.label} title={entry.tip}>
              <span>{entry.label}</span>
              <b>{entry.value}</b>
            </div>
          ))}
        </div>
        {categories === null || categories.length === 0 ? null : (
          <div className="lc-bili-cats">
            {categories.map(category => (
              <div className="lc-bili-cat" key={category.key}>
                <span className="lc-bili-cat-key">{category.key}</span>
                <span className="lc-bili-cat-track"><span className="lc-bili-cat-fill" style={{ width: widthOf(category.pct) }} /></span>
                <b>{fmt(category.tokens)}</b>
                {category.pct === null ? null : <span className="lc-bili-cat-pct">{`${category.pct}%`}</span>}
              </div>
            ))}
          </div>
        )}
        {carriers === null || carriers.length === 0 ? null : (
          <div className="lc-bili-group">
            <span className="lc-bili-label">{t('bili.report.carriers')}</span>
            {carriers.map((carrier, index) => (
              <div className="lc-bili-carrier" key={index}>
                <span title={carrier.label}>{carrier.label}</span>
                <b>{fmt(carrier.tokens)}</b>
              </div>
            ))}
          </div>
        )}
        {ranges === null || ranges.length === 0 ? null : (
          <div className="lc-bili-group">
            <span className="lc-bili-label">{t('bili.report.ranges')}</span>
            {ranges.map(range => (
              <div className="lc-bili-range" key={range.startRef + range.endRef}>
                <span>{range.startRef + '–' + range.endRef}</span>
                <span>{t('bili.report.msgs', { n: range.count })}</span>
                <b>{fmt(range.tokens)}</b>
              </div>
            ))}
          </div>
        )}
        {blocks.length === 0 ? null : (
          <div className="lc-bili-group">
            <span className="lc-bili-label">{t('bili.report.blocks') + ' · ' + t('bili.report.active', { n: active })}</span>
            <div className="lc-bili-blocks">
              {blocks.map(block => (
                <span className={'lc-bili-block' + (block.active ? ' lc-bili-block-on' : '')} key={block.id} title={t('bili.report.tierTip', { tier: block.tier })}>{block.id}</span>
              ))}
            </div>
          </div>
        )}
        {panelOpen && report.panel !== null ? <pre className="lc-bili-pre">{report.panel}</pre> : null}
      </div>
    )
  }
}
