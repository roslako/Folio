import { StockIcon } from './Marks'
import { Simple } from './Simple'
import { Plan } from './Plan'
import { Desk } from './Desk'
import { Lab, Anomalies, MonitorStatus } from './Lab'
import React, { useState as state, useEffect, useRef, useMemo } from 'react'
import { createRoot } from 'react-dom/client'
import { icons } from './icons'
import {
  history,
  market,
  holdings,
  defaults,
  underlying,
  defaultLimits,
  sum,
  dates,
  end,
  periods,
  series,
  calculate,
  exposure,
  validAmounts,
} from './engine.ts'
type Model = ReturnType<typeof calculate>
type WindowStats = ReturnType<Model['period']>
type Config = {
  amounts: number[]
  limits: number[]
  enabled: boolean[]
  en: boolean
  dark: boolean
}
const synthetic = history.synthetic === true
const example = synthetic || document.documentElement.hasAttribute('data-case')
const initial: Config = {
  amounts: defaults,
  limits: defaultLimits,
  enabled: [true, true, true],
  en: true,
  dark: false,
}
const cache = 'folio:public:market:1'
function restore(): Config {
  if (example) return { ...initial, en: true }
  try {
    const r = JSON.parse(localStorage.getItem(cache) || 'null')
    if (
      r &&
      validAmounts(r.amounts) &&
      Array.isArray(r.limits) &&
      r.limits.length === 3 &&
      r.limits.every(
        (n: number, i: number) => Number.isFinite(n) && n >= 0.5 && n <= [100, 20, 50][i],
      ) &&
      Array.isArray(r.enabled) &&
      r.enabled.length === 3 &&
      r.enabled.every((v: unknown) => typeof v === 'boolean')
    )
      return {
        amounts:
          r.asOf !== market.asOf &&
          r.units?.length === 7 &&
          r.units.every((v: number) => Number.isFinite(v) && v >= 0)
            ? r.units.map((v: number, i: number) => Math.round(v * holdings[i].close * 100) / 100)
            : r.amounts,
        limits: r.limits,
        enabled: r.enabled,
        en: r.en === true,
        dark: r.dark === true,
      }
  } catch {}
  return initial
}
let english = false
const t = (zh: string, en: string) => (english ? en : zh)
const amount = (v: number, plus = false, dp = 2) =>
  (v < -0.00499 ? '−' : plus && v >= 0.005 ? '+' : '') +
  '$' +
  Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp })
const pct = (v: number, sign = false) =>
  (sign && v >= 0.005 ? '+' : '') + (Math.abs(v) < 0.005 ? 0 : v).toFixed(2) + '%'
const points = (v: number) =>
  (v >= 0.005 ? '+' : '') + (Math.abs(v) < 0.005 ? 0 : v).toFixed(2) + t(' 个百分点', ' pp')
const tone = (v: number) => (v >= 0.005 ? 'up' : v < -0.005 ? 'down' : '')
const date = (n: number, long = false) =>
  new Date(dates[n] + 'T00:00:00Z').toLocaleDateString(english ? 'en-US' : 'zh-CN', {
    month: 'short',
    day: 'numeric',
    year: long ? 'numeric' : undefined,
    timeZone: 'UTC',
  })
const rule = (i: number) =>
  [
    t('NVDA 穿透占比', 'NVDA exposure'),
    t('组合单日跌幅', 'Daily loss'),
    t('距一年内高点回撤', 'Drawdown from high'),
  ][i]
const duration = (n: number) =>
  [
    t('近一周', '1 week'),
    t('近一个月', '1 month'),
    t('近三个月', '3 months'),
    t('近半年', '6 months'),
    t('近一年', '1 year'),
  ][n]
