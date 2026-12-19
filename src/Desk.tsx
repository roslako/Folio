import React, { useMemo, useState, useEffect } from 'react'
import { history } from './engine.ts'
import {
  simulate,
  starting,
  commission,
  firstSession,
  evaluate,
  execute,
  review,
  account,
  emptyBook,
  last,
  tickers,
  horizons,
} from './paper.ts'
import type { Books, Entry, Draft } from './paper.ts'
const tr = (en: boolean) => (zh: string, e: string) => (en ? e : zh)
const usd = (v: number, sign = false, d = 0) =>
  (v < 0 ? '−' : sign && v > 0 ? '+' : '') +
  '$' +
  Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
const pct = (v: number | null) => (v === null ? '—' : (v > 0 ? '+' : '') + v.toFixed(2) + '%')
const tone = (x: number) => (x < -0.005 ? 'red' : x > 0.005 ? 'green' : '')
const current = history.dates[history.dates.length - 1]
const key = 'folio:paper:v1'
const labels = (en: boolean) =>
  en ? ['Alert rule', 'Buy & hold', 'SPY'] : ['提醒减仓', '持有不动', 'SPY']
const color = ['#a4d39d', '#ecbd7d', '#e6e6db']
type T = (a: string, b: string) => string
type Slot = keyof Books
const who = (slot: Slot, t: T) =>
  slot === 'A' ? t('A · 自主判断', 'A · Independent') : t('B · 参考提醒', 'B · Alert-assisted')
