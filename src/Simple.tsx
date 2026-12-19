import React, { useState, useEffect, useRef } from 'react'
import { Plan, Trade, api } from './Plan'
import { Household } from './Household'
import { Markets } from './Markets'
import { StockIcon, Glyph, assets } from './Marks'
type RecordData = Record<string, any>
type Mix = Record<string, number>
function focusPlan() {
  window.requestAnimationFrame?.(() =>
    document.getElementById('investment')?.scrollIntoView?.({ block: 'start' }),
  )
}
const parse = (raw: string) => {
  const s = raw.trim().replace(/，/g, ',')
  if (!s) return 0
  return /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?$/.test(s) ? Number(s.replace(/,/g, '')) : NaN
}
const currency = (n: number, code: string) =>
  n == null
    ? '—'
    : (code === 'AUD' ? 'A$' : 'US$') +
      n.toLocaleString('en-US', {
        minimumFractionDigits: n % 1 ? 2 : 0,
        maximumFractionDigits: 2,
      })
const cents = (n: number) => Math.round(n * 100) / 100
const agenda = (s: string) => {
  const [, m, d] = s.split('-')
  return Number(m) + ' 月 ' + Number(d) + ' 日'
}
const tickerNames = Object.keys(assets)
function standard(today: string): RecordData {
  return {
    mode: 'stocks',
    start: today,
    currency: 'AUD',
    capital: 0,
    monthly: 0,
    first: 100 / 6,
    periods: 5,
    weights: { SPY: 100 },
    stress: 40,
    fraction: true,
    fee: 0.1,
    threshold: 4,
    vix: 30,
    draw: 12,
    drift: 8,
    fallback: 0,
    events: [],
  }
}
const tips: Record<string, string> = {
  pause: '暂缓操作，先核对',
  partial: '可比较提前投入',
  review: '市场有变化，建议复核',
  keep: '按原计划等待',
  now: '按计划分配',
  done: '本次计划已完成',
}
function MoneyField({
  label,
  name,
  value,
  onChange,
  disabled,
  hint,
  required = false,
  large = false,
}: {
  label: string
  name: string
  value: string
  onChange: (x: string) => void
  disabled?: boolean
  hint: string
  required?: boolean
  large?: boolean
}) {
  return (
    <label className={large ? 'fs-large' : ''}>
      {label}
      <input
        name={name}
        inputMode="decimal"
        autoComplete="off"
        required={required}
        disabled={disabled}
        value={value}
        placeholder={hint}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  )
}
function Advice({
  v,
  preview,
  record,
  more,
}: {
  v: RecordData
  preview: boolean
  record?: (x: RecordData) => void
  more?: (i: number) => void
}) {
  const p = v.profile,
    f = v.focus,
    code = p.currency,
    fmt = (n: number) => currency(n, code)
  const next = v.calendar.find((a: RecordData) => !a.done && a.i !== f?.i)
  const waiting = f && f.day > v.today && !f.advance
  const missingPrice = !v.fx || v.alerts.some((a: RecordData) => a.key === 'stale')
  const warning = v.alerts.find((a: RecordData) => a.risk)
  const plan = v.orders.filter((x: RecordData) => x.qty > 0)
  const suggestion = plan.length === 1 && plan[0].t === 'SPY'
  const danger = !!warning || v.action === 'pause'
  const monthly = v.calendar.find((a: RecordData) => a.i === 1)?.base || 0
  const firstPreview = preview && !v.started
  const defaultSplit = Math.abs(p.first - 100 / (p.periods + 1)) < 0.00001
  return (
    <>
      <div className="fs-numbers">
        <div>
          <small>{preview ? '可投资本金' : '总资产'}</small>
          <b>{fmt(preview ? p.capital : v.total)}</b>
        </div>
        <div>
          <small>
            {!f
              ? '待投入'
              : firstPreview
                ? '首笔投入'
                : missingPrice
                  ? '本期计划'
                  : waiting
                    ? '下期可投'
                    : f.advance
                      ? '已安排提前'
                      : f.paid
                        ? '本期还可投'
                        : f.i === 0
                          ? '首笔投入'
                          : '本期可投'}
          </small>
          <b>{fmt(firstPreview ? v.summary.first : missingPrice ? f?.left : v.limit)}</b>
        </div>
        <div>
          <small>
            {firstPreview ? '下月预计投入' : next ? agenda(next.day) + ' 计划' : '下期计划'}
          </small>
          <b>{firstPreview ? fmt(monthly) : next ? fmt(next.left) : '—'}</b>
        </div>
      </div>
      {firstPreview && (
        <p className="fs-muted">
          {p.first === 100
            ? '本金一次投入。'
            : defaultSplit
              ? '本金分 ' + (p.periods + 1) + ' 次，每月等额投入。'
              : '首投后，剩余本金分 ' + p.periods + ' 个月投入。'}
          {p.monthly > 0 ? '从下月起每月另加 ' + fmt(p.monthly) + '，到账后才可用。' : ''}
        </p>
      )}
      <div className="fs-title">
        <h2>{!f ? '投资进度' : danger ? '计划预览' : waiting ? '下次买什么' : '买入参考'}</h2>
        {f && <small>{f.day} · 纽约</small>}
      </div>
      {danger && (
        <p className="fs-warn">
          {warning?.text ||
            (f?.pending ? '确认追加资金到账后可更新清单。' : '暂时没有可买入的数量。')}
        </p>
      )}
      {!f && <p className="fs-muted">没有待执行的期次。你可以查看持仓或复盘。</p>}
      {f && !plan.length && (
        <p className="fs-muted">
          {Object.entries(p.weights as Mix)
            .filter(([, n]) => n > 0)
            .map(([t, n]) => t + ' ' + n + '%')
            .join(' · ')}
          {!missingPrice && v.limit > 0
            ? '。本期金额不足以买入所选单位，可调整金额或交易单位。'
            : ''}
        </p>
      )}
      {f && !!f.pending && (
        <div className="fs-between fs-msg">
          <span>{fmt(f.pending)} 追加资金待到账</span>
          {record && (
            <button onClick={() => record({ kind: 'deposit', amount: f.pending })}>
              确认入金
            </button>
          )}
        </div>
      )}
      {plan.map((o: RecordData) => {
        const q = v.book[o.t]
        return (
          <div key={o.t} className="fs-order">
            <div className="mk-share">
              <StockIcon ticker={o.t} />
              <span>
                <b>{o.t}</b> <span>{assets[o.t]}</span>
                <small>
                  {q.live ? q.quote.time.slice(11, 16) + ' ET' : q.date + ' 收盘'} ·{' '}
                  {currency(q.price, 'USD')}
                </small>
              </span>
            </div>
            <div>
              <b>{fmt(o.cost)}</b>
              <small>约 {o.qty} 股</small>
            </div>
            {record && (
              <button
                className="fs-link"
                onClick={() =>
                  record({
                    kind: 'buy',
                    qty: o.qty,
                    price: q.price,
                    fee: o.fee,
                    slot: f.i,
                    ticker: o.t,
                  })
                }
              >
                我已买入
              </button>
            )}
          </div>
        )
      })}
      {f && plan.length > 0 && (
        <p className="fs-muted">
          {suggestion && preview && p.weights.SPY === 100
            ? 'SPY 为示例，可在「调整方案」里更换。'
            : plan.length > 1 || p.weights.SPY !== 100
              ? '按目标比例优先补足低配标的。'
              : ''}
          已按 {p.fee}% 估算费用。{code === 'AUD' ? '1 AUD ≈ ' + v.fx + ' USD。' : ''}
        </p>
      )}
      {!preview && (
        <div className="fs-status">
          <div>
            <b>{tips[v.action]}</b>
            <small>
              {v.action === 'partial' || v.action === 'review'
                ? v.alerts.find(
                    (n: RecordData) => n.key.startsWith('early') || n.key.startsWith('close'),
                  )?.text || '打开本期详情，比较维持和提前投入。'
                : v.action === 'pause'
                  ? '请确认数据和风险后再决定。'
                  : v.paused
                    ? '提醒已暂停'
                    : '提醒已开启 · 需保持本机服务运行'}
            </small>
          </div>
          <button
            onClick={() =>
              more?.(
                v.action === 'partial' || v.action === 'review' || v.action === 'pause' ? 0 : 3,
              )
            }
          >
            查看详情 →
          </button>
        </div>
      )}
    </>
  )
}
function Editor({
  saved,
  now,
  finish,
  exit,
}: {
  saved?: RecordData
  now: string
  finish: (x: any) => void
  exit: () => void
}) {
  const old = saved?.profile,
    locked = !!saved?.started
  const [base, setBase] = useState<RecordData>(() => old || standard(now))
  const [money, setMoney] = useState(old ? String(old.capital) : '')
  const [extra, setExtra] = useState(old?.monthly ? String(old.monthly) : '')
  const [first, setFirst] = useState(
    old && Math.abs(old.first - 100 / (old.periods + 1)) > 0.00001
      ? String(cents((old.first * old.capital) / 100))
      : '',
  )
  const [result, preview] = useState<any>(),
    [busy, lock] = useState(false),
    [msg, error] = useState('')
  const [advanced, expand] = useState(!!old),
    [custom, customize] = useState(
      !!old && Object.values(old.weights).filter((n) => !!n).length > 1,
    )
  const [event, modify] = useState({ day: '', title: '' })
  const fund = parse(money),
    monthly = parse(extra),
    initial = first.trim() === '' ? fund / (base.periods + 1) : parse(first)
  const change = (p: RecordData) => {
    setBase({ ...base, ...p })
    error('')
  }
  const toggle = (weights: Mix) => change({ weights })
  const total = (Object.values(base.weights) as number[]).reduce((a, b) => a + b, 0)
  const fmt = (n: number) => currency(n, base.currency)
  const value = (label: string, key: string) => (
    <label key={key}>
      {label}
      <input
        type="number"
        min="0"
        step="any"
        value={base[key] ?? ''}
        onChange={(e) => change({ [key]: e.target.value === '' ? '' : Number(e.target.value) })}
      />
    </label>
  )
  async function submit(ev: React.FormEvent) {
    ev.preventDefault()
    if (busy) return
    if (![fund, monthly, initial].every(Number.isFinite))
      return error('金额请用数字，最多保留两位小数。')
    if (!(fund >= 1 && fund <= 1e10 && monthly >= 0 && monthly <= 1e10))
      return error('本金请输入至少 1 元，每月追加可填 0。')
    if (!(initial > 0 && initial <= fund && cents(initial) > 0))
      return error('首投金额要大于 0，且不超过本金。')
    if (Math.abs(total - 100) > 0.0001) return error('请把投资比例加到 100%。')
    const profile = {
      ...base,
      capital: cents(fund),
      monthly: cents(monthly),
      first: locked ? old.first : Math.min(100, (initial / fund) * 100),
    }
    error('')
    lock(true)
    try {
      const response = await api('/api/' + (result ? 'save' : 'preview'), {
        data: profile,
        rev: saved?.rev || 0,
      })
      if (result) finish(response)
      else preview(response)
      focusPlan()
    } catch (e) {
      error((e as Error).message)
    } finally {
      lock(false)
    }
  }
  return (
    <form
      className={'folio-sheet fs-start' + (!result && !advanced ? ' mk-quick' : '')}
      onSubmit={submit}
    >
      {result ? (
        <>
          <div className="fs-between">
            <h1>你的投资方案</h1>
            <button
              type="button"
              onClick={() => {
                preview(null)
                expand(true)
                focusPlan()
              }}
            >
              调整方案
            </button>
          </div>
          <Advice v={result} preview />
          <button className="fs-cta" disabled={busy}>
            {saved ? '保存修改' : '保存计划并开启提醒'}
          </button>
          <p className="fs-muted fs-center">按所选规则试算，保存不会下单。</p>
        </>
      ) : (
        <>
          <div className="fs-between">
            <h1>{saved ? '调整投资计划' : '你准备投多少钱？'}</h1>
            <select
              aria-label="投资币种"
              value={base.currency}
              disabled={locked}
              onChange={(e) => change({ currency: e.target.value })}
            >
              <option value="AUD">AUD 澳元</option>
              <option value="USD">USD 美元</option>
            </select>
          </div>
          <div className="fs-entry mk-inputs">
            <MoneyField
              large
              label="可投资本金"
              name="capital"
              value={money}
              onChange={setMoney}
              disabled={locked}
              hint="输入可投资金额"
              required
            />
            <MoneyField
              label="每月追加（可选）"
              name="monthly"
              value={extra}
              onChange={setExtra}
              hint="0"
            />
            <button
              type="button"
              className="fs-link"
              aria-expanded={advanced}
              onClick={() => {
                expand(!advanced)
                if (!advanced) focusPlan()
              }}
            >
              {advanced ? '收起选项 ↑' : '自选股票和投入节奏 ↓'}
            </button>
            {advanced && (
              <div className="fs-settings">
                <div className="fs-pair">
                  <MoneyField
                    label="首投金额（可选）"
                    name="initial"
                    value={first}
                    onChange={setFirst}
                    disabled={locked}
                    hint={fund > 0 ? '默认 ' + fmt(cents(fund / (base.periods + 1))) : '默认等分'}
                  />
                  <label>
                    剩余本金分几个月投
                    <select
                      name="periods"
                      disabled={locked}
                      value={base.periods}
                      onChange={(e) => change({ periods: Number(e.target.value) })}
                    >
                      {Array.from({ length: 36 }, (_, i) => i + 1).map((n) => (
                        <option key={n} value={n}>
                          {n} 个月
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {locked && (
                  <small>已有交易或期次安排，本金和原分期固定。新资金请用入金记录。</small>
                )}
                <label>
                  投资标的
                  <select
                    name="mix"
                    value={
                      custom
                        ? 'custom'
                        : tickerNames.find((t) => base.weights[t] === 100) || 'custom'
                    }
                    onChange={(e) => {
                      const v = e.target.value
                      customize(v === 'custom')
                      if (v !== 'custom') toggle({ [v]: 100 })
                    }}
                  >
                    {tickerNames.map((t) => (
                      <option key={t} value={t}>
                        {t} · {assets[t]}
                      </option>
                    ))}
                    <option value="custom">多只股票 / ETF 自选比例</option>
                  </select>
                </label>
                {custom && (
                  <>
                    <div className="fs-weights">
                      {tickerNames.map((t) => (
                        <label key={t}>
                          <span className="mk-ticker">
                            <StockIcon ticker={t} />
                            {t} %
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
                            step="any"
                            min="0"
                            max="100"
                            name={t}
                            value={base.weights[t] ?? ''}
                            onChange={(e) =>
                              toggle({ ...base.weights, [t]: Number(e.target.value) })
                            }
                          />
                        </label>
                      ))}
                    </div>
                    <small>
                      比例合计 {total.toFixed(1)}%　{total === 100 ? '' : '应为 100%'}
                    </small>
                  </>
                )}
                <details>
                  <summary>交易和提醒设置</summary>
                  <div className="fs-pair">
                    <label>
                      起始日 · 纽约
                      <input
                        type="date"
                        value={base.start}
                        disabled={locked}
                        onChange={(e) => change({ start: e.target.value })}
                      />
                    </label>
                    <label>
                      交易单位
                      <select
                        value={base.fraction ? 'y' : 'n'}
                        onChange={(e) => change({ fraction: e.target.value === 'y' })}
                      >
                        <option value="y">允许碎股</option>
                        <option value="n">仅整股</option>
                      </select>
                    </label>
                    {value('交易费率 %', 'fee')}
                    {base.currency === 'AUD' && value('备用汇率 · AUD/USD', 'fallback')}
                    {value('单日价格异动 %', 'threshold')}
                    {value('VIX 上限', 'vix')}
                    {value('组合亏损 %', 'draw')}
                    {value('超配百分点', 'drift')}
                  </div>
                  <div className="fs-pair">
                    <label>
                      事件日期
                      <input
                        type="date"
                        value={event.day}
                        onChange={(e) => modify({ ...event, day: e.target.value })}
                      />
                    </label>
                    <label>
                      事件名称
                      <input
                        value={event.title}
                        maxLength={70}
                        onChange={(e) => modify({ ...event, title: e.target.value })}
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    disabled={!event.day || !event.title}
                    onClick={() => {
                      change({ events: [...base.events, event] })
                      modify({ title: '', day: '' })
                    }}
                  >
                    添加事件
                  </button>
                  {base.events.map((x: RecordData, i: number) => (
                    <div className="fs-between" key={i}>
                      {x.day}　{x.title}
                      <button
                        type="button"
                        onClick={() =>
                          change({ events: base.events.filter((_: any, j: number) => j !== i) })
                        }
                      >
                        移除
                      </button>
                    </div>
                  ))}
                </details>
              </div>
            )}
          </div>
          <button className="fs-cta" disabled={busy}>
            {busy ? '计算中…' : '查看投资建议 →'}
          </button>
          {saved ? (
            <button type="button" className="fs-back" onClick={exit}>
              取消
            </button>
          ) : (
            <p className="fs-muted fs-center">
              {!advanced
                ? '默认分 6 次投入，以标普 500 ETF（SPY）为例。'
                : '点击预览后可以继续调整。'}
            </p>
          )}
        </>
      )}
      {msg && (
        <p className="fs-warn" role="alert">
          {msg}
        </p>
      )}
    </form>
  )
}
function Start({
  more,
  active,
  ready,
  showEdit,
  editing,
}: {
  more: (n: number) => void
  active: boolean
  ready: (x: boolean) => void
  showEdit: (x: boolean) => void
  editing: boolean
}) {
  const [state, set] = useState<any>(),
    [err, warn] = useState(''),
    [busy, lock] = useState(false),
    [deal, record] = useState<RecordData | null>(null)
  const seq = useRef(0)
  async function reload() {
    const n = ++seq.current
    try {
      const result = await api('/api')
      if (seq.current === n) {
        set(result)
        warn('')
      }
    } catch {
      if (seq.current === n) warn('未连接本机服务，请双击「启动投资助手.command」重新打开。')
    }
  }
  useEffect(() => {
    if (state) ready(state.exists)
  }, [state?.exists])
  useEffect(() => {
    if (active && !editing && !deal && !busy) {
      reload()
      const timer = setInterval(reload, 30000)
      return () => {
        clearInterval(timer)
        seq.current++
      }
    }
  }, [editing, !!deal, busy, active])
  async function commit(op: string, data: RecordData) {
    if (busy) return
    lock(true)
    warn('')
    try {
      set(await api('/api/' + op, { rev: state.rev, data }))
      record(null)
    } catch (e) {
      warn((e as Error).message)
    } finally {
      lock(false)
    }
  }
  function startTrade(row: RecordData) {
    record(row)
    focusPlan()
  }
  const editor = state && (!state.exists || editing)
  return (
    <Markets account={state?.exists ? state : undefined} active={active}>
      {!state ? (
        <div className="folio-sheet">
          {err || '正在打开投资计划…'}
          {err && <button onClick={reload}>重新连接</button>}
        </div>
      ) : editor ? (
        <Editor
          key={state.rev}
          now={state.today}
          saved={state.exists ? state : undefined}
          finish={(s) => {
            set(s)
            showEdit(false)
          }}
          exit={() => showEdit(false)}
        />
      ) : deal ? (
        <div className="pl fs-trade">
          {err && (
            <p role="alert" className="fs-warn">
              {err}
            </p>
          )}
          <Trade
            v={state}
            initial={deal}
            call={commit}
            busy={busy}
            exit={() => {
              warn('')
              record(null)
            }}
          />
        </div>
      ) : (
        <section className="folio-sheet mk-saved">
          <div className="fs-between">
            <h1>我的投资计划</h1>
            <button
              onClick={() => {
                if (state.profile.mode === 'stocks') {
                  showEdit(true)
                  focusPlan()
                } else more(5)
              }}
            >
              <Glyph name="SlidersHorizontal" size={16} />
              调整计划
            </button>
          </div>
          {err ? (
            <p role="alert" className="fs-warn">
              {err}
              <button onClick={reload}>重新连接</button>
            </p>
          ) : (
            <Advice v={state} preview={false} record={startTrade} more={more} />
          )}
          <div className="fs-links">
            <button onClick={() => more(1)}>
              <Glyph name="CalendarDays" size={17} />
              投资日历
            </button>
            <button onClick={() => more(2)}>
              <Glyph name="Wallet" size={17} />
              持仓与成交
            </button>
          </div>
        </section>
      )}
    </Markets>
  )
}
export function Simple({
  logo,
  research,
  dark,
  toggleTheme,
}: {
  logo: React.ReactNode
  research: () => void
  dark: boolean
  toggleTheme: () => void
}) {
  const [page, show] = useState(location.hash === '#expenses' ? 'spend' : 'home')
  const [editing, edit] = useState(false),
    [saved, ready] = useState(false)
  const moreRef = useRef<HTMLDetailsElement>(null)
  function navigate(next: string) {
    if (next !== 'home' && next !== 'spend') edit(false)
    if (moreRef.current) moreRef.current.open = false
    show(next)
    window.history.replaceState(null, '', next === 'spend' ? '#expenses' : '#plan')
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    const close = (e: Event) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node))
        moreRef.current.open = false
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && moreRef.current) moreRef.current.open = false
    }
    document.addEventListener('click', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('click', close)
      document.removeEventListener('keydown', esc)
    }
  }, [])
  const more = (i: number) => navigate(String(i))
  return (
    <div className="folio-simple">
      <div className="fs-header">
        <div>
          <button className="mk-brand" aria-label="Folio 首页" onClick={() => navigate('home')}>
            {logo}
          </button>
          <div className="fs-navigation">
            <button
              aria-current={page === 'home' ? 'page' : undefined}
              onClick={() => navigate('home')}
            >
              股票投资
            </button>
            <button
              aria-current={page === 'spend' ? 'page' : undefined}
              onClick={() => navigate('spend')}
            >
              日常收支
            </button>
            <details ref={moreRef}>
              <summary>
                更多 <Glyph name="ChevronDown" size={15} />
              </summary>
              <div>
                {saved &&
                  ['本期详情', '投资日历', '持仓与成交', '行情与提醒', '效果复盘'].map(
                    (label, i) => (
                      <button key={i} onClick={() => more(i)}>
                        {label}
                      </button>
                    ),
                  )}
                <button onClick={research}>历史分析与模拟 ↗</button>
              </div>
            </details>
          </div>
          <div className="mk-tools">
            {page === 'home' && (
              <button className="mk-jump" onClick={focusPlan}>
                <Glyph name="CalendarDays" size={16} />
                {saved ? '我的计划' : '制定计划'}
              </button>
            )}
            {saved && (
              <button aria-label="查看行情与提醒" title="行情与提醒" onClick={() => more(3)}>
                <Glyph name="Bell" size={19} />
              </button>
            )}
            <button
              title={dark ? '浅色外观' : '深色外观'}
              aria-label={dark ? '切换浅色' : '切换深色'}
              onClick={toggleTheme}
            >
              <Glyph name={dark ? 'Sun' : 'Moon'} size={19} />
            </button>
          </div>
        </div>
      </div>
      <main
        className={page === 'home' ? 'mk-main' : page === 'spend' ? 'fs-main' : 'wrap fs-deep'}
      >
        {(page === 'home' || page === 'spend') && (
          <div hidden={page !== 'home'}>
            <Start
              active={page === 'home'}
              editing={editing}
              showEdit={edit}
              ready={ready}
              more={more}
            />
          </div>
        )}
        {page === 'spend' ? (
          <Household />
        ) : page === 'home' ? null : (
          <>
            <button className="fs-link" onClick={() => navigate('home')}>
              ← 返回股票投资
            </button>
            <Plan key={page} initial={Number(page)} back={() => navigate('home')} />
          </>
        )}
      </main>
    </div>
  )
}