function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {icons[name]?.map(([tag, props], i) => React.createElement(tag, { ...props, key: i }))}
    </svg>
  )
}
function Logo() {
  return (
    <span className="logo">
      <svg width="34" height="34" aria-hidden viewBox="0 0 34 34">
        <path d="M3 8Q3 3 8 3H33L26 11H11V29H3Z" fill="currentColor" />
        <path d="M13 14H26L19 22H13Z" fill="var(--mark)" />
        <path d="M3 24H11L3 32Z" fill="currentColor" />
      </svg>
      Folio
    </span>
  )
}
function Range({ p, set }: { p: number; set: (n: number) => void }) {
  return (
    <div className="options" role="group" aria-label={t('统计区间', 'Time range')}>
      {periods.map((v, i) => (
        <button key={i} aria-pressed={p === i} onClick={() => set(i)} aria-label={duration(i)}>
          {v}
        </button>
      ))}
    </div>
  )
}
function Trend({ w, p, set }: { w: WindowStats; p: number; set: (n: number) => void }) {
  const [hover, at] = state<number | null>(null),
    [comp, toggle] = state(true)
  const ref = useRef<HTMLDivElement>(null),
    [width, resize] = state(620)
  useEffect(() => {
    const obs = new ResizeObserver((entries) =>
      resize(Math.max(120, entries[0].contentRect.width)),
    )
    obs.observe(ref.current!)
    return () => obs.disconnect()
  }, [])
  const data = w.totals,
    last = data.length - 1,
    i = hover == null ? last : Math.min(hover, last)
  const vals = comp ? [...data, ...w.ref] : data
  const hi = Math.max(...vals),
    low = Math.min(...vals),
    span = hi - low || Math.max(1, hi * 0.05)
  const upper = hi + span * 0.1,
    lower = low - span * (hi === low ? 1.1 : 0.1),
    H = 185,
    margin = width < 410 ? 51 : 63
  const x = (n: number) => ((width - margin - 8) * n) / last + 6,
    y = (v: number) => ((upper - v) / (upper - lower)) * (H - 20) + 10
  const line = (a: number[]) =>
    a.map((v, j) => (j ? 'L' : 'M') + x(j).toFixed(2) + ',' + y(v).toFixed(2)).join(' ')
  const dy = data[i] - w.base,
    win = (data[i] / w.base - 1) * 100,
    count = width < 460 ? 3 : 5
  const coordinate = (client: number) =>
    Math.max(
      0,
      Math.min(
        last,
        Math.round(
          ((client - ref.current!.getBoundingClientRect().left - 6) / (width - margin - 8)) *
            last,
        ),
      ),
    )
  function tick(n: number) {
    return Math.abs(n) >= 1000 && span >= 200
      ? '$' + (n / 1000).toFixed(span >= 5000 ? 1 : 2) + 'k'
      : amount(n, false, span > 8 ? 0 : 2)
  }
  return (
    <section className="hero">
      <div className="row between">
        <span className="dim">
          {hover == null ? t('组合市值', 'Portfolio value') : date(w.start + i, true)} · USD
        </span>
        <Range
          p={p}
          set={(n) => {
            at(null)
            set(n)
          }}
        />
      </div>
      <div className="value">
        {amount(data[i]).split('.')[0]}
        <span>.{amount(data[i]).split('.')[1]}</span>
      </div>
      <div className="row gains">
        <span className={dy >= 0 ? 'mint' : 'coral'}>
          <Icon name={dy >= 0 ? 'TrendingUp' : 'TrendingDown'} size={16} />
          {pct(win, true)}
        </span>
        <b>{amount(dy, true)}</b>
        <span className="dim">
          {hover == null ? duration(p) : t('区间起点至此', 'Since start')}
        </span>
      </div>
      <div
        className="graph"
        ref={ref}
        role="slider"
        tabIndex={0}
        aria-label={t('假设持仓市值，左右键查看', 'Model values, use arrow keys')}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={i}
        aria-valuetext={date(i + w.start, true) + ', ' + amount(data[i])}
        onKeyDown={(ev) => {
          if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
            ev.preventDefault()
            at(Math.max(0, Math.min(last, i + (ev.key === 'ArrowLeft' ? -1 : 1))))
          }
          if (ev.key === 'Escape') at(null)
        }}
        onBlur={() => at(null)}
        onPointerDown={(e) => at(coordinate(e.clientX))}
        onPointerMove={(e) => at(coordinate(e.clientX))}
        onPointerLeave={() => at(null)}
        onPointerUp={(e) => {
          if (e.pointerType !== 'mouse') at(null)
        }}
      >
        <svg width="100%" height={H + 26} aria-hidden>
          <defs>
            <linearGradient id="wash" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#98c594" stopOpacity=".31" />
              <stop offset="100%" stopColor="#98c594" stopOpacity=".005" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3].map((j) => {
            const n = hi - ((hi - low || span) * j) / 3
            return (
              <g key={j}>
                <path
                  d={'M6 ' + y(n) + 'H' + x(last)}
                  stroke="#bcc3b5"
                  strokeOpacity=".24"
                  strokeDasharray="3 4"
                />
                <text x={width - 1} y={y(n) + 4} textAnchor="end">
                  {tick(n)}
                </text>
              </g>
            )
          })}
          <path d={line(data) + ' L' + x(last) + ',' + H + ' L6,' + H + ' Z'} fill="url(#wash)" />
          {comp && (
            <path
              d={line(w.ref)}
              fill="none"
              stroke="#edc387"
              strokeWidth="1.8"
              strokeDasharray="5 5"
              strokeLinecap="round"
            />
          )}
          <path
            d={line(data)}
            stroke="#a7d8a4"
            strokeLinejoin="round"
            strokeLinecap="round"
            strokeWidth="2.6"
            fill="none"
          />
          {hover !== null && (
            <line
              x1={x(i)}
              y1={4}
              x2={x(i)}
              y2={H}
              stroke="#fff"
              strokeOpacity=".46"
              strokeDasharray="3 3"
            />
          )}
          {comp && hover !== null && <circle cx={x(i)} cy={y(w.ref[i])} r="4" fill="#edc387" />}
          <circle cx={x(i)} cy={y(data[i])} r="9" fill="#a7d8a4" opacity=".18" />
          <circle
            cx={x(i)}
            cy={y(data[i])}
            r="4.5"
            fill="#a7d8a4"
            stroke="#232922"
            strokeWidth="1.7"
          />
          {Array.from({ length: count }, (_, j) => {
            const k = Math.round((j * last) / (count - 1))
            return (
              <text
                key={j}
                y={H + 19}
                x={x(k)}
                textAnchor={j === 0 ? 'start' : j === count - 1 ? 'end' : 'middle'}
              >
                {date(k + w.start)}
              </text>
            )
          })}
        </svg>
      </div>
      <div className="row graph-key">
        <span>
          <i />
          {t('我的组合', 'Portfolio')} <strong>{pct(win, true)}</strong>
        </span>
        <button
          aria-pressed={comp}
          onClick={() => toggle(!comp)}
          aria-label={t('切换SPY 对比', 'Toggle SPY ETF')}
        >
          <i /> SPY{' '}
          {comp ? (
            <strong>{pct((w.ref[i] / w.base - 1) * 100, true)}</strong>
          ) : (
            <Icon name="EyeOff" size={14} />
          )}
        </button>
      </div>
    </section>
  )
}
function Mix({ a, open }: { a: number[]; open: () => void }) {
  const total = sum(a),
    ranked = holdings
      .map((h, i) => ({ ...h, v: a[i] }))
      .filter((h) => h.v > 0)
      .sort((x, y) => y.v - x.v)
  let start = 0
  return (
    <section className="panel mix">
      <div className="row between">
        <h2>{t('资产分布', 'Allocation')}</h2>
        <button className="link" onClick={open}>
          {t('穿透分析', 'Look through')}
        </button>
      </div>
      <div className="mix-body">
        <div className="ring">
          <svg viewBox="0 0 180 180" aria-hidden>
            {ranked.map((h) => {
              const len = (h.v / total) * 100,
                gap = ranked.length === 1 ? 0 : Math.min(0.55, len * 0.18),
                d = start
              start += len
              return (
                <circle
                  key={h.ticker}
                  cx="90"
                  cy="90"
                  r="76"
                  pathLength="100"
                  strokeDasharray={len - gap + ' ' + (100 - len + gap)}
                  strokeDashoffset={-d}
                  transform="rotate(-90 90 90)"
                  strokeWidth="21"
                  stroke={h.color}
                  fill="none"
                />
              )
            })}
          </svg>
          <div>
            <b>{ranked.length}</b>
            <span>{t('项持仓', 'Holdings')}</span>
          </div>
        </div>
        <div className="legend">
          {ranked.map((h) => (
            <div key={h.ticker}>
              <i style={{ background: h.color }} />
              {h.ticker}
              <b>{((h.v / total) * 100).toFixed(1)}%</b>
            </div>
          ))}
        </div>
      </div>
      <div className="split">
        <div>
          {[t('基金', 'ETFs'), t('个股', 'Stocks'), t('现金', 'Cash')].map((label, i) => (
            <span key={i}>
              {label}
              <strong>
                {pct(([sum(a.slice(0, 2)), sum(a.slice(2, 6)), a[6]][i] / total) * 100)}
              </strong>
            </span>
          ))}
        </div>
      </div>
    </section>
  )
}
function Spark({ i }: { i: number }) {
  const r = series[i].slice(-22),
    max = Math.max(...r),
    min = Math.min(...r)
  return (
    <svg
      width="90"
      height="32"
      viewBox="0 0 90 32"
      role="img"
      aria-label={pct((r[21] / r[0] - 1) * 100, true)}
    >
      <polyline
        points={r
          .map((v, n) =>
            [2 + (86 * n) / 21, max === min ? 16 : 28 - (24 * (v - min)) / (max - min)].join(','),
          )
          .join(' ')}
        stroke={max === min ? 'var(--muted)' : r[21] < r[0] ? 'var(--bad)' : 'var(--good)'}
        strokeWidth="1.85"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
function Holdings({
  a,
  m,
  edit,
  full = false,
}: {
  a: number[]
  m: Model
  edit: (i: number) => void
  full?: boolean
}) {
  const [sort, sortBy] = state(1),
    [dir, setDir] = state(-1)
  const data = holdings
    .map((h, i) => ({ ...h, i, profit: a[i] - m.days[end - 1][i] }))
    .filter((h) => full || a[h.i] > 0)
  const keys = (h: (typeof data)[number]) => [h.ticker, a[h.i], a[h.i], h.day, h.profit]
  data.sort(
    (x, y) =>
      dir *
      (sort === 0
        ? x.ticker.localeCompare(y.ticker)
        : Number(keys(x)[sort]) - Number(keys(y)[sort])),
  )
  return (
    <section className="panel book">
      <div className="row between">
        <h2>{t('我的持仓', 'Holdings')}</h2>
        <button className="link" onClick={() => edit(-1)}>
          {t('编辑金额', 'Edit values')}
        </button>
      </div>
      <div className="bookrow headers">
        {[
          t('资产', 'Asset'),
          t('市值', 'Value'),
          t('占比', 'Weight'),
          t('日涨跌', 'Day %'),
          t('日盈亏', 'Day P&L'),
        ].map((s, j) => (
          <button
            key={j}
            className={'col' + j}
            onClick={() => {
              sortBy(j)
              setDir(sort === j ? -dir : -1)
            }}
          >
            {s}
            {sort === j && <span>{dir === 1 ? ' ▴' : ' ▾'}</span>}
          </button>
        ))}
        <span className="spark">{t('22 日走势', '22 days')}</span>
      </div>
      {data.map(({ i, ticker, color, name, day, profit }) => (
        <button
          key={ticker}
          className="bookrow item"
          onClick={() => edit(i)}
          aria-label={t('编辑 ', 'Edit ') + ticker}
        >
          <span className="instrument">
            <StockIcon ticker={ticker} />
            <span>
              <b>{ticker}</b>
              <small>
                {i === 6
                  ? t('现金', 'Cash')
                  : amount(holdings[i].close) + ' ' + t('收盘', 'close')}
              </small>
            </span>
          </span>
          <b className="col1">{amount(a[i])}</b>
          <span className="col2">{pct((a[i] / m.total) * 100)}</span>
          <span className={'col3 ' + tone(day)}>{pct(day, true)}</span>
          <span className={'col4 ' + tone(profit)}>{amount(profit, true)}</span>
          <span className="spark">
            <Spark i={i} />
          </span>
        </button>
      ))}
    </section>
  )
}
type Props = { cfg: Config; m: Model }
function Monitor({ m, cfg, go }: { go: (n: number) => void } & Props) {
  const e = exposure(cfg.amounts)
  return (
    <div className="stack">
      <section className="panel monitor">
        <div className="row between">
          <h2>{t('风险监控', 'Risk monitor')}</h2>
          <button className="link" onClick={() => go(3)}>
            {t('设置提醒', 'Edit rules')}
          </button>
        </div>
        {cfg.limits.map((limit, j) => {
          const on = m.active[end][j],
            n = m.risks[end][j]
          return (
            <div key={j} className="meter">
              <div className="row between">
                <span>{rule(j)}</span>
                <b className={on ? 'amber' : ''}>{pct(Math.max(0, n))}</b>
              </div>
              <div className="track">
                <i
                  style={{
                    width: Math.min(100, (Math.max(n, 0) / limit) * 100) + '%',
                    background: !cfg.enabled[j]
                      ? 'var(--muted)'
                      : on
                        ? 'var(--orange)'
                        : 'var(--accent)',
                  }}
                />
              </div>
              <small>
                {!cfg.enabled[j]
                  ? t('已关闭', 'Off')
                  : t('提醒线 ', 'Threshold ') +
                    limit +
                    '%' +
                    (on ? t(' · 已触发', ' · Triggered') : '')}
              </small>
            </div>
          )
        })}
      </section>
      <section className="panel mini-detail">
        <div className="row">
          <span className="noticeicon">
            <Icon name="Layers" />
          </span>
          <h2>{t('隐含持仓', 'Inside your ETFs')}</h2>
        </div>
        <p>
          {t('直接持有的 NVDA 占组合的 ', 'Direct NVDA accounts for ')}
          <strong>{pct((e.direct / m.total) * 100)}</strong>
          {t('，QQQM 与 SMH 另外贡献 ', ' of the portfolio. QQQM and SMH add ')}
          <strong>{pct(((e.q + e.s) / m.total) * 100)}</strong>
          {t('。', '.')}
        </p>
        <button className="link" onClick={() => go(1)}>
          {t('查看持仓来源', 'Explore exposures')}
        </button>
      </section>
    </div>
  )
}
function ExposureView({ cfg, m }: { cfg: Config; m: Model }) {
  const [idx, select] = state(0),
    a = cfg.amounts,
    e = exposure(a, idx)
  const sources = [e.direct, e.q, e.s],
    colors = ['#45634a', '#91ad87', '#cc9857']
  return (
    <section className="panel">
      <div className="row between">
        <h2>{t('持仓穿透', 'Look-through exposure')}</h2>
        <select
          aria-label={t('选择公司', 'Company')}
          value={idx}
          onChange={(ev) => select(+ev.target.value)}
        >
          {underlying.map((c, i) => (
            <option key={i} value={i}>
              {c.ticker}
              {c.name ? ' · ' + c.name : ''}
            </option>
          ))}
        </select>
      </div>
      <div className="row highlight">
        <strong>{pct(e.weight)}</strong>
        <span>
          {amount(e.value)} / {amount(m.total)}
        </span>
      </div>
      <div className="stacked">
        {sources.map((v, i) => (
          <i key={i} style={{ background: colors[i], width: (v / m.total) * 100 + '%' }} />
        ))}
      </div>
      {sources.map((v, i) => (
        <div className="detailrow" key={i}>
          <span>
            <i className="dot" style={{ background: colors[i] }} />
            {i === 0
              ? t('直接持有', 'Direct')
              : holdings[i - 1].ticker +
                (e.weights[i - 1]
                  ? ' × ' + e.weights[i - 1] + '%'
                  : t(' · 未列出', ' · Unlisted'))}
          </span>
          <b>{amount(v)}</b>
          <span>{pct((v / m.total) * 100)}</span>
        </div>
      ))}
      <p className="hint">
        {t(
          '按两只基金各自最新的前 25 项持仓估算。未列出项不计入，结果可能偏低。权重经四舍五入。Alphabet 合并 GOOG 和 GOOGL。',
          'Estimates use each fund’s top 25 holdings. Weights are rounded. Unlisted positions are excluded, so exposure may be understated. GOOG and GOOGL are combined.',
        )}
      </p>
    </section>
  )
}
function Stress({ m, cfg }: Props) {
  const [idx, select] = state(0),
    [shock, change] = state(-10)
  const c = exposure(cfg.amounts, idx),
    effect = (c.value * shock) / 100
  return (
    <section className="panel">
      <div className="row between">
        <h2>{t('情景模拟', 'Scenario lab')}</h2>
        <select
          aria-label={t('模拟标的', 'Scenario ticker')}
          value={idx}
          onChange={(e) => select(+e.target.value)}
        >
          {underlying.map((v, i) => (
            <option key={i} value={i}>
              {v.ticker}
            </option>
          ))}
        </select>
      </div>
      <label className="row between slideTitle" htmlFor="shock">
        {c.ticker} {t('假设涨跌', 'price shock')}
        <b>
          {shock > 0 ? '+' : ''}
          {shock}%
        </b>
      </label>
      <input
        type="range"
        min="-50"
        max="50"
        step="1"
        id="shock"
        value={shock}
        onChange={(e) => change(+e.target.value)}
      />
      <div className="row between muted">
        <span>−50%</span>
        <span>0%</span>
        <span>+50%</span>
      </div>
      <div className="group">
        <span>{t('组合市值变化', 'Portfolio impact')}</span>
        <b className={tone(effect)}>
          {amount(effect, true)} · {pct((effect / m.total) * 100, true)}
        </b>
      </div>
      <div className="group">
        <span>{t('情景下市值', 'Scenario value')}</span>
        <b>{amount(m.total + effect)}</b>
      </div>
      <p className="hint">
        {t(
          '计入直接与 ETF 间接持仓，假设其他资产价格不变。',
          'Includes direct and ETF exposure, holding all other prices constant.',
        )}
      </p>
    </section>
  )
}
function Attribution({ w }: { w: WindowStats }) {
  const list = w.parts.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v)
  const max = Math.max(0.000001, ...list.map((r) => Math.abs(r.v)))
  return (
    <section className="panel attribution">
      <div className="row between">
        <h2>{t('收益归因', 'Return attribution')}</h2>
        <span className="muted">
          {date(w.start)} – {date(end)}
        </span>
      </div>
      <p className="hint">
        {t(
          '每项持仓对组合损益的贡献，按直接持仓计算。',
          'P&L by holding, with each ETF counted once.',
        )}
      </p>
      {list.map(({ v, i }) => (
        <div className="contribution" key={i}>
          <b>{holdings[i].ticker}</b>
          <div className="ruler">
            <span
              style={{
                background: v >= 0 ? 'var(--good)' : 'var(--bad)',
                width: (Math.abs(v) / max) * 50 + '%',
                [v >= 0 ? 'left' : 'right']: '50%',
              }}
            />
          </div>
          <span className={tone(v)}>{amount(v, true)}</span>
        </div>
      ))}
      <div className="group">
        <b>{t('合计', 'Total')}</b>
        <b className={tone(w.delta)}>{amount(w.delta, true)}</b>
      </div>
    </section>
  )
}
function Compare({ w }: { w: WindowStats }) {
  return (
    <section className="panel compare">
      <h2>{t('与基准对比', 'Against the benchmark')}</h2>
      {[
        t('组合收益率', 'Portfolio return'),
        t('SPY', 'SPY ETF'),
        t('收益率之差', 'Return gap'),
        t('区间最大回撤', 'Maximum drawdown'),
      ].map((s, j) => (
        <div className="group" key={j}>
          <span>{s}</span>
          <b>
            {[pct(w.gain, true), pct(w.yard, true), points(w.gain - w.yard), pct(w.drawdown)][j]}
          </b>
        </div>
      ))}
      <p className="hint">
        {t(
          '基准从相同期初市值起算。回撤为区间内从高点到后续低点的最大跌幅。',
          'The benchmark starts at the same value. Drawdown measures the largest peak-to-trough loss in this period.',
        )}
      </p>
    </section>
  )
}
function Alerts({ cfg, m, update }: { update: (x: Partial<Config>) => void } & Props) {
  const [all, expand] = state(false)
  const on = cfg.enabled
  return (
    <div className="grid">
      <section className="panel">
        <div className="row between">
          <h2>{t('监控规则', 'Monitor rules')}</h2>
          <span className="pill">
            {t('已触发 ', 'Active ')}
            {m.n} / {on.filter(Boolean).length}
          </span>
        </div>
        <p className="hint">
          {t(
            '指标达到或超过提醒线时触发。调整后自动重算，这些阈值只在应用内提示。',
            'Rules trigger at or above the threshold. Changes replay immediately. In-app simulation only.',
          )}
        </p>
        {on.map((v, i) => {
          const active = m.active[end][i],
            n = m.risks[end][i],
            max = [100, 20, 50][i]
          return (
            <section className="rule" key={i}>
              <div className="row between">
                <label htmlFor={'limit' + i}>{rule(i)}</label>
                <button
                  className="switch"
                  role="switch"
                  aria-label={rule(i)}
                  aria-checked={v}
                  onClick={() => update({ enabled: on.map((x, k) => (k === i ? !x : x)) })}
                >
                  <i />
                </button>
              </div>
              <div className="row between">
                <span className={active ? 'amber' : 'muted'}>
                  {t('当前 ', 'Now ')}
                  {pct(Math.max(n, 0))}
                  {active ? t(' · 已触发', ' · Triggered') : ''}
                </span>
                <b>
                  {t('提醒线 ', 'Limit ')}
                  {cfg.limits[i]}%
                </b>
              </div>
              <input
                type="range"
                id={'limit' + i}
                min=".5"
                max={max}
                step=".5"
                disabled={!v}
                value={cfg.limits[i]}
                onChange={(e) =>
                  update({ limits: cfg.limits.map((l, j) => (i === j ? +e.target.value : l)) })
                }
              />
            </section>
          )
        })}
        <button
          className="subtle"
          onClick={() => update({ enabled: initial.enabled, limits: defaultLimits })}
        >
          <Icon name="RotateCcw" size={15} />
          {t('恢复默认规则', 'Restore default rules')}
        </button>
      </section>
      <section className="panel">
        <div className="row between">
          <h2>{t('近一年提醒回放', 'One-year replay')}</h2>
          <small>
            {m.events.length} {t('次', 'events')}
          </small>
        </div>
        <p className="hint">
          {t(
            '只回放日跌幅和回撤，连续超限只记一次。NVDA 只有当前权重，不回填过去。',
            'Replays daily loss and drawdown once per breach. Current ETF weights are not applied to historical NVDA alerts.',
          )}
        </p>
        {m.events.length === 0 ? (
          <div className="blank">
            {t('当前规则下没有触发记录', 'No triggers for these rules')}
          </div>
        ) : (
          m.events.slice(0, all ? undefined : 6).map(({ j, d, value }) => (
            <div className="event" key={d + '-' + j}>
              <span className="noticeicon">
                <Icon name={['Layers', 'TrendingDown', 'Activity'][j]} />
              </span>
              <div>
                <b>{rule(j)}</b>
                <small>
                  {date(d, true)} · {t('提醒线 ', 'Limit ')}
                  {cfg.limits[j]}%
                </small>
              </div>
              <b>{pct(value)}</b>
            </div>
          ))
        )}
        {m.events.length > 6 && (
          <button className="link" onClick={() => expand(!all)}>
            {all ? t('收起', 'Show fewer') : t('查看全部', 'Show all')}
          </button>
        )}
      </section>
    </div>
  )
}
function Reports({ cfg, m }: Props) {
  const [p, set] = state(0),
    w = m.period(p),
    e = exposure(cfg.amounts)
  const driver = w.parts.reduce(
    (best, n, i) => (Math.abs(n) > Math.abs(w.parts[best]) ? i : best),
    0,
  )
  const title = p ? t('月度回顾', 'Monthly review') : t('每周回顾', 'Weekly review')
  const span = date(w.start, true) + ' – ' + date(end, true)
  const active =
    cfg.enabled.flatMap((v, j) => (m.active[end][j] ? [rule(j)] : [])).join(' · ') ||
    t('无', 'None')
  const count = m.events.filter((evt) => evt.d > w.start).length
  const summary =
    t('组合变动 ', 'Portfolio change ') +
    amount(w.delta, true) +
    t('，收益率与 SPY 相差 ', ' with a gap vs SPY ETF of ') +
    points(w.gain - w.yard) +
    t('。', '.') +
    (Math.abs(w.parts[driver]) < 0.005
      ? ''
      : t(' 影响最大的是 ', ' Largest contribution by magnitude came from ') +
        holdings[driver].ticker +
        ' (' +
        amount(w.parts[driver], true) +
        ').')
  const lines = [
    [t('期初市值', 'Opening value'), amount(w.base)],
    [t('期末市值', 'Closing value'), amount(m.total)],
    [t('收益率', 'Return'), pct(w.gain, true)],
    [t('SPY 收益率', 'SPY ETF'), pct(w.yard, true)],
    [t('最大回撤', 'Maximum drawdown'), pct(w.drawdown)],
    [rule(0), pct(e.weight)],
    [t('期间跌幅及回撤提醒', 'Loss and drawdown alerts'), String(count)],
    [t('当前触发规则', 'Active rules'), active],
  ]
  function download() {
    const text = [
      'Folio · ' + title,
      span +
        ' · USD · ' +
        (synthetic ? t('模拟数据', 'Synthetic data') : t('假设组合', 'Model portfolio')),
      summary,
      '',
      ...lines.map((r) => r.join('    ')),
      '',
      t('收益归因', 'Attribution'),
      ...w.parts.map((v, i) => holdings[i].ticker + '    ' + amount(v, true)),
      '',
      t(
        '按历史收盘价和固定份额估算，不代表实盘业绩。未计股息、税费与汇率。',
        'Hypothetical fixed units at historical closes. Excludes dividends, fees, taxes and FX.',
      ),
      sourceText(),
    ].join('\n')
    const uri = URL.createObjectURL(
      new Blob(['\uFEFF', text], { type: 'text/plain;charset=utf-8' }),
    )
    const link = document.createElement('a')
    link.download = 'Folio-' + (p ? 'month' : 'week') + '-' + dates[end] + '.txt'
    link.href = uri
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(uri), 5000)
  }
  return (
    <>
      <div className="bar row between no-print">
        <div className="options">
          {[t('周报', 'Weekly'), t('月报', 'Monthly')].map((n, i) => (
            <button key={i} aria-pressed={p === i} onClick={() => set(i)}>
              {n}
            </button>
          ))}
        </div>
        <div className="row">
          <button className="soft" onClick={download}>
            <Icon name="Download" size={16} />
            {t('下载文本', 'Save text')}
          </button>
          <button className="soft" onClick={() => window.print()}>
            <Icon name="Printer" size={16} />
            {t('打印 / PDF', 'Print / PDF')}
          </button>
        </div>
      </div>
      <div className="grid equal">
        <section className="panel report">
          <h2>Folio · {title}</h2>
          <p className="hint">
            {span} · USD ·{' '}
            {synthetic ? t('模拟数据', 'Synthetic data') : t('假设组合', 'Model portfolio')}
          </p>
          <p className="lead">{summary}</p>
          <small>{sourceText()}</small>
          {lines.map(([label, val]) => (
            <div key={label} className="group">
              <span>{label}</span>
              <b>{val}</b>
            </div>
          ))}
        </section>
        <Attribution w={w} />
      </div>
    </>
  )
}
function Dialog({
  cfg,
  focus,
  close,
  save,
}: {
  cfg: Config
  focus: number
  close: () => void
  save: (v: number[]) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [draft, write] = state(cfg.amounts.map(String)),
    nums = draft.map((v) => (v === '' ? 0 : Number(v))),
    valid = validAmounts(nums)
  const n = exposure(nums),
    before = exposure(cfg.amounts)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    document.body.style.overflow = 'hidden'
    const target = dialog.querySelectorAll('input')[Math.max(0, focus)]
    if (target) {
      target.focus()
      target.select()
    }
    return () => {
      document.body.style.overflow = ''
      dialog.close()
    }
  }, [])
  const alert = valid && cfg.enabled[0] && n.weight >= cfg.limits[0] - 1e-9
  return (
    <dialog
      className="panel"
      ref={ref}
      onCancel={close}
      aria-labelledby="editor-title"
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (valid) save(nums)
        }}
      >
        <div className="row between">
          <h2 id="editor-title">{t('调整假设持仓', 'Edit model portfolio')}</h2>
          <button type="button" className="icon" aria-label={t('关闭', 'Close')} onClick={close}>
            <Icon name="X" />
          </button>
        </div>
        <p className="hint">
          {t(
            '填写期末市值（美元）。更新行情时按已保存的份额重新估值。历史曲线假设期间未交易。',
            'Enter closing values in USD. A data refresh revalues saved units. The chart assumes no trades during the period.',
          )}
        </p>
        <div className="inputs">
          {draft.map((s, i) => (
            <label key={i} className="row between">
              <span>
                <i className="dot" style={{ background: holdings[i].color }} />
                {holdings[i].ticker}
              </span>
              <input
                aria-label={holdings[i].ticker + ' USD'}
                type="number"
                inputMode="decimal"
                step=".01"
                min="0"
                max="1000000"
                placeholder="0"
                value={s}
                onChange={(e) => write(draft.map((z, k) => (k === i ? e.target.value : z)))}
              />
            </label>
          ))}
        </div>
        <div className="preview" aria-live="polite">
          {valid ? (
            <>
              <div className="row between">
                <span>{t('组合市值', 'Total value')}</span>
                <b>{amount(sum(nums))}</b>
              </div>
              <div className="row between">
                <span>{rule(0)}</span>
                <b className={alert ? 'amber' : ''}>
                  {pct(before.weight)} → {pct(n.weight)}
                </b>
              </div>
              <small>
                {!cfg.enabled[0]
                  ? t('集中度提醒已关闭', 'Concentration alert off')
                  : t('提醒线 ', 'Threshold ') +
                    cfg.limits[0] +
                    '% · ' +
                    (alert ? t('已触发', 'Triggered') : t('未触发', 'Below threshold'))}
              </small>
            </>
          ) : (
            <span role="alert">
              {t(
                '每项 0 到 1,000,000 美元，最多两位小数，总额需大于零。',
                'Use $0–$1,000,000 per holding, up to two decimals and a positive total.',
              )}
            </span>
          )}
        </div>
        <div className="row between actions">
          <button type="button" className="link" onClick={() => write(defaults.map(String))}>
            {t('恢复示例', 'Load sample')}
          </button>
          <div className="row">
            <button type="button" className="soft" onClick={close}>
              {t('取消', 'Cancel')}
            </button>
            <button type="submit" className="primary" disabled={!valid}>
              {t('应用', 'Apply')}
            </button>
          </div>
        </div>
      </form>
    </dialog>
  )
}
function sourceText() {
  if (synthetic) return t('模拟行情', 'Synthetic data')
  return (
    'Nasdaq ' +
    market.asOf +
    '  ·  QQQM ' +
    market.funds.QQQM.asOf +
    '  ·  SMH ' +
    market.funds.SMH.asOf
  )
}
function DataStatus() {
  const stale = !example && Date.now() - Date.parse(market.asOf) > 5 * 86400000
  if (synthetic) return null
  return (
    <details className="market">
      <summary>
        <span>
          <Icon name="History" size={16} />
          {t('数据来源与更新', 'Data & refresh')}
        </span>
        <small>
          {stale
            ? t('请更新收盘价', 'Refresh due')
            : t('历史收盘价 · 非实时', 'Daily closes · Not live')}
        </small>
      </summary>
      <div className="fresh-row">
        <b>Nasdaq</b>
        <span>
          {market.asOf} · {history.dates.length} {t('个共同交易日', 'matched sessions')}
        </span>
      </div>
      <div className="quotes">
        {[...holdings.slice(0, 6).map((h) => h.ticker), 'SPY'].map((x) => (
          <a
            target="_blank"
            rel="noreferrer"
            key={x}
            href={
              'https://www.nasdaq.com/market-activity/' +
              (['QQQM', 'SMH', 'SPY'].includes(x) ? 'etf' : 'stocks') +
              '/' +
              x.toLowerCase() +
              '/historical'
            }
          >
            {x} <b>{amount(market.closes[x][end])}</b>
          </a>
        ))}
      </div>
      {['QQQM', 'SMH'].map((k) => {
        const f = market.funds[k]
        return (
          <div className="fresh-row" key={k}>
            <a
              target="_blank"
              rel="noreferrer"
              href={'https://stockanalysis.com/etf/' + k.toLowerCase() + '/holdings/'}
            >
              Stock Analysis · {k}
            </a>
            <span>
              {f.asOf} · {t('前', 'Top ')}
              {Object.keys(f.positions).length}
              {t(' 项', '')} · NVDA {pct(f.positions.NVDA)}
            </span>
          </div>
        )
      })}
      <p className="hint">
        {example
          ? t('案例采用冻结的市场快照。', 'This case uses a fixed market snapshot.')
          : t(
              '双击 Folio 文件夹里的「更新行情.command」重新下载。若下载或校验失败，请以上次成功日期为准。',
              'Double-click 更新行情.command in the Folio folder to refresh. Failed checks leave the last verified data in place.',
            )}
      </p>
    </details>
  )
}
function Ranking({ a }: { a: number[] }) {
  const [more, expand] = state(false)
  const rows = underlying
    .map((_, i) => exposure(a, i))
    .filter((x) => x.value > 0)
    .sort((l, r) => r.weight - l.weight)
  const total = sum(a)
  return (
    <section className="panel ranking">
      <div className="row between">
        <h2>{t('合并后的公司持仓', 'Combined company exposure')}</h2>
        <small>
          {t('已识别 ', 'Identified ')}
          {rows.length} {t('家公司', 'companies')}
        </small>
      </div>
      <p className="hint">
        {t(
          '直接持股加上两只 ETF 前 25 项持仓的已知部分。未显示现金或未披露的其他成分。',
          'Direct holdings plus each ETF’s top 25 positions. Cash and unlisted components are excluded.',
        )}
      </p>
      <div className="issuer heading">
        <span>{t('公司', 'Issuer')}</span>
        <span>{t('直接', 'Direct')}</span>
        <span>{t('通过 ETF', 'Via ETFs')}</span>
        <span>{t('合计', 'Total')}</span>
      </div>
      {rows.slice(0, more ? undefined : 6).map((r) => (
        <div className="issuer" key={r.ticker}>
          <b>{r.ticker}</b>
          <span>{pct((r.direct / total) * 100)}</span>
          <span>{pct(((r.q + r.s) / total) * 100)}</span>
          <b>{pct(r.weight)}</b>
        </div>
      ))}
      {rows.length > 6 && (
        <button className="link" onClick={() => expand(!more)}>
          {more ? t('收起', 'Show less') : t('查看全部', 'Show all')}
        </button>
      )}
    </section>
  )
}
const personalHost =
  location.hostname === '127.0.0.1' && location.protocol === 'http:' && !example