function download(name: string, body: string, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([body], { type })),
    a = document.createElement('a')
  a.download = 'Folio-' + current + '-' + name
  a.href = url
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
function Toggle({
  words,
  value,
  change,
  label,
}: {
  words: string[]
  value: number
  change: (k: number) => void
  label: string
}) {
  return (
    <div className="options" role="group" aria-label={label}>
      {words.map((s, i) => (
        <button key={s} aria-pressed={i === value} onClick={() => change(i)}>
          {s}
        </button>
      ))}
    </div>
  )
}
type Result = ReturnType<typeof simulate>
function Performance({ data, en }: { data: Result; en: boolean }) {
  const t = tr(en),
    paths = [data.model, data.hold, data.spy],
    lastDay = data.days.length - 1
  const [hover, hoverAt] = useState<number | null>(null),
    i = hover === null ? lastDay : Math.min(lastDay, hover)
  const step = 25000,
    all = paths.flat(),
    lo = Math.floor(Math.min(...all) / step) * step,
    hi = Math.max(lo + step, Math.ceil(Math.max(...all) / step) * step)
  const pos = (v: number) => 8 + ((hi - v) / (hi - lo)) * 192,
    x = (j: number) => (1000 * j) / Math.max(1, lastDay)
  return (
    <section className="hero pt-chart">
      <div className="row between">
        <h2>{t('模拟账户价值', 'Simulated account values')}</h2>
        <span>{data.days[i]}</span>
      </div>
      <div className="pt-keys">
        {paths.map((a, j) => (
          <div key={j}>
            <small>
              <i style={{ background: color[j] }} />
              {labels(en)[j]}
            </small>
            <b>{usd(a[i])}</b>
          </div>
        ))}
      </div>
      <div className="pt-axis">
        {[0, 0.25, 0.5, 0.75, 1].map((z) => (
          <span key={z} style={{ top: (8 + 192 * z) / 2.08 + '%' }}>
            {Math.round((hi - z * (hi - lo)) / 1000)}k
          </span>
        ))}
        <svg
          viewBox="0 0 1000 208"
          preserveAspectRatio="none"
          tabIndex={0}
          role="slider"
          aria-valuemin={0}
          aria-valuemax={lastDay}
          aria-valuenow={i}
          aria-label={t('用左右方向键查看每日金额', 'Daily values, use arrow keys')}
          aria-valuetext={data.days[i] + ' ' + paths.map((a) => usd(a[i])).join(' ')}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
              e.preventDefault()
              hoverAt(Math.max(0, Math.min(lastDay, i + (e.key === 'ArrowLeft' ? -1 : 1))))
            }
            if (e.key === 'Escape') hoverAt(null)
          }}
          onPointerMove={(e) => {
            const b = e.currentTarget.getBoundingClientRect()
            hoverAt(
              Math.max(
                0,
                Math.min(lastDay, Math.round(((e.clientX - b.left) / b.width) * lastDay)),
              ),
            )
          }}
          onPointerLeave={() => hoverAt(null)}
        >
          {[0, 1, 2, 3, 4].map((j) => (
            <path key={j} d={'M0 ' + (8 + j * 48) + 'H1000'} stroke="#ffffff33" />
          ))}
          {[2, 1, 0].map((j) => (
            <polyline
              key={j}
              vectorEffect="non-scaling-stroke"
              stroke={color[j]}
              strokeDasharray={j === 2 ? '4 5' : j === 1 ? '6 3' : undefined}
              strokeWidth={j === 2 ? 1.5 : 2.2}
              fill="none"
              points={paths[j].map((v, k) => x(k).toFixed(1) + ',' + pos(v).toFixed(2)).join(' ')}
            />
          ))}
          <path d={'M' + x(i) + ' 0v208'} stroke="#ffffff80" />
        </svg>
      </div>
      <div className="row between">
        <small>{data.days[0]}</small>
        <small>{t('收盘市值 · 美元', 'Closing value · USD')}</small>
        <small>{current}</small>
      </div>
    </section>
  )
}
function Replay({ en }: { en: boolean }) {
  const t = tr(en),
    [months, monthsSet] = useState(2),
    [bp, fees] = useState(10)
  const from = firstSession(history.dates, months)
  const result = useMemo(() => {
    const r = simulate(history, from, bp / 10000)
    const impact = r.log.map((x) => {
      const filtered = {
        ...history,
        anomalies: history.anomalies.filter((a) => a.day !== x.signal || a.symbol !== x.ticker),
      }
      return simulate(filtered, from, bp / 10000).stats[0].end - r.stats[1].end
    })
    return { ...r, impact }
  }, [from, bp])
  const { days, log, stats, impact } = result,
    delta = stats[0].end - stats[1].end
  const count = impact.filter((x) => Math.sign(delta) * x < 0).length
  const exportLog = () =>
    download(
      'replay.csv',
      [
        'signal,ticker,sold,buyback,sale_price,buyback_price,fees_usd,end_effect_usd,gap_without_this_signal_usd',
        ...log.map((x, i) =>
          [
            x.signal,
            x.ticker,
            x.sold,
            x.reentry,
            x.sellPrice,
            x.buyPrice || '',
            x.fees.toFixed(4),
            x.effect.toFixed(4),
            impact[i].toFixed(4),
          ].join(','),
        ),
      ].join('\r\n'),
    )
  return (
    <>
      <div className="pt-tools">
        <Toggle
          label={t('回放范围', 'Replay period')}
          words={[t('近两个月', '2 months'), t('近一年', '1 year')]}
          value={months === 2 ? 0 : 1}
          change={(k) => monthsSet(k === 0 ? 2 : 12)}
        />
        <label>
          {t('单边模拟成本', 'Cost per trade')}{' '}
          <select value={bp} onChange={(e) => fees(+e.target.value)}>
            {[0, 5, 10, 20, 50].map((v) => (
              <option value={v} key={v}>
                {(v / 100).toFixed(2)}%
              </option>
            ))}
          </select>
        </label>
        <small>
          {days[0]} → {current}
        </small>
      </div>
      <p className="pt-brief">
        {t(
          '同投 100 万美元。持仓异常下跌后，下一交易日收盘卖一半，五个交易日后用所得买回。对照账户从不调仓。',
          'Each account starts at $1m. After a downside alert, sell half that holding at the next close and reinvest the proceeds five sessions later. The control never trades after entry.',
        )}
      </p>
      <div className="grid main-grid">
        <Performance data={result} en={en} />
        <section className="panel pt-impact">
          <div>
            <small>{t('相对持有不动的期末差额', 'Ending gap vs buy & hold')}</small>
            <strong className={tone(delta)}>{usd(delta, true)}</strong>
            <span>{t('已计模拟交易成本', 'After simulated costs')}</span>
          </div>
          <div className="pt-pair">
            <span>{t('减仓次数', 'Scale-outs')}</span>
            <b>{log.length}</b>
          </div>
          <div className="pt-pair">
            <span>{t('额外交易成本', 'Additional fees')}</span>
            <b>{usd(result.extraFees)}</b>
          </div>
          <div className="pt-pair">
            <span>{t('相对 SPY', 'Gap vs SPY')}</span>
            <b>{usd(stats[0].end - stats[2].end, true)}</b>
          </div>
          {log.length > 0 && (
            <p className="pt-callout">
              {t(
                '逐个忽略减仓信号重跑，',
                'Dropping one signal at a time reversed the outcome in ',
              )}
              <b>
                {count} / {log.length}
              </b>
              {t(' 次会让两种策略的领先方互换。', ' runs.')}
            </p>
          )}
        </section>
      </div>
      <section className="panel">
        <h2>{t('同一期间的账户对比', 'Account comparison')}</h2>
        <div className="pt-scroll">
          <table>
            <thead>
              <tr>
                {[
                  t('账户', 'Account'),
                  t('期末市值', 'End value'),
                  t('盈亏', 'P&L'),
                  t('收益率', 'Return'),
                  t('最大回撤', 'Max drawdown'),
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {stats.map((r, i) => (
                <tr key={i}>
                  <th>{labels(en)[i]}</th>
                  <td>{usd(r.end)}</td>
                  <td className={tone(r.profit)}>{usd(r.profit, true)}</td>
                  <td>{pct(r.ret)}</td>
                  <td>{r.dd.toFixed(2)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <details>
          <summary>{t('配比、时间与模拟限制', 'Allocation, timing and limitations')}</summary>
          <p>
            {t(
              '这是事后设定的历史实验。采用 Folio 示例配比，两组都保留相同初始现金，SPY 组全额投入。首日买入和后续每笔交易均收取所选比例的成本，期末按收盘价估值，不强制卖出。',
              'This retrospective scenario uses the Folio sample mix, the same starting cash for both strategies, and full investment for SPY. Each purchase or sale, including initial investment, incurs the selected fee. Final holdings are marked at the close.',
            )}
          </p>
          <p>
            {t(
              '异常下跌指日收益低于此前 60 日均值至少三个标准差。每只持仓独立判断，等待买回期间的重复信号不叠加。允许碎股。未计分红、现金利息、税、汇率和额外滑点。',
              'Each security triggers when its return falls at least three sample standard deviations below the prior 60-session mean. Repeat triggers are ignored while reduced. Fractional shares allowed. No dividends, interest, taxes, FX or extra slippage.',
            )}
          </p>
          <p>
            QQQM 35.29% · SMH 24.51% · NVDA 13.24% · MSFT 11.37% · GOOGL 7.16% · AMD 3.63% · USD
            4.80%
          </p>
        </details>
      </section>
      <section className="panel">
        <div className="row between">
          <h2>{t('逐笔复盘', 'Trade review')}</h2>
          <button className="link" onClick={exportLog}>
            {t('导出明细', 'Export')} ↓ CSV
          </button>
        </div>
        <p className="hint">
          {t(
            '「期末贡献」将每次交易产生的份额差折算为期末美元。「忽略此信号」重算整个策略，显示相对持有不动的期末差额。',
            'End effect values each trade’s change in shares at the final close. Skip signal reruns the whole strategy without that signal and shows the new gap vs holding.',
          )}
        </p>
        {log.length > 0 && (
          <div className="pt-summary">
            <b>
              {log.filter((x) => x.effect > 0).length} {t('笔增加了期末市值', 'positive effects')}
            </b>{' '}
            ·{' '}
            <b>
              {log.filter((x) => x.effect < 0).length} {t('笔减少了期末市值', 'negative effects')}
            </b>{' '}
            · {t('净影响', 'Net impact')} {usd(delta, true, 2)}
          </div>
        )}
        <div className="pt-scroll">
          <table>
            <thead>
              <tr>
                {[
                  t('信号日', 'Signal'),
                  t('标的', 'Asset'),
                  t('卖出一半', 'Sell half'),
                  t('买回', 'Reinvest'),
                  t('成本', 'Fees'),
                  t('期末贡献', 'End effect'),
                  t('忽略此信号', 'Skip signal'),
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {log.map((x, i) => (
                <tr key={x.ticker + x.sold}>
                  <td>{x.signal}</td>
                  <th>{x.ticker}</th>
                  <td>
                    {x.sold}
                    <small>{usd(x.sellPrice, false, 2)}</small>
                  </td>
                  <td>
                    {x.reentry || t('等待中', 'Pending')}
                    <small>{x.reentry ? usd(x.buyPrice, false, 2) : ''}</small>
                  </td>
                  <td>{usd(x.fees, false, 2)}</td>
                  <td className={tone(x.effect)}>{usd(x.effect, true)}</td>
                  <td className={tone(impact[i])}>{usd(impact[i], true)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!log.length && (
          <p>{t('所选期间没有可执行信号。', 'No executable triggers in this period.')}</p>
        )}
      </section>
    </>
  )
}
function Scores({ en }: { en: boolean }) {
  const t = tr(en),
    [ticker, set] = useState(''),
    [period, periodSet] = useState(0),
    [kind, kindSet] = useState(0),
    [delay, timing] = useState(0)
  const first = period === 2 ? 0 : firstSession(history.dates, period ? 12 : 2)
  const { stats, rows, days } = evaluate(
    history,
    first,
    (['all', 'down', 'up'] as const)[kind],
    ticker,
    delay,
  )
  const save = () =>
    download(
      'alerts.csv',
      [
        'signal,ticker,delay_sessions,z_score,change_pct,change_1d_pct,change_5d_pct,change_20d_pct,vs_spy_1d_pp,vs_spy_5d_pp,vs_spy_20d_pp',
        ...rows.map((r) =>
          [r.day, r.symbol, delay, r.score, r.move, ...r.forward, ...r.relative].join(','),
        ),
      ].join('\r\n'),
    )
  return (
    <>
      <div className="pt-tools">
        <Toggle
          label={t('范围', 'Range')}
          words={['2M', '1Y', '5Y']}
          value={period}
          change={periodSet}
        />
        <Toggle
          label={t('方向', 'Direction')}
          words={[t('全部', 'All'), t('异常下跌', 'Downside'), t('异常上涨', 'Upside')]}
          value={kind}
          change={kindSet}
        />
        <select
          aria-label={t('选择标的', 'Ticker')}
          value={ticker}
          onChange={(e) => set(e.target.value)}
        >
          <option value="">{t('所有标的', 'All tickers')}</option>
          {tickers.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select
          aria-label={t('起算点', 'Base close')}
          value={delay}
          onChange={(e) => timing(+e.target.value)}
        >
          <option value={0}>{t('从提醒日收盘起算', 'From alert close')}</option>
          <option value={1}>{t('从次日收盘起算', 'From next close')}</option>
        </select>
      </div>
      <section className="panel">
        <div className="row between">
          <h2>
            {rows.length}
            {t(' 条提醒，分布在 ', ' alerts on ')}
            {days}
            {t(' 个交易日', ' sessions')}
          </h2>
          <button className="link" onClick={save}>
            {t('导出明细', 'Export')} ↓ CSV
          </button>
        </div>
        <p className="hint">
          {t(
            '按每个标的分别计数。将涨跌幅与此前 60 个交易日比较，偏离均值至少三个标准差时触发。未满观察期的样本不计入分母。',
            'Each ticker counts separately. A flag requires a move at least three standard deviations from the prior 60-session mean. Pending observations are excluded.',
          )}
        </p>
        <div className="pt-stats">
          {stats.map((s) => (
            <div key={s.horizon}>
              <small>
                {s.horizon}
                {t(' 个交易日后 · 平均涨跌', ' sessions later · mean move')}
              </small>
              <strong>{pct(s.mean)}</strong>
              <div className="pt-pair">
                <span>{t('继续同方向', 'Same direction')}</span>
                <b>{s.count ? s.continuation + ' / ' + s.count : '—'}</b>
              </div>
              <div className="pt-pair">
                <span>{t('上涨', 'Positive')}</span>
                <b>{s.count ? s.up + ' / ' + s.count : '—'}</b>
              </div>
              <div className="pt-pair">
                <span>{t('待观察', 'Pending')}</span>
                <b>{s.pending}</b>
              </div>
              <div className="pt-pair">
                <span>
                  {t('相对 SPY', 'vs SPY')} (n={s.relativeN})
                </span>
                <b>{s.alpha == null ? '—' : s.alpha.toFixed(2) + ' pp'}</b>
              </div>
            </div>
          ))}
        </div>
        <p>
          {t(
            '相对 SPY 为同期涨跌幅之差的平均值，单位为百分点，排除 SPY 自身。同日信号和观察期可能重叠，不能当成独立预测。',
            'The average gap vs SPY excludes SPY itself and is in percentage points. Events and windows overlap. These are descriptive outcomes, not independent predictions.',
          )}
        </p>
      </section>
      <section className="panel">
        <h2>{t('提醒之后发生了什么', 'After each alert')}</h2>
        <p>
          {t(
            '信号日的涨跌幅不计入后续收益。选择次日收盘可排除接到提醒后第一个交易日的价格变化。',
            'The alert-day move is excluded. Choosing the next close also excludes the first session after the alert.',
          )}
        </p>
        <div className="pt-scroll pt-events">
          <table>
            <thead>
              <tr>
                {[
                  t('信号日', 'Signal'),
                  t('标的', 'Asset'),
                  t('当日', 'Move'),
                  'σ',
                  '1D',
                  '5D',
                  '20D',
                ].map((x) => (
                  <th key={x}>{x}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.day + r.symbol}>
                  <td>{r.day}</td>
                  <th>{r.symbol}</th>
                  <td>{pct(r.move)}</td>
                  <td>{r.score.toFixed(2)}</td>
                  {r.forward.map((f, j) => (
                    <td key={j} className={tone(f ?? 0)}>
                      {f == null ? t('待观察', 'Pending') : pct(f)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <p>{t('所选期间无匹配提醒。', 'No matching alerts.')}</p>}
      </section>
    </>
  )
}

type BookProps = {
  t: T
  books: Books
  slot: Slot
  pick: (s: Slot) => void
  commit: (b: Books) => boolean
}
function Accounts({ t, books, slot, pick }: BookProps) {
  return (
    <div className="pt-stats pt-accts">
      {(['A', 'B'] as const).map((s) => {
        const a = account(books[s])
        return (
          <button key={s} aria-pressed={slot === s} onClick={() => pick(s)}>
            <span>{who(s, t)}</span>
            <b>{usd(a.total, false, 2)}</b>
            <small>
              {books[s].start || t('尚未开始', 'Not started')} · {books[s].entries.length}{' '}
              {t('条记录', 'entries')}
            </small>
          </button>
        )
      })}
      <div>
        <span>{t('C · 同期 SPY', 'C · Matched SPY')}</span>
        <b>{usd(account(books[slot]).spy, false, 2)}</b>
        <small>
          {t('跟随账户 ', 'Matches account ')}
          {slot} · {books[slot].start || t('等待首笔记录', 'Awaiting first entry')}
        </small>
      </div>
    </div>
  )
}
function Order({ t, books, slot, commit, reviewTab }: BookProps & { reviewTab: () => void }) {
  const [action, act] = useState(0),
    [symbol, select] = useState('NVDA'),
    [quantity, size] = useState(''),
    [reason, write] = useState(''),
    [source, link] = useState(''),
    [msg, setMsg] = useState('')
  const side = (['buy', 'sell', 'pass'] as const)[action],
    a = account(books[slot]),
    quote = last(history.closes[symbol])
  const qty = side === 'pass' ? 0 : Number(quantity),
    value = quote * qty,
    fee = value * commission
  const delta = side === 'buy' ? -value - fee : side === 'sell' ? value - fee : 0
  const fit = Number.isSafeInteger(qty) && qty > 0
  const valid =
    (side === 'pass' ||
      (fit && a.cash + delta >= -1e-7 && (side !== 'sell' || qty <= a.lots[symbol].qty))) &&
    reason.trim().length > 0
  const candidates = history.anomalies.filter(
    (e) => e.symbol === symbol && e.day >= history.dates[history.dates.length - 21],
  )
  const change = (k: string) => {
    select(k)
    link('')
    setMsg('')
  }
  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!valid) return
    try {
      const draft: Draft = { symbol, side, qty, reason: reason.trim(), source }
      if (commit(execute(books, slot, draft))) {
        setMsg(slot + ' · ' + symbol + ' · ' + t('模拟决定已记入复盘', 'Paper decision recorded'))
        write('')
        size('')
        link('')
      }
    } catch {
      setMsg(t('无法入账，请核对数量及行情日期。', 'Check quantity and quote date.'))
    }
  }
  return (
    <div className="pt-work">
      <section className="panel">
        <div className="row between">
          <h2>{who(slot, t)}</h2>
          <b>
            {t('可用', 'Cash')} {usd(a.cash, false, 2)}
          </b>
        </div>
        <form className="pt-order" onSubmit={submit}>
          <Toggle
            label={t('操作', 'Side')}
            value={action}
            change={(k) => {
              act(k)
              setMsg('')
            }}
            words={[t('买入', 'Buy'), t('卖出', 'Sell'), t('观察', 'Watch')]}
          />
          <div className="pt-fields">
            <label>
              {t('标的', 'Ticker')}
              <select value={symbol} onChange={(e) => change(e.target.value)}>
                {tickers.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
            <label>
              {t('股数', 'Shares')}
              <input
                required={side !== 'pass'}
                type="number"
                min={1}
                step={1}
                disabled={side === 'pass'}
                value={side === 'pass' ? '' : quantity}
                placeholder="0"
                onChange={(e) => {
                  size(e.target.value)
                  setMsg('')
                }}
              />
            </label>
          </div>
          <div className="pt-pair">
            <span>
              {current} · {t('收盘参考价', 'Reference close')}
            </span>
            <b>
              {usd(quote, false, 2)} · {t('持有 ', 'Held ')}
              {a.lots[symbol].qty}
            </b>
          </div>
          {slot === 'B' && (
            <label>
              {t('关联近 21 个交易日的提醒', 'Link an alert from the last 21 sessions')}
              <select value={source} onChange={(e) => link(e.target.value)}>
                <option value="">{t('无关联提醒', 'No linked event')}</option>
                {candidates.map((e) => (
                  <option key={e.day} value={e.day}>
                    {e.day} · {symbol} · {pct(e.move)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {t('决定理由', 'Decision rationale')}
            <textarea
              required
              rows={2}
              maxLength={400}
              value={reason}
              onChange={(e) => {
                write(e.target.value)
                setMsg('')
              }}
              placeholder={t(
                '我观察到了什么？什么情况会改变判断？',
                'What did you see? What would change your view?',
              )}
            />
          </label>
          {side !== 'pass' && (
            <>
              <div className="pt-pair">
                <span>{t('成本 0.10%', 'Fee 0.10%')}</span>
                <b>{usd(fit ? fee : 0, false, 2)}</b>
              </div>
              <div className="pt-pair">
                <span>{t('现金变化', 'Cash change')}</span>
                <b>{usd(fit ? delta : 0, true, 2)}</b>
              </div>
            </>
          )}
          {side !== 'pass' &&
            quantity &&
            (!fit ||
              a.cash + delta < -0.0000001 ||
              (side === 'sell' && qty > a.lots[symbol].qty)) && (
              <div role="alert" className="red">
                {!fit
                  ? t('请填正整数股数。', 'Use positive whole shares.')
                  : side === 'sell'
                    ? t('可卖股数不足。', 'Insufficient holdings.')
                    : t('含成本后余额不足。', 'Not enough cash after fees.')}
              </div>
            )}
          <button className="primary" disabled={!valid} type="submit">
            {
              [
                t('确认模拟买入', 'Confirm paper buy'),
                t('确认模拟卖出', 'Confirm paper sale'),
                t('记录观察', 'Log observation'),
              ][action]
            }
          </button>
          {msg && (
            <div role="status">
              {msg}{' '}
              <button className="link" type="button" onClick={reviewTab}>
                {t('查看复盘', 'Review')} →
              </button>
            </div>
          )}
        </form>
      </section>
      <section className="panel">
        <h2>
          {slot} · {t('持仓与损益', 'Positions & P&L')}
        </h2>
        <div className="pt-pair">
          <span>{t('已实现', 'Realised')}</span>
          <b>{usd(a.realized, true, 2)}</b>
        </div>
        <div className="pt-pair">
          <span>{t('未实现', 'Unrealised')}</span>
          <b>{usd(a.unrealized, true, 2)}</b>
        </div>
        <div className="pt-pair">
          <span>{t('累计成本', 'Total fees')}</span>
          <b>{usd(a.fees, false, 2)}</b>
        </div>
        <div className="pt-pair">
          <span>{t('与 SPY 之差', 'Gap vs SPY')}</span>
          <b>{books[slot].start ? usd(a.total - a.spy, true, 2) : '—'}</b>
        </div>
        {a.positions.length ? (
          <div className="pt-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t('标的', 'Asset')}</th>
                  <th>{t('股数', 'Shares')}</th>
                  <th>{t('平均成本', 'Avg cost')}</th>
                  <th>{t('现值', 'Value')}</th>
                </tr>
              </thead>
              <tbody>
                {a.positions.map((p) => (
                  <tr key={p.symbol}>
                    <th>{p.symbol}</th>
                    <td>{p.qty}</td>
                    <td>{usd(p.basis / p.qty, false, 2)}</td>
                    <td>{usd(p.value, false, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>
            {t(
              '尚未持仓。可先记录一个观察决定。',
              'No holdings yet. Log a watch decision or try a paper trade.',
            )}
          </p>
        )}
        <p className="pt-callout">
          {t(
            '两本独立的虚拟账簿，各有 100 万美元。按最近一次导入的收盘价立即模拟记账，记录提交时间和行情日，不会下真实订单。仅支持整股、无借贷。',
            'Two separate $1m practice books. Trades use the last imported close and save both the entry time and quote date. No live orders. Whole shares and no borrowing.',
          )}
        </p>
        <p>
          {t(
            'C 以对应账簿第一条记录的行情日开始，全额持有 SPY，计入 0.1% 买入成本。不同起点的 A、B 不宜直接比较。',
            'C tracks SPY from the selected book’s first quote date, including a 0.1% entry fee. Compare A and B only over matching dates.',
          )}
        </p>
      </section>
    </div>
  )
}
function EntryCard({ entry, t, save }: { entry: Entry; t: T; save: (s: string) => void }) {
  const [note, change] = useState(entry.note)
  const outcomes = review(entry),
    verb =
      entry.side === 'buy'
        ? t('买入', 'Buy')
        : entry.side === 'sell'
          ? t('卖出', 'Sell')
          : t('观察', 'Watch')
  return (
    <article className="panel pt-record">
      <div className="row between">
        <h2>
          {entry.symbol} · {verb} {entry.qty || ''}
        </h2>
        <small>
          {t('记录时间', 'Logged')} {new Date(entry.created).toLocaleString()}
        </small>
      </div>
      <p>
        {t('价格日', 'Quote')} {entry.session} · {usd(entry.price, false, 3)} · {t('成本', 'Fee')}{' '}
        {usd(entry.fee, false, 2)} {entry.source && ' · ' + t('提醒 ', 'Alert ') + entry.source}
      </p>
      <div className="pt-reason">{entry.reason}</div>
      <div className="pt-stats">
        {outcomes.map((r, i) => (
          <div key={i}>
            <small>
              {horizons[i]}D · {r?.day || t('待观察', 'Pending')}
            </small>
            <b>{r ? pct(r.move) : '—'}</b>
            {r && r.impact !== null && (
              <span className={tone(r.impact)}>{usd(r.impact, true, 2)}</span>
            )}
          </div>
        ))}
      </div>
      <label>
        {t('复盘笔记', 'Follow-up')}
        <textarea
          rows={2}
          maxLength={800}
          value={note}
          onChange={(e) => change(e.target.value)}
        />
      </label>
      <div className="row between">
        <small>
          {entry.reviewed
            ? t('更新于 ', 'Updated ') + new Date(entry.reviewed).toLocaleString()
            : ''}
        </small>
        <button className="soft" disabled={note === entry.note} onClick={() => save(note)}>
          {t('保存复盘', 'Save note')}
        </button>
      </div>
    </article>
  )
}
function Journal({ t, books, slot, commit }: BookProps) {
  const list = books[slot].entries
  return (
    <>
      <div className="row between">
        <h2>
          {slot} · {t('决策记录', 'Decision journal')}
        </h2>
        <button
          className="link"
          onClick={() =>
            download(
              'paper.json',
              JSON.stringify({ asOf: current, books }, null, 2),
              'application/json',
            )
          }
        >
          {t('导出两本账簿', 'Export both journals')} ↓ JSON
        </button>
      </div>
      <p className="pt-brief">
        {t(
          '从价格日开始观察 1、5、20 个交易日。金额表示单笔交易相对不操作的影响，扣除当笔费用，假设之后不再交易。观察记录只显示标的涨跌。',
          'Each horizon starts at the quote close. Dollar amounts compare one trade with skipping it, net of the trade fee and ignoring later trades. Watch entries show price moves only.',
        )}
      </p>
      {!list.length && (
        <section className="panel">
          <h2>{t('还没有个人模拟记录', 'No personal entries yet')}</h2>
          <p>
            {t(
              '在「模拟交易」写下你的第一条决定。历史实验不会写入个人记录。',
              'Make a decision under Paper orders. The replay is kept separate from your own entries.',
            )}
          </p>
        </section>
      )}
      {list
        .slice()
        .reverse()
        .map((e) => (
          <EntryCard
            key={e.id}
            entry={e}
            t={t}
            save={(s) =>
              commit({
                ...books,
                [slot]: {
                  ...books[slot],
                  entries: list.map((x) =>
                    x.id === e.id ? { ...x, note: s, reviewed: new Date().toISOString() } : x,
                  ),
                },
              })
            }
          />
        ))}
    </>
  )
}
function readBooks(raw: string | null): Books {
  if (!raw) return emptyBook()
  const stored = JSON.parse(raw) as Books
  for (const b of [stored.A, stored.B]) {
    if (
      !Array.isArray(b.entries) ||
      typeof b.start !== 'string' ||
      !Number.isFinite(b.spy) ||
      b.entries.some(
        (r) =>
          typeof r.note !== 'string' ||
          typeof r.reason !== 'string' ||
          typeof r.source !== 'string',
      )
    )
      throw Error('Bad journal')
    account(b)
  }
  return stored
}
function restore(example: boolean) {
  if (example) return { books: emptyBook(), problem: false }
  try {
    return { books: readBooks(localStorage.getItem(key)), problem: false }
  } catch {
    return { books: emptyBook(), problem: true }
  }
}
export function Desk({
  en,
  example,
  initialTab,
}: {
  en: boolean
  example: boolean
  initialTab: number
}) {
  const t = tr(en),
    [tab, toggle] = useState(initialTab),
    [state, set] = useState(() => restore(example)),
    [slot, pick] = useState<Slot>('A')
  const [error, fail] = useState(false),
    books = state.books
  useEffect(() => {
    if (example) return
    function update(e: StorageEvent) {
      if (e.key === key || !e.key) set(restore(false))
    }
    window.addEventListener('storage', update)
    return () => window.removeEventListener('storage', update)
  }, [example])
  function commit(next: Books) {
    if (!example) {
      try {
        if (
          state.problem ||
          JSON.stringify(readBooks(localStorage.getItem(key))) !== JSON.stringify(books)
        )
          throw Error('Changed externally')
        localStorage.setItem(key, JSON.stringify(next))
      } catch {
        fail(true)
        return false
      }
    }
    fail(false)
    set({ books: next, problem: false })
    return true
  }
  const props = { t, slot, pick, books, commit }
  return (
    <div className="pt">
      <div className="pt-tabs">
        <Toggle
          label={t('实验功能', 'Paper trading tools')}
          words={[
            t('历史实验', 'Replay'),
            t('模拟交易', 'Paper orders'),
            t('决策复盘', 'Journal'),
            t('提醒效果', 'Alert outcomes'),
          ]}
          value={tab}
          change={toggle}
        />
      </div>
      {(tab === 1 || tab === 2) && (
        <>
          <p className="pt-brief">
            {example
              ? t(
                  '演示模式，关掉页面即清空。请用本机 Folio 保存记录。',
                  'Demo mode. Reloading the page clears your entries.',
                )
              : t(
                  '使用本机浏览器保存，清理浏览器数据会删除记录。备份可在决策复盘中导出。',
                  'Saved to this browser only. Clearing site data removes entries. Export a backup in Journal.',
                )}
          </p>
          {state.problem || error ? (
            <p className="red" role="alert">
              {t(
                '无法安全读写账簿，未覆盖原记录。请检查本地存储权限或刷新。',
                'Journal access failed. Original data preserved. Check storage or refresh.',
              )}
            </p>
          ) : null}
          {!state.problem && (
            <>
              <Accounts {...props} />
              {tab === 1 ? (
                <Order key={slot} {...props} reviewTab={() => toggle(2)} />
              ) : (
                <Journal {...props} />
              )}
            </>
          )}
        </>
      )}
      {tab === 0 && <Replay en={en} />}
      {tab === 3 && <Scores en={en} />}
    </div>
  )
}
