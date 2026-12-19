import React, { useEffect, useMemo, useRef, useState } from 'react'
import { history } from './engine'
import { api } from './Plan'
import { StockIcon, assets, Glyph } from './Marks'
import {
  type Security,
  type Point,
  periodPoints,
  withQuote,
  ranges,
  bounds,
  segments,
} from './marketSeries'
type Feed = { series: Record<string, Security>; at: string; phase: string }
type Account = { curve: Point[]; profile: { currency: string; weights: Record<string, number> } }
const symbols = Object.keys(assets)
const snapshots: Record<string, Security> = Object.fromEntries(
  symbols.map((t) => [
    t,
    {
      closes: history.dates.map((d, i) => [d, history.closes[t][i]] as Point),
      quote: null,
      stale: true,
    },
  ]),
)
const fixed = (n: number) =>
  n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const pct = (v: number, base: number) => (base > 0 ? (100 * (v - base)) / base : 0)
const change = (n: number) => (n > 0 ? '+' + fixed(n) : n < 0 ? '−' + fixed(-n) : '0.00')
const tint = (n: number) => (n > 0 ? 'mk-up' : n < 0 ? 'mk-down' : 'mk-flat')
function when(s: string) {
  const [yy, m, d] = s.split('-')
  return yy + ' 年 ' + Number(m) + ' 月 ' + Number(d) + ' 日'
}
function useQuoteFeed(active: boolean) {
  const [feed, setFeed] = useState<Feed>()
  const [failed, flag] = useState(false)
  const [clock, setClock] = useState(0)
  useEffect(() => {
    if (!active) return
    let stop = false,
      reading = false
    async function load() {
      if (reading || document.visibilityState === 'hidden') return
      reading = true
      try {
        const result: Feed = await api('/api/market')
        if (!symbols.every((t) => result.series[t]?.closes.length >= 2))
          throw new Error('no chart')
        if (!stop) {
          setFeed(result)
          flag(false)
          setClock(Date.parse(result.at))
        }
      } catch {
        if (!stop) {
          flag(true)
          setClock(Date.now())
        }
      } finally {
        reading = false
      }
    }
    const visibility = () => {
      if (document.visibilityState === 'visible') load()
    }
    load()
    const id = setInterval(load, 60000)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      stop = true
      clearInterval(id)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [active])
  return { feed, failed, clock }
}
function MiniLine({ data, up }: { data: Point[]; up: string }) {
  const { mid, distance } = bounds(data)
  const line = segments(
    data,
    (i) => 2 + (78 * i) / Math.max(1, data.length - 1),
    (n) => 17 - ((n - mid) * 26) / distance,
  )
  return (
    <svg
      className={'mk-mini ' + up}
      viewBox="0 0 82 34"
      width="82"
      height="34"
      preserveAspectRatio="none"
      aria-hidden
    >
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
type PlotProps = { points: Point[]; month: number; symbol: string; unit: string; time: string }
function Plot({ points, month, symbol, unit, time }: PlotProps) {
  const graph = useRef<HTMLDivElement>(null)
  const [size, resize] = useState({ w: 620, h: 226 })
  const [hover, at] = useState<number | null>(null)
  useEffect(() => {
    const el = graph.current!
    function update() {
      const { clientWidth: w, clientHeight: h } = el
      if (w && h) resize({ w, h })
    }
    update()
    const obs = new ResizeObserver(update)
    obs.observe(el)
    return () => obs.disconnect()
  }, [])
  const { w, h } = size
  const isAccount = symbol === 'ACCOUNT'
  const { mid, distance } = bounds(points)
  const right = w - (isAccount ? 80 : distance < 3 ? 60 : 49)
  const bottom = h - 28,
    top = 11
  const last = points.length - 1,
    index = hover == null ? last : Math.min(last, hover)
  const x = (i: number) => 5 + (i * (right - 5)) / Math.max(last, 1)
  const y = (v: number) => top + (bottom - top) * (0.5 - (v - mid) / (distance * 1.18))
  const locate = (px: number) =>
    Math.min(
      last,
      Math.max(
        0,
        Math.round(((px - graph.current!.getBoundingClientRect().left - 5) * last) / (right - 5)),
      ),
    )
  const line = useMemo(() => segments(points, x, y), [points, w, h])
  const [day, value] = points[index],
    base = points[0][1],
    diff = value - base
  const midDate = when(day)
  const dates = Math.max(2, Math.min(w > 475 ? 6 : month >= 12 && w < 340 ? 3 : 4, points.length))
  const labels = Array.from({ length: dates }, (_, j) => Math.round((j * last) / (dates - 1)))
  const label = (d: string) =>
    month >= 12 ? d.slice(0, 7).replace('-', '/') : d.slice(5).replace('-', '/')
  const prefix = unit === 'AUD' ? 'A$' : '$'
  const ratio = hover === null || index === last ? time : midDate + ' 收盘'
  function key(e: React.KeyboardEvent) {
    const pos: Record<string, number | null> = {
      ArrowLeft: Math.max(0, index - 1),
      ArrowRight: Math.min(last, index + 1),
      Home: 0,
      End: last,
      Escape: null,
    }
    if (e.key in pos) {
      e.preventDefault()
      at(pos[e.key])
    }
  }
  return (
    <>
      <div className="mk-quote">
        <div>
          <strong>
            {prefix}
            {fixed(value)}
          </strong>
          <span className="mk-unit">{unit}</span>
        </div>
        <div className={'mk-return ' + tint(diff)}>
          <span>
            {diff !== 0 && <Glyph name={diff > 0 ? 'TrendingUp' : 'TrendingDown'} size={16} />}
            {change(pct(value, base))}%
          </span>
          <b>{change(diff)}</b>
          <small>{hover != null ? '自区间起点' : isAccount ? '含出入金' : '区间涨跌'}</small>
        </div>
      </div>
      <div
        className="mk-plot"
        ref={graph}
        tabIndex={0}
        role="slider"
        aria-label="价格走势，左右键查看每日数据"
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={index}
        aria-valuetext={midDate + ' ' + unit + ' ' + fixed(value)}
        onKeyDown={key}
        onBlur={() => at(null)}
        onPointerMove={(e) => at(locate(e.clientX))}
        onPointerDown={(e) => at(locate(e.clientX))}
        onPointerLeave={() => at(null)}
        onPointerCancel={() => at(null)}
        onPointerUp={(e) => {
          if (e.pointerType !== 'mouse') at(null)
        }}
      >
        <svg
          width="100%"
          height="100%"
          viewBox={'0 0 ' + w + ' ' + h}
          preserveAspectRatio="none"
          aria-hidden
        >
          <defs>
            <linearGradient id="folio-prices" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="currentColor" stopOpacity=".125" />
              <stop offset=".7" stopColor="currentColor" stopOpacity=".032" />
              <stop offset="1" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          {Array.from({ length: 5 }, (_, i) => {
            const tick = mid + (0.5 - i / 4) * distance * 1.08
            return (
              <g key={i}>
                <line
                  x1={4}
                  x2={right}
                  y1={y(tick)}
                  y2={y(tick)}
                  stroke="var(--line)"
                  strokeDasharray="3 5"
                />
                <text x={w - 1} y={y(tick) + 4} textAnchor="end">
                  {tick.toLocaleString('en-US', {
                    maximumFractionDigits: distance > 10 ? 0 : distance > 2 ? 1 : 2,
                  })}
                </text>
              </g>
            )
          })}
          <path d={line + 'V' + bottom + 'H5Z'} fill="url(#folio-prices)" />
          <path
            className="mk-price-line"
            d={line}
            fill="none"
            stroke="currentColor"
            strokeWidth={points.length > 500 ? 1.5 : 2.15}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {labels.map((idx, n) => (
            <text
              key={idx}
              x={x(idx)}
              y={h - 5}
              textAnchor={n === 0 ? 'start' : n === dates - 1 ? 'end' : 'middle'}
            >
              {label(points[idx][0])}
            </text>
          ))}
          {hover !== null && (
            <path
              d={'M' + x(index) + ' ' + top + 'V' + bottom}
              stroke="currentColor"
              opacity=".56"
              strokeDasharray="4 4"
            />
          )}
          <circle cx={x(index)} cy={y(value)} r={9} fill="currentColor" opacity=".15" />
          <circle
            cx={x(index)}
            cy={y(value)}
            r={5}
            fill="currentColor"
            stroke="var(--panel)"
            strokeWidth="2"
          />
        </svg>
        {hover !== null && (
          <div className="mk-cursor" style={{ left: Math.max(62, Math.min(w - 62, x(index))) }}>
            {day}
          </div>
        )}
      </div>
      <div className="mk-market-time">
        <span className="mk-dot" />
        {ratio}
      </div>
    </>
  )
}

export function Markets({
  account,
  active,
  children,
}: {
  account?: Account
  active: boolean
  children: React.ReactNode
}) {
  const { feed, failed, clock } = useQuoteFeed(active)
  const rows = useMemo(
    () =>
      symbols.map((symbol) => {
        const security = (feed?.series || snapshots)[symbol]
        const full = failed ? security.closes : withQuote(security, clock)
        return { symbol, full, security, live: full.length > security.closes.length }
      }),
    [feed, clock, failed],
  )
  const hasCurve = (account?.curve?.length || 0) > 1
  const planned = Object.entries(account?.profile?.weights || {})
    .filter(([k]) => symbols.includes(k))
    .sort((a, b) => b[1] - a[1])[0]?.[0]
  const [choice, choose] = useState('')
  const [period, choosePeriod] = useState(4)
  const [byRange, flip] = useState(true)
  const month = ranges[period][0]
  const current = choice === 'ACCOUNT' && !hasCurve ? '' : choice
  const selected = current || (hasCurve ? 'ACCOUNT' : planned || 'SPY')
  const portfolio = selected === 'ACCOUNT'
  const security = rows.find((x) => x.symbol === selected) || rows[0]
  const full = portfolio ? account!.curve : security.full
  const points = useMemo(() => periodPoints(full, month), [full, month])
  const stamp = full.at(-1)![0]
  const quote = security.security.quote
  const time = portfolio
    ? when(stamp) + ' 收盘 · 含现金及出入金'
    : !feed || failed || security.security.stale
      ? when(stamp) + ' 收盘 · ' + (failed ? '离线数据' : !feed ? '历史数据' : '数据待更新')
      : security.live && quote
        ? when(stamp) +
          ' ' +
          quote.time.slice(11, 16) +
          ' 美东 · ' +
          (quote.realtime ? '盘中报价' : '延迟报价')
        : when(stamp) + ' 美东收盘'
  const isLive = !portfolio && security.live
  const chart = useRef<HTMLElement>(null)
  const strip = useRef<HTMLDivElement>(null)
  function changeSymbol(t: string) {
    choose(t)
    if ((chart.current?.getBoundingClientRect().top ?? 0) < -60) window.scrollTo(0, 0)
  }
  useEffect(() => {
    const el = strip.current
    const button = el?.querySelector<HTMLButtonElement>('button[aria-pressed=true]')
    if (el && button && el.clientWidth) {
      const right = button.offsetLeft + button.offsetWidth
      if (button.offsetLeft < el.scrollLeft || right > el.scrollLeft + el.clientWidth)
        el.scrollLeft = button.offsetLeft - (el.clientWidth - button.offsetWidth) / 2
    }
  }, [selected, active])
  return (
    <div className="mk-grid">
      <div className="mk-shortcuts" role="group" aria-label="快捷切换" ref={strip}>
        {(hasCurve ? ['ACCOUNT', ...symbols] : symbols).map((t) => (
          <button
            key={t}
            aria-label={'切换到' + t}
            aria-pressed={selected === t}
            onClick={() => changeSymbol(t)}
          >
            <StockIcon ticker={t} />
            {t === 'ACCOUNT' ? '我的资产' : t}
          </button>
        ))}
      </div>
      <section ref={chart} className="mk-chart mk-surface" aria-label="行情走势">
        <div className="mk-top">
          <label className="mk-picker">
            <StockIcon ticker={selected} />
            <span>
              <b>{portfolio ? '我的资产' : selected}</b>
              {!portfolio && <span>{assets[selected]}</span>}
            </span>
            <Glyph name="ChevronDown" size={16} />
            <select
              aria-label="切换图表"
              value={selected}
              onChange={(e) => choose(e.target.value)}
            >
              {hasCurve && <option value="ACCOUNT">我的资产 · 含现金</option>}
              {symbols.map((t) => (
                <option key={t} value={t}>
                  {t} · {assets[t]}
                </option>
              ))}
            </select>
          </label>
          <div className="mk-ranges" role="group" aria-label="走势区间">
            {ranges.map((r, i) => (
              <button
                key={i}
                aria-pressed={period === i}
                aria-label={['近一周', '近一个月', '近三个月', '近半年', '近一年', '近五年'][i]}
                onClick={() => choosePeriod(i)}
              >
                {r[1]}
              </button>
            ))}
          </div>
        </div>
        <div className={'mk-chart-body' + (isLive ? ' mk-live' : '')}>
          <Plot
            key={selected + period}
            symbol={selected}
            points={points}
            month={month}
            unit={portfolio ? account!.profile.currency : 'USD'}
            time={time}
          />
        </div>
      </section>
      <div className="mk-plan" id="investment">
        {children}
      </div>
      <aside className="mk-watch mk-surface" aria-label="美股行情">
        <div className="mk-heading">
          <h2>美股行情</h2>
          <button
            onClick={() => flip((state) => !state)}
            title="切换日涨跌与图表区间涨跌"
            aria-pressed={byRange}
          >
            {byRange ? ranges[period][1] + '涨跌' : '日涨跌'}
            <svg
              width="15"
              height="15"
              viewBox="0 0 20 20"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
              aria-hidden
            >
              <path d="M3 6h14l-4-4M17 14H3l4 4" />
            </svg>
          </button>
        </div>
        <div className="mk-list">
          {rows.map(({ symbol: t, full, live, security }) => {
            const section = byRange ? periodPoints(full, month) : full.slice(-22)
            const price = full.at(-1)![1]
            const ratio = pct(price, byRange ? section[0][1] : full.at(-2)![1])
            return (
              <button
                key={t}
                className="mk-row"
                aria-label={'查看 ' + t + ' ' + assets[t] + ' 走势'}
                aria-pressed={selected === t}
                onClick={() => changeSymbol(t)}
                data-ticker={t}
              >
                <StockIcon ticker={t} />
                <span className="mk-name">
                  <b>{t}</b>
                  <small>{assets[t]}</small>
                </span>
                <MiniLine data={section} up={byRange ? tint(ratio) : 'mk-neutral'} />
                <span className="mk-end">
                  <b>{fixed(price)}</b>
                  <small className={tint(ratio)}>{change(ratio)}%</small>
                </span>
                {(security.stale || (live && !security.quote?.realtime)) && (
                  <span
                    className="mk-caution"
                    title={security.stale ? '收盘数据待更新' : '延迟报价'}
                  />
                )}
              </button>
            )
          })}
        </div>
        <div className="mk-foot">
          <span>美元 · {byRange ? '与主图区间一致' : '小图为近 22 个交易日'}</span>
          {hasCurve && <button onClick={() => changeSymbol('ACCOUNT')}>我的资产</button>}
        </div>
      </aside>
    </div>
  )
}
