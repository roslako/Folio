import React, { useMemo, useState, useEffect } from 'react'
import { history, holdings, defaults } from './engine.ts'
import { analyse, exportCSV, type Study } from './research.ts'

const fixed = (x: number) => x.toFixed(2)
const pc = (x: number) => fixed(x) + '%'
const signed = (x: number) => (x > 0 ? '+' : '') + fixed(x)
const colors = ['#a4d39d', '#ecbd7d', '#ed9887', '#e6e6db']
const translate = (en: boolean) => (zh: string, english: string) => (en ? english : zh)
function Curves({ study, names, en }: { study: Study; names: string[]; en: boolean }) {
  const t = translate(en),
    { runs, dates } = study,
    n = dates.length - 1
  const [i, set] = useState(n),
    [show, change] = useState([true, true, false, true])
  const vis = runs.filter((_, j) => show[j]).flatMap((s) => s.nav)
  const lo = Math.floor(Math.min(...vis) * 4) / 4,
    hi = Math.max(lo + 0.25, Math.ceil(Math.max(...vis) * 4) / 4)
  const x = (k: number) => (k / n) * 1000,
    y = (v: number) => 6 + (190 * (hi - v)) / (hi - lo)
  const visible = show.filter(Boolean).length
  return (
    <section className="hero curves">
      <div className="row between">
        <h2>{t('每 100 美元的变化', 'Value of $100')}</h2>
        <span>{dates[i]}</span>
      </div>
      <div className="curveKeys">
        {runs.map((s, j) => (
          <button
            key={j}
            aria-pressed={show[j]}
            disabled={show[j] && visible === 1}
            onClick={() => change(show.map((b, k) => (j === k ? !b : b)))}
          >
            <span>
              <i style={{ background: colors[j] }} />
              {names[j]}
            </span>
            <b>{'$' + fixed(s.nav[i] * 100)}</b>
          </button>
        ))}
      </div>
      <div className="curveAxis">
        {[0, 1, 2, 3, 4].map((k) => (
          <small key={k} style={{ top: (6 + (190 * k) / 4) / 2.02 + '%' }}>
            {Math.round((hi - ((hi - lo) * k) / 4) * 100)}
          </small>
        ))}
        <svg
          viewBox="0 0 1000 202"
          preserveAspectRatio="none"
          role="slider"
          tabIndex={0}
          aria-valuemin={0}
          aria-valuemax={n}
          aria-valuenow={i}
          aria-label={t('按左右键查看回测', 'Use arrow keys to inspect')}
          aria-valuetext={
            dates[i] + ' ' + runs.map((s, j) => names[j] + ' ' + fixed(100 * s.nav[i])).join(' ')
          }
          onPointerMove={(ev) => {
            const b = ev.currentTarget.getBoundingClientRect()
            set(Math.min(n, Math.max(0, Math.round(((ev.clientX - b.left) / b.width) * n))))
          }}
          onPointerLeave={() => set(n)}
          onKeyDown={(ev) => {
            if (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight') {
              ev.preventDefault()
              set(Math.min(n, Math.max(0, i + (ev.key === 'ArrowLeft' ? -1 : 1))))
            }
            if (ev.key === 'End') set(n)
            if (ev.key === 'Home') set(0)
          }}
        >
          {[0, 1, 2, 3, 4].map((k) => (
            <path key={k} d={'M0 ' + (6 + k * 47.5) + 'h1000'} stroke="#ffffff26" />
          ))}
          {runs.map(
            (s, j) =>
              show[j] && (
                <polyline
                  key={j}
                  fill="none"
                  vectorEffect="non-scaling-stroke"
                  stroke={colors[j]}
                  strokeWidth={j === 3 ? 1.4 : 1.9}
                  strokeDasharray={j === 3 ? '5 4' : undefined}
                  points={s.nav.map((v, k) => x(k).toFixed(2) + ',' + y(v).toFixed(2)).join(' ')}
                />
              ),
          )}
          <path d={'M' + x(i) + ' 0v202'} stroke="#ffffff99" />
        </svg>
      </div>
      <div className="curveDates">
        {[0, 0.25, 0.5, 0.75, 1].map((k) => (
          <small key={k}>{dates[Math.round(k * n)].slice(0, 7)}</small>
        ))}
      </div>
    </section>
  )
}
function Risk({ study, names, en }: { study: Study; names: string[]; en: boolean }) {
  const t = translate(en)
  const [which, pick] = useState(1)
  const r = study.runs[which]
  const rows = holdings
    .map((h, j) => ({
      name: h.ticker,
      start: r.weightPercentages[j],
      p: r.parts[j],
      v: r.risk[j],
    }))
    .sort((a, b) => b.v - a.v)
  const [pair, pairSet] = useState([0, 1])
  const [u, v] = pair
  const show = (x: number | null) => (x == null ? '—' : fixed(x))
  return (
    <div className="grid equal statgrid">
      <section className="panel">
        <div className="row between">
          <h2>{t('哪些持仓影响最大', 'Attribution')}</h2>
          <select
            aria-label={t('归因策略', 'Attribution strategy')}
            value={which}
            onChange={(ev) => pick(+ev.target.value)}
          >
            {names.slice(0, 3).map((s, i) => (
              <option value={i} key={i}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <p className="hint">
          {t(
            '收益贡献相加为组合涨跌幅。风险占比反映各项对组合波动的贡献，负值代表抵消了部分波动。',
            'Return contributions add up to the portfolio return. Negative risk shares indicate a diversifying effect.',
          )}
        </p>
        <table>
          <thead>
            <tr>
              <th>{t('资产', 'Asset')}</th>
              <th>{t('起始占比', 'Weight')}</th>
              <th>{t('收益贡献', 'Return (pp)')}</th>
              <th>{t('风险占比', 'Risk share')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name}>
                <th>{row.name}</th>
                <td>{pc(row.start)}</td>
                <td className={row.p < 0 ? 'neg' : 'pos'}>{signed(row.p)}</td>
                <td className="rs">
                  <i style={{ width: Math.min(100, Math.max(row.v, 0)) + '%' }} />
                  {r.vol < 1e-8 ? '—' : pc(row.v)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hint">
          {t(
            '收益贡献单位为百分点。每只基金只计一次，现金不计息。',
            'Returns are in percentage points. ETFs are counted once. Cash earns no interest.',
          )}
        </p>
      </section>
      <section className="panel">
        <h2>{t('哪些资产经常一起涨跌', 'Daily return correlations')}</h2>
        <p className="hint">
          {t(
            '越接近 +1 越同步，接近 0 表示线性关系弱，接近 −1 表示常反向变动。点击色块查看。',
            'Near +1 means similar moves, 0 means weak linear association, −1 means opposite moves. Select a cell.',
          )}
        </p>
        <div className="matrix">
          <span />
          {study.names.map((n) => (
            <b key={n}>{n}</b>
          ))}
          {study.matrix.map((row, i) => (
            <React.Fragment key={i}>
              <b>{study.names[i]}</b>
              {row.map((x, j) => (
                <button
                  key={j}
                  className={i === j ? 'same' : ''}
                  title={study.names[i] + ' / ' + study.names[j] + ' · ' + show(x)}
                  aria-label={study.names[i] + ' / ' + study.names[j] + ' ' + show(x)}
                  aria-pressed={i === u && j === v}
                  onClick={() => pairSet([i, j])}
                  style={{
                    backgroundColor:
                      i === j
                        ? 'var(--soft)'
                        : 'rgba(' +
                          (Number(x) < 0 ? '232,141,80,' : '68,164,196,') +
                          Math.abs(x ?? 0) * 0.48 +
                          ')',
                  }}
                >
                  {i === j ? '1' : show(x)}
                </button>
              ))}
            </React.Fragment>
          ))}
        </div>
        <div className="pair" aria-live="polite">
          <b>
            {study.names[u]} × {study.names[v]}
          </b>
          <strong>{show(study.matrix[u][v])}</strong>
        </div>
      </section>
    </div>
  )
}
export function Lab({ amounts, en }: { amounts: number[]; en: boolean }) {
  const t = translate(en),
    [years, period] = useState(5),
    [sample, mode] = useState(true)
  const initial = sample ? defaults : amounts
  const study = useMemo(() => analyse(initial, years), [initial, years])
  const { dates, runs } = study,
    [hold, rebal] = runs
  const names = [
    t('持有不动', 'Buy & hold'),
    t('季度再平衡', 'Quarterly'),
    t('六项等权', 'Equal weight'),
    'SPY',
  ]
  const csv = () => {
    const url = URL.createObjectURL(new Blob([exportCSV(study)], { type: 'text/csv' }))
    const link = document.createElement('a')
    link.download =
      'Folio-' + (sample ? 'sample' : 'custom') + '-' + years + 'Y-' + history.asOf + '.csv'
    link.href = url
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }
  return (
    <div className="lab">
      <div className="row between labbar">
        <div className="options">
          {[t('示例配比', 'Sample'), t('我的配比', 'My mix')].map((s, j) => (
            <button aria-pressed={sample === (j === 0)} key={j} onClick={() => mode(j === 0)}>
              {s}
            </button>
          ))}
        </div>
        <div className="options">
          {[1, 3, 5].map((k) => (
            <button key={k} aria-pressed={years === k} onClick={() => period(k)}>
              {k}
              {t(' 年', 'Y')}
            </button>
          ))}
        </div>
        <button className="link" onClick={csv}>
          {t('导出每日净值', 'Daily values')} ↓ CSV
        </button>
      </div>
      <p className="hint labnote">
        {dates[0]} – {dates[dates.length - 1]} ·{' '}
        {t(
          '把所选配比当作起点。选择「我的配比」可使用调整后的持仓。',
          'The selected weights apply at the start. Choose My mix to use edited holdings.',
        )}
      </p>
      <div className="startmix">
        {hold.weightPercentages.map((w, j) => (
          <span key={j}>
            {holdings[j].ticker} <b>{pc(w)}</b>
          </span>
        ))}
      </div>
      <div className="grid main-grid">
        <Curves key={years} study={study} names={names} en={en} />
        <section className="panel diff">
          <h2>{t('每季度调回原比例，改变了什么？', 'What did rebalancing change?')}</h2>
          <p className="hint">
            {t(
              '和持有不动相比，以下差值用百分点表示。',
              'Differences versus buy & hold in percentage points.',
            )}
          </p>
          {(['gain', 'vol', 'drawdown'] as const).map((k, j) => (
            <div className="shift" key={k}>
              <span>
                {
                  [
                    t('累计收益', 'Return'),
                    t('年化波动率', 'Volatility'),
                    t('最大回撤', 'Max drawdown'),
                  ][j]
                }
                <small>
                  {pc(hold[k])} → {pc(rebal[k])}
                </small>
              </span>
              <strong>{signed(rebal[k] - hold[k])}</strong>
            </div>
          ))}
          <p className="hint">
            {t(
              '波动率看日常起伏。最大回撤看区间内从高点跌到随后低点的最大跌幅。',
              'Volatility measures day-to-day variability. Drawdown measures the worst fall from a prior peak.',
            )}
          </p>
        </section>
      </div>
      <section className="panel scores">
        <h2>{t('同一起点的四种选择', 'Four scenarios from the same starting value')}</h2>
        <table>
          <thead>
            <tr>
              {[
                t('策略', 'Strategy'),
                t('累计收益', 'Return'),
                t('年化波动', 'Volatility'),
                t('最大回撤', 'Max drawdown'),
                t('最大回撤区间', 'Peak to trough'),
              ].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {runs.map((r, j) => (
              <tr key={j}>
                <th>{names[j]}</th>
                <td>{pc(r.gain)}</td>
                <td>{pc(r.vol)}</td>
                <td>{pc(r.drawdown)}</td>
                <td>{r.drawdown > 0 ? dates[r.from] + ' → ' + dates[r.to] : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hint">
          {t(
            '季度再平衡在季末收盘后调回起始比例。六项等权保留原现金占比，剩余资金平均分配，每季调回。SPY 代表全额买入并持有。',
            'Quarterly restores the starting weights at quarter-end. Equal weight keeps the initial cash allocation and splits the rest six ways, rebalancing quarterly. SPY is fully invested.',
          )}
        </p>
      </section>
      <Risk study={study} names={names} en={en} />
      <details className="panel assumptions">
        <summary>{t('计算方法与限制', 'Method and limitations')}</summary>
        <p>
          {t(
            '仅比较价格变动，未计分红、利息、税费、汇率和交易成本。允许碎股。选取今天已知的标的做历史比较，可能存在选择偏差。回测无法代表实盘或未来结果。',
            'Price changes only. Dividends, interest, fees, taxes and FX are excluded. Fractional shares assumed. Today’s selected assets introduce potential selection bias. Results are hypothetical.',
          )}
        </p>
        <p>
          {t(
            '年化波动率为日收益样本标准差乘以 √252。相关系数为同期日收益的皮尔逊相关系数。风险占比为各资产每日加权收益与组合日收益的协方差除以组合方差。波动率为零时不计算。',
            'Volatility uses the sample standard deviation of daily returns times √252. Correlations use daily Pearson coefficients. Each risk share is the covariance of its daily weighted returns with portfolio returns divided by portfolio variance, when nonzero.',
          )}
        </p>
      </details>
    </div>
  )
}

export function Anomalies({ en }: { en: boolean }) {
  const t = translate(en),
    [ticker, set] = useState(''),
    [limit, more] = useState(5)
  const rows = history.anomalies.filter((a) => !ticker || a.symbol === ticker)
  const n = rows.filter((a) => a.day === history.asOf).length
  return (
    <section className="panel unusual">
      <div className="row between">
        <h2>{t('异常涨跌', 'Unusual price moves')}</h2>
        <select
          aria-label={t('筛选标的', 'Filter ticker')}
          value={ticker}
          onChange={(ev) => {
            set(ev.target.value)
            more(5)
          }}
        >
          <option value="">{t('全部标的', 'All tickers')}</option>
          {Object.keys(history.closes).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <p className="hint">
        {t(
          '比较当日涨跌和此前 60 个交易日的平均涨跌，偏离至少 3 个标准差时标记。两个方向都检查。异常只描述罕见程度，不判断未来走势。',
          'Flags daily moves at least three standard deviations from the preceding 60 sessions’ mean in either direction. A flag is not a forecast.',
        )}
      </p>
      <div className="pair">
        <b>
          {history.asOf} · {t('最新收盘', 'Latest close')}
        </b>
        <b>
          {n} {t('项异常', 'flags')}
        </b>
      </div>
      <table>
        <thead>
          <tr>
            <th>{t('日期', 'Session')}</th>
            <th>{t('标的', 'Ticker')}</th>
            <th>{t('当日涨跌', 'Change')}</th>
            <th>{t('此前均值', 'Prior mean')}</th>
            <th>{t('偏离', 'Z-score')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, limit).map((a) => (
            <tr key={a.day + a.symbol}>
              <th>{a.day}</th>
              <td>{a.symbol}</td>
              <td className={a.move > 0 ? 'pos' : 'neg'}>{signed(a.move)}%</td>
              <td>{pc(a.mean)}</td>
              <td>{signed(a.score)}σ</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row between">
        <small>
          {t('五年窗口共 ', 'Total ')}
          {rows.length}
          {t(' 项，前 60 日用于建立基线。', ' flags. First 60 returns are used for calibration.')}
        </small>
        {rows.length > 5 && (
          <button className="link" onClick={() => more(limit >= rows.length ? 5 : limit + 15)}>
            {limit >= rows.length ? t('收起', 'Collapse') : t('更多', 'More')}
          </button>
        )}
      </div>
      {!history.synthetic && (
        <p className="hint">
          {t(
            '在 Mac 上双击「启动自动监测.command」，保持监测窗口运行。七个标的有新收盘异动时发送系统通知。上面的自选组合阈值仅在页内提示。',
            'Run 启动自动监测.command on your Mac and leave its window open for close-of-day notifications on the seven tickers. Custom portfolio thresholds apply in the app only.',
          )}
        </p>
      )}
    </section>
  )
}
type Status = { running: boolean; asOf: string; retrieved: string; at: number; error: boolean }
export function MonitorStatus({ en }: { en: boolean }) {
  const t = translate(en)
  const [status, update] = useState<Status | null>(null)
  useEffect(() => {
    if (location.protocol !== 'file:') return
    const host = window as Window & { folioHeartbeat?: (v: Status) => void }
    host.folioHeartbeat = (s) =>
      update({ ...s, running: s.running && Math.abs(Date.now() - s.at) < 240000 })
    let tag: HTMLScriptElement | undefined
    function check() {
      tag?.remove()
      tag = document.createElement('script')
      tag.src = './status.js?minute=' + Math.floor(Date.now() / 60000)
      tag.onerror = () => update(null)
      document.head.append(tag)
    }
    check()
    const id = setInterval(check, 60000)
    return () => {
      clearInterval(id)
      tag?.remove()
      delete host.folioHeartbeat
    }
  }, [])
  const fresh = status && status.retrieved > history.retrieved
  return (
    <div className="pulse">
      <span>
        {status?.running
          ? status.error
            ? t('更新或通知失败，稍后重试', 'Monitor retry pending')
            : t('● 自动监测中', '● Monitor running')
          : t(
              '离线快照 · 双击「启动自动监测.command」开启每日检查',
              'Snapshot · Run 启动自动监测.command for daily checks',
            )}
      </span>
      {fresh && (
        <button className="link" onClick={() => location.reload()}>
          {t('载入新行情', 'Load new data')} · {status.asOf} ↻
        </button>
      )}
    </div>
  )
}