function App() {
  const [cfg, save] = state<Config>(restore),
    [page, setPage] = state(
      (example && !synthetic) || location.hash === '#paper'
        ? 6
        : (!example && location.hash === '#plan') ||
            (personalHost && location.hash !== '#research')
          ? 7
          : 0,
    ),
    [deskTab, setDeskTab] = state(0),
    [p, set] = state(2),
    [modal, edit] = state<number | null>(null),
    [memory, temporary] = state(false)
  english = cfg.en
  function update(x: Partial<Config>) {
    save((c) => ({ ...c, ...x }))
  }
  const m = useMemo(
    () => calculate(cfg.amounts, cfg.limits, cfg.enabled),
    [cfg.amounts, cfg.limits, cfg.enabled],
  )
  useEffect(() => {
    document.documentElement.dataset.theme = cfg.dark ? 'dark' : 'light'
    document
      .querySelector('meta[name=theme-color]')
      ?.setAttribute(
        'content',
        getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
      )
    document.documentElement.lang = cfg.en ? 'en' : 'zh-CN'
    document.title = 'Folio · ' + t('投资组合', 'Portfolio')
    if (example) return
    try {
      localStorage.setItem(
        cache,
        JSON.stringify({
          ...cfg,
          asOf: market.asOf,
          units: cfg.amounts.map((v, i) => v / holdings[i].close),
        }),
      )
      temporary(false)
    } catch {
      temporary(true)
    }
  }, [cfg])
  function go(j: number, tab = 0) {
    if (!example) {
      try {
        window.history.replaceState(
          null,
          '',
          j === 7 ? '#plan' : personalHost ? '#research' : '#',
        )
      } catch {}
    }
    if (j === 6) setDeskTab(tab)
    setPage(j)
    window.scrollTo(0, 0)
  }
  if (page === 7 && personalHost)
    return (
      <Simple
        dark={cfg.dark}
        toggleTheme={() => update({ dark: !cfg.dark })}
        logo={<Logo />}
        research={() => go(0)}
      />
    )
  const count = m.n + history.anomalies.filter((x) => x.day === market.asOf).length
  const items = [
    t('总览', 'Overview'),
    t('持仓', 'Holdings'),
    t('分析', 'Analytics'),
    t('提醒', 'Alerts'),
    t('报告', 'Reports'),
    t('回测', 'Backtest'),
    t('模拟', 'Paper'),
    t('计划', 'Plan'),
  ]
  const title = [
    t('投资组合', 'Portfolio overview'),
    t('持仓明细', 'Portfolio holdings'),
    t('组合分析', 'Performance analytics'),
    t('风险提醒', 'Risk alerts'),
    t('投资报告', 'Portfolio reports'),
    t('策略回测', 'Strategy backtest'),
    t('模拟与复盘', 'Trading lab'),
    t('投资助手', 'Investment plan'),
  ][page]
  const w = m.period(p)
  return (
    <>
      <header>
        <div className="wrap toolbar">
          <button
            className="logoButton"
            aria-label="Folio"
            onClick={() => go(personalHost ? 7 : 0)}
          >
            <Logo />
          </button>
          <nav aria-label={t('主导航', 'Navigation')}>
            {(example ? [0, 1, 2, 5, 3, 4, 6] : [0, 1, 2, 5, 3, 4, 6, 7]).map((j) => (
              <button
                key={j}
                aria-current={page === j ? 'page' : undefined}
                onClick={() => go(j)}
              >
                <Icon
                  name={
                    [
                      'LayoutDashboard',
                      'BriefcaseBusiness',
                      'ChartNoAxesCombined',
                      'Bell',
                      'FileText',
                      'Activity',
                      'Wallet',
                      'CalendarDays',
                    ][j]
                  }
                />
                {items[j]}
                {j === 3 && count > 0 && <span className="count">{count}</span>}
              </button>
            ))}
          </nav>
          <div className="row tools">
            <button className="locale" onClick={() => update({ en: !cfg.en })}>
              <Icon name="Languages" size={17} />
              {t('EN', '中文')}
            </button>
            <button
              className="icon"
              aria-label={cfg.dark ? t('浅色模式', 'Light mode') : t('深色模式', 'Dark mode')}
              onClick={() => update({ dark: !cfg.dark })}
            >
              <Icon name={cfg.dark ? 'Sun' : 'Moon'} size={19} />
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="page-title row between">
          <div>
            <div className="row">
              <h1>{title}</h1>
              <span className="demo">
                {page === 7
                  ? '个人空间'
                  : synthetic
                    ? t('模拟数据', 'Synthetic data')
                    : t('假设组合', 'Model portfolio')}
              </span>
            </div>
            {page === 7 ? (
              <div className="caption">计划与真实成交独立于模拟账户 · 不向券商下单</div>
            ) : (
              <div className="caption">
                {date(end, true)} ·{' '}
                {synthetic
                  ? t('模拟收盘价', 'Synthetic prices')
                  : t('美股历史收盘', 'US closing prices')}{' '}
                · USD
              </div>
            )}
          </div>
          {page !== 7 && page !== 6 && (
            <button className="primary no-print" onClick={() => edit(-1)}>
              <Icon name="SlidersHorizontal" size={17} />
              {t('调整持仓', 'Edit portfolio')}
            </button>
          )}
        </div>
        {page === 7 ? (
          <Plan />
        ) : (
          <>
            <DataStatus />
            {example ? (
              <div className="pulse">
                {t(
                  '演示使用模拟价格和权重，刷新即清空修改。',
                  'Demo · Prices and fund weights are simulated. Reload to reset.',
                )}
              </div>
            ) : (
              <MonitorStatus en={cfg.en} />
            )}
            {memory && (
              <p role="status">
                {t(
                  '浏览器未允许本地保存，本次修改仅保留到页面关闭。',
                  'Storage is unavailable. Changes last until you close this page.',
                )}
              </p>
            )}
          </>
        )}
        {page === 6 && <Desk en={cfg.en} example={example} initialTab={deskTab} />}
        {page === 0 && (
          <>
            <div className="pt-entry">
              <span>
                {t(
                  '100 万美元虚拟账户 · 从交易到复盘',
                  'From paper trades to review · $1m practice accounts',
                )}
              </span>
              <button className="link" onClick={() => go(6)}>
                {t('查看历史实验', 'View replay')} →
              </button>
              <button className="link" onClick={() => go(6, 1)}>
                {t('模拟交易', 'Paper orders')} →
              </button>
            </div>
            <div className="grid main-grid">
              <Trend w={w} p={p} set={set} />
              <Mix a={cfg.amounts} open={() => go(1)} />
            </div>
            <div className="grid">
              <Holdings a={cfg.amounts} m={m} edit={edit} />
              <Monitor cfg={cfg} m={m} go={go} />
            </div>
          </>
        )}
        {page === 1 && (
          <>
            <div className="grid">
              <ExposureView cfg={cfg} m={m} />
              <Mix a={cfg.amounts} open={() => go(2)} />
            </div>
            <Holdings a={cfg.amounts} m={m} edit={edit} full />
            <Ranking a={cfg.amounts} />
          </>
        )}
        {page === 2 && (
          <>
            <div className="row between bar">
              <span className="muted">
                {date(w.start, true)} – {date(end, true)}
              </span>
              <Range p={p} set={set} />
            </div>
            <div className="grid">
              <Attribution w={w} />
              <Compare w={w} />
            </div>
            <div className="grid equal">
              <Stress cfg={cfg} m={m} />
              <ExposureView cfg={cfg} m={m} />
            </div>
          </>
        )}
        {page === 3 && (
          <>
            <div className="pt-entry">
              <span>
                {t('提醒之后的 1、5、20 个交易日', '1, 5 and 20 sessions after each alert')}
              </span>
              <button className="link" onClick={() => go(6, 3)}>
                {t('评估提醒效果', 'Review alert outcomes')} →
              </button>
            </div>
            <Alerts cfg={cfg} m={m} update={update} />
            <Anomalies en={cfg.en} />
          </>
        )}
        {page === 5 && <Lab amounts={cfg.amounts} en={cfg.en} />}
        {page === 4 && <Reports cfg={cfg} m={m} />}
        <footer>
          <Icon name="Info" size={15} />
          <div>
            {page === 7
              ? '按你的预算和规则做情景测算，历史表现无法保证未来收益。个人计划采用独立行情，其他标签仍为原有历史与模拟工具。'
              : page === 6
                ? t(
                    '仅用于模拟和历史分析。不向券商发送订单。数据不含分红、税费和汇率变化。',
                    'Paper trading and historical analysis only. No broker orders. Excludes dividends, taxes and currency effects.',
                  )
                : page === 5
                  ? t(
                      '假设组合，按期初配比回测。只使用历史收盘价。',
                      'Hypothetical starting weights and historical closes only.',
                    )
                  : t(
                      '按期末持仓与历史收盘价回推，假设份额不变。SPY 为对比基准。未计股息、税费、汇率或实际交易，不代表个人收益。',
                      'Hypothetical fixed units at historical closing prices versus SPY. Excludes dividends, fees, taxes, FX and actual trades. This is not an account statement.',
                    )}{' '}
            <span>{example ? '' : t('个人设置仅存本机。', 'Settings stay on this device.')}</span>
          </div>
        </footer>
      </main>
      {modal !== null && (
        <Dialog
          cfg={cfg}
          focus={modal}
          close={() => edit(null)}
          save={(v) => {
            update({ amounts: v })
            edit(null)
          }}
        />
      )}
    </>
  )
}
createRoot(document.getElementById('app')!).render(<App />)
