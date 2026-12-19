import { StockIcon } from './Marks'
import React, { useEffect, useRef, useState } from 'react'
import { history } from './engine'
const symbols = ['SPY', 'QQQM', 'SMH', 'NVDA', 'MSFT', 'GOOGL', 'AMD']
type Item = Record<string, any>
const money = (n: number, d = 2) =>
  n == null
    ? '—'
    : (n < 0 ? '−' : '') +
      '$' +
      Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
const pct = (x: number) => (x == null ? '—' : (x > 0 ? '+' : '') + x.toFixed(2) + '%')
const phases: Record<string, string> = {
  regular: '盘中',
  pre: '盘前',
  after: '盘后',
  closed: '休市',
}
const kinds: Record<string, string> = {
  buy: '买入',
  sell: '卖出',
  deposit: '入金',
  withdraw: '出金',
  dividend: '股息或利息',
}
const plans = ['本期安排', '资金日历', '持仓与成交', '行情与提醒', '效果复盘', '计划设置']
const messages: Record<string, string[]> = {
  partial: ['可复核提前 40%', '持仓连续下跌且低于目标。下方列出金额与风险，确认前不改变原安排。'],
  pause: ['先复核', '存在行情、事件或资金风险。清单仅供核算，先看复核提示。'],
  keep: ['维持原计划', '未触发需要提前处理的规则，等到计划日再核对。'],
  review: ['比较提前方案', '收盘指标触发复核。可以维持原计划，也可以比较提前投入的影响。'],
  now: ['核对买入清单', '金额按实际现金和目标比例计算。成交后请逐笔记账。'],
  done: ['本期已结束', '请在资金日历查看后续安排。'],
}
const dft = (today: string) => ({
  start: today,
  currency: 'AUD',
  capital: '',
  income: '',
  expense: '',
  months: 6,
  near: 0,
  opportunity: 0,
  monthly: 0,
  horizon: 5,
  loss: '',
  stress: 40,
  periods: 6,
  first: 14.285714285714286,
  fee: 0.1,
  threshold: 4,
  vix: 30,
  draw: 12,
  drift: 8,
  fraction: true,
  weights: { SPY: 100 },
  fallback: 0,
  events: [],
})
function num(n: any) {
  return n === '' ? '' : Number(n)
}
function Field({
  label,
  k,
  obj,
  patch,
  disabled = false,
  kind = 'number',
}: {
  label: string
  k: string
  obj: Item
  patch: (x: Item) => void
  disabled?: boolean
  kind?: string
}) {
  return (
    <label>
      {label}
      <input
        name={k}
        type={kind}
        min={kind === 'number' ? 0 : undefined}
        step="any"
        disabled={disabled}
        value={obj[k] ?? ''}
        onChange={(e) => patch({ [k]: kind === 'number' ? num(e.target.value) : e.target.value })}
      />
    </label>
  )
}
function Table({ cols, children }: { cols: string; children: React.ReactNode }) {
  return (
    <div className="pl-table">
      <table>
        <thead>
          <tr>
            {cols.split('|').map((c, i) => (
              <th key={i}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}
function Stats({ pairs }: { pairs: any[][] }) {
  return (
    <div className="pl-stats">
      {pairs.map(([a, b, c]) => (
        <div key={a}>
          <small>{a}</small>
          <strong>{b}</strong>
          {c && <small>{c}</small>}
        </div>
      ))}
    </div>
  )
}
function Profile({
  base,
  existing,
  fixed,
  call,
  exit,
  busy,
}: {
  base: Item
  existing: boolean
  fixed: boolean
  call: any
  exit: any
  busy: boolean
}) {
  const [p, set] = useState<Item>(base),
    [preview, show] = useState<any>(),
    [event, eventSet] = useState({ day: '', title: '' })
  const patch = (a: Item) => {
    set({ ...p, ...a })
    show(null)
  }
  const field = (l: string, k: string, disable = false, kind = 'number') => (
    <Field key={k} label={l} k={k} obj={p} patch={patch} disabled={disable} kind={kind} />
  )
  const total = symbols.reduce((s, t) => s + (Number(p.weights[t]) || 0), 0)
  const safe = Number(p.expense) * p.months + Number(p.near),
    limit = Math.min(
      Math.max(0, p.capital - safe - p.opportunity),
      p.stress ? (p.loss * 100) / p.stress : 0,
    )
  const weights = (w: Item) => patch({ weights: w })
  const choose = (v: number) => patch({ first: v })
  const count = Math.max(1, Number(p.periods)),
    even = 100 / (count + 1)

  return (
    <div className="pl-grid">
      <div>
        <section className="pl-card">
          <h2>{existing ? '修改计划' : '建立个人计划'}</h2>
          <p>
            只在本机记账。填写实际可用现金，生活保障、短期支出和机会金将从普通投资预算中扣除。所有金额均按记账币种填写。
          </p>
          <div className="pl-fields">
            <label>
              记账币种
              <select
                value={p.currency}
                disabled={existing}
                onChange={(e) => patch({ currency: e.target.value })}
              >
                <option>AUD</option>
                <option>USD</option>
              </select>
            </label>
            {field('起点 · 纽约日期', 'start', existing, 'date')}
            {field('初始现金', 'capital', existing)}
            {field('月净收入（无则填 0）', 'income')}
            {field('每月支出含还贷', 'expense')}
            {field('应急金覆盖月数', 'months')}
            {field('近期用款及其他预留', 'near')}
            {field('单独保留的机会金', 'opportunity')}
            {field('预计投资年数', 'horizon')}
            {field('能承受的亏损金额', 'loss')}
            {field('假设股价下跌 %', 'stress')}
            {field('每月新增投入意向', 'monthly')}
            {p.currency === 'AUD' && field('备用汇率 · 1 AUD 换 USD（0 不启用）', 'fallback')}
          </div>
          <p>
            股票预算上限取可动用本金和「可承受亏损 ÷
            假设跌幅」中较小值。压力情景不能保证最大损失。已有持仓可把起始日设在首次成交日，按原始资金和交易顺序补录。
          </p>
        </section>
        <section className="pl-card">
          <h2>投入节奏</h2>
          <p>
            先投入下方比例，余款平均分摊至之后各月。新增月投入按结余封顶，每期要确认到账。持仓达到压力上限后暂停增加敞口。
          </p>
          <div className="pl-fields">
            {field('后续分批月数 · 1–36', 'periods', fixed)}
            {field('首次投入占股票预算 %', 'first', fixed)}
            {field('单边费率 %', 'fee')}
            <label>
              券商交易单位
              <select
                value={p.fraction ? 'y' : 'n'}
                onChange={(e) => patch({ fraction: e.target.value === 'y' })}
              >
                <option value="y">允许碎股</option>
                <option value="n">仅整股</option>
              </select>
            </label>
          </div>
          <p>
            在风险预算内，按每期相等试算首投 {money((limit * even) / 100)}，后续 {count}{' '}
            个月每月本金 {money((limit * even) / 100)}。
            {p.horizon < 3
              ? '期限偏短，建议先核实流动资金。'
              : '均分可以分散单个入场日的影响，也可能错过上涨。'}
          </p>
          <div className="pl-row">
            {[
              [even, '均分'],
              [50, '先投一半'],
              [100, '一次投入'],
            ].map(([n, label]) => (
              <button key={label} disabled={fixed} onClick={() => choose(Number(n))}>
                {label} · {money((limit * Number(n)) / 100, 0)}
              </button>
            ))}
          </div>
          <h3>目标比例 · 合计 {total.toFixed(1)}%</h3>
          <p>
            下方是可编辑的计算示例。选定范围由你确认，系统只用新增资金补足低配部分，不自动卖出。
          </p>
          <div className="pl-row">
            <button onClick={() => weights({ SPY: 100 })}>标普 500 示例</button>
            <button onClick={() => weights({ SPY: 80, QQQM: 20 })}>宽基与科技示例</button>
            <button onClick={() => weights({})}>清空比例</button>
          </div>
          <div className="pl-fields weights">
            {symbols.map((t) => (
              <Field
                key={t}
                obj={p.weights}
                patch={(a) => weights({ ...p.weights, ...a })}
                k={t}
                label={t + ' %'}
              />
            ))}
          </div>
        </section>
        <section className="pl-card">
          <h2>复核条件</h2>
          <div className="pl-fields">
            {field('单日涨跌幅绝对值 %', 'threshold')}
            {field('VIX 收盘阈值', 'vix')}
            {field('相对净入金亏损 %', 'draw')}
            {field('超目标比例 · 百分点', 'drift')}
          </div>
          <h3>自定义事件</h3>
          <div className="pl-fields">
            <Field
              obj={event}
              patch={(a) => eventSet({ ...event, ...a })}
              k="day"
              label="纽约日期"
              kind="date"
            />
            <Field
              obj={event}
              patch={(a) => eventSet({ ...event, ...a })}
              k="title"
              label="事件或用款说明"
              kind="text"
            />
          </div>
          <button
            disabled={!event.day || !event.title}
            onClick={() => {
              patch({ events: [...p.events, event] })
              eventSet({ day: '', title: '' })
            }}
          >
            ＋ 加入计划
          </button>
          {p.events.map((item: Item, i: number) => (
            <p key={i}>
              {item.day}　{item.title}{' '}
              <button
                onClick={() =>
                  patch({ events: p.events.filter((_: Item, j: number) => i !== j) })
                }
              >
                移除
              </button>
            </p>
          ))}
        </section>
      </div>
      <div>
        <section className="pl-card pl-anchor">
          <small>{p.currency} · 计划估算</small>
          <h2>{money(limit)} 可配置</h2>
          <p>
            生活与近期预留　{money(safe)}
            <br />
            首次计划　{money((limit * p.first) / 100)}
            <br />
            之后每期本金　{money(p.periods ? (limit * (1 - p.first / 100)) / p.periods : 0)}
            <br />
            每月可新增　{money(Math.min(p.monthly, Math.max(0, p.income - p.expense)))}
          </p>
          <p>
            默认参数仅用于比较，请按自己的应急支出、期限和风险承受能力修改。起始日和币种保存后固定。修改计划会重算日历，已记账交易和最初的对照方案保留。
          </p>
          <div className="pl-row">
            <button disabled={busy} onClick={exit}>
              返回
            </button>
            <button
              className="primary"
              disabled={busy || Math.abs(total - 100) > 0.0001}
              onClick={async () => {
                const q = {
                  ...p,
                  weights: Object.fromEntries(symbols.map((t) => [t, Number(p.weights[t] || 0)])),
                }
                if (preview) await call('save', q)
                else {
                  const v = await call('preview', q)
                  if (v) show(v)
                }
              }}
            >
              {preview ? '确认并保存计划' : '预览下一期'}
            </button>
          </div>
          {preview && (
            <>
              <h3>
                {preview.focus?.day} · {messages[preview.action][0]}
              </h3>
              {preview.orders.map((o: Item) => (
                <p key={o.t}>
                  {o.t}　{money(o.cost)} · {o.qty} 股
                </p>
              ))}
              {preview.alerts.map((a: Item) => (
                <p key={a.key}>{a.text}</p>
              ))}
              <p>确认只保存计划，不发送买单。</p>
            </>
          )}
        </section>
      </div>
    </div>
  )
}
function Estimate({ v, items, trade }: { v: Item; items: Item[]; trade?: (x: Item) => void }) {
  return (
    <Table
      cols={
        '标的|现有 → 预计权重|目标|股价 USD|预计股数|含费支出 ' +
        v.profile.currency +
        (trade ? '|' : '')
      }
    >
      {items.map((o) => (
        <tr key={o.t}>
          <td>
            <b className="mk-ticker">
              <StockIcon ticker={o.t} />
              {o.t}
            </b>
          </td>
          <td>
            {o.weight.toFixed(1)} → {o.next.toFixed(1)}%
          </td>
          <td>{v.profile.weights[o.t]}%</td>
          <td>
            {money(v.book[o.t].price)}
            <small>
              {v.book[o.t].live
                ? v.book[o.t].quote.time.slice(11, 16) + ' ET'
                : v.book[o.t].date + ' 收盘'}
            </small>
          </td>
          <td>{o.qty}</td>
          <td>{money(o.cost)}</td>
          {trade && (
            <td>
              <button disabled={!o.qty} onClick={() => trade(o)}>
                记成交
              </button>
            </td>
          )}
        </tr>
      ))}
    </Table>
  )
}
export function Trade({
  v,
  initial,
  call,
  exit,
  busy,
}: {
  v: Item
  initial: Item
  call: any
  exit: any
  busy: boolean
}) {
  const [e, set] = useState<Item>({
    kind: 'buy',
    day: v.today,
    ticker: 'SPY',
    slot: v.focus?.i ?? -1,
    qty: '',
    price: '',
    fee: 0,
    fx: v.fx || '',
    note: '',
    ...initial,
  })
  const update = (a: Item) => set({ ...e, ...a }),
    field = (l: string, k: string, kind = 'number') => (
      <Field obj={e} patch={update} k={k} label={l} kind={kind} />
    )
  const trade = ['buy', 'sell'].includes(e.kind),
    aud = v.profile.currency === 'AUD'
  const flow = trade
    ? ((e.kind === 'buy' ? -1 : 1) * e.price * e.qty) / (aud ? e.fx : 1) - e.fee
    : (e.kind === 'withdraw' ? -1 : 1) * e.amount
  return (
    <section className="pl-card">
      <h2>按券商回单记账 · {v.profile.currency}</h2>
      <p>
        只登记已发生的交易。请用实际成交价和手续费替换估算值。对于提前买入，关联原定期次可抵扣当月预算。
      </p>
      <div className="pl-fields">
        <label>
          操作
          <select name="kind" value={e.kind} onChange={(a) => update({ kind: a.target.value })}>
            {Object.entries(kinds).map(([k, n]) => (
              <option key={k} value={k}>
                {n}
              </option>
            ))}
          </select>
        </label>
        {field('纽约成交 / 到账日', 'day', 'date')}
        {trade ? (
          <>
            <label>
              标的
              <select
                value={e.ticker}
                onChange={(a) => update({ ticker: a.target.value, price: '', qty: '' })}
              >
                {symbols.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </label>
            {field('实际数量', 'qty')}
            {field('每股成交价 · USD', 'price')}
            {field('实际手续费 · ' + v.profile.currency, 'fee')}
            {aud && field('实际汇率 · 1 AUD 换 USD', 'fx')}
            {e.kind === 'buy' && (
              <label>
                抵扣期次
                <select value={e.slot} onChange={(a) => update({ slot: Number(a.target.value) })}>
                  <option value={-1}>计划外 / 历史持仓</option>
                  {v.calendar
                    .filter((a: Item) => !a.done)
                    .map((a: Item) => (
                      <option value={a.i} key={a.i}>
                        {a.day} · 余 {money(a.left)}
                      </option>
                    ))}
                </select>
              </label>
            )}
          </>
        ) : (
          field('金额 · ' + v.profile.currency, 'amount')
        )}
        {field('备注（可选）', 'note', 'text')}
      </div>
      <p>
        预计现金变动　{Number.isFinite(flow) ? money(flow) : '—'}　记账后余额　
        {Number.isFinite(flow) ? money(v.ledger.balance + flow) : '—'}
      </p>
      <div className="pl-row">
        <button onClick={exit}>取消</button>
        <button
          className="primary"
          disabled={busy || !Number.isFinite(flow)}
          onClick={() => call('entry', e)}
        >
          确认已发生并记账
        </button>
      </div>
    </section>
  )
}
export async function api(url: string, body?: any) {
  const r = await fetch(url, {
    cache: 'no-store',
    headers: { 'X-Folio': 'local', 'Content-Type': 'application/json' },
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
  })
  const a = await r.json()
  if (!r.ok) throw Error(a.error || '请重启投资助手服务')
  return a
}
function Alerts({ v }: { v: Item }) {
  return (
    <section className="pl-card">
      <h2>需要复核 · {v.alerts.length}</h2>
      {v.alerts.length === 0 ? (
        <p>当前未触发设定的复核规则。</p>
      ) : (
        v.alerts.map((a: Item) => (
          <p className={'pl-note ' + (a.risk ? 'flag' : '')} key={a.key}>
            {a.text}
          </p>
        ))
      )}
      {(!v.cpi || v.missing.length > 0) && <p>部分数据未核实，见「行情与提醒」。</p>}
    </section>
  )
}
function archive(v: Item) {
  const weights = v.profile.weights,
    ds = history.dates
  const w = Object.keys(weights).filter((t) => weights[t] > 0)
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)

  const prices = (i: number, j: number) =>
    sum(w.map((t) => ((history.closes[t][j] / history.closes[t][i]) * weights[t]) / 100)) - 1
  const sessions = Math.min(
    60,
    Math.max(
      1,
      Math.round(
        (((Date.parse(v.focus?.day || v.today) - Date.parse(v.today)) / 86400000) * 5) / 7,
      ),
    ),
  )
  const outcomes = ds
    .slice(0, ds.length - sessions)
    .map((_, i) => prices(i, i + sessions))
    .sort((a, b) => a - b)
  return {
    sessions,
    avg: sum(outcomes) / outcomes.length,
    low: outcomes[Math.floor(outcomes.length * 0.1)],
    freq: outcomes.filter((x) => x > 0).length / outcomes.length,
    n: ds.length - sessions,
  }
}
export function Plan({ initial = 0, back }: { initial?: number; back?: () => void } = {}) {
  const [v, set] = useState<any>(null),
    [demo, example] = useState(false),
    [create, newPlan] = useState(false),
    [tab, select] = useState(initial)
  const [loading, lock] = useState(false),
    [error, err] = useState(''),
    [form, entry] = useState<Item | null>(null)
  const [slot, pick] = useState<number | undefined>(),
    [later, postpone] = useState(''),
    [topic, setTopic] = useState('')
  const local = location.hostname === '127.0.0.1' && location.protocol === 'http:'
  const seq = useRef(0),
    active = useRef(false)
  const url = (d: boolean, i?: number) =>
    '?demo=' + (d ? 1 : 0) + (i === undefined ? '' : '&slot=' + i)
  function go(i: number) {
    select(i)
    entry(null)
    newPlan(false)
    err('')
    postpone('')
    window.scrollTo(0, 0)
  }
  async function sync(d = demo, i = slot) {
    if (!local || active.current) return
    const id = ++seq.current
    try {
      let data = await api('/api' + url(d, i))
      if (data.exists === false && !d) {
        d = true
        data = await api('/api?demo=1')
      }
      if (id !== seq.current) return
      set(data)
      example(d)
      pick(i)
      err((old) => (old.startsWith('连接已断开') ? '' : old))
    } catch {
      if (id === seq.current)
        err('连接已断开。请双击「启动投资助手.command」并刷新。当前显示的旧数据不能用于交易。')
    }
  }
  useEffect(() => {
    sync()
    const timer = setInterval(() => {
      if (!form && !create && tab !== 5) sync()
    }, 30000)
    return () => {
      clearInterval(timer)
      seq.current++
    }
  }, [demo, slot, !!form, create, tab])
  async function call(op: string, data: any = {}) {
    if (active.current) return
    const d = demo && !create
    active.current = true
    seq.current++
    lock(true)
    err('')
    try {
      const res = await api('/api/' + op + url(d), {
        data,
        rev: create ? 0 : v.rev,
        selected: ['entry', 'decision'].includes(op) ? null : slot,
      })
      if (op === 'preview') return res
      if (op === 'test') {
        window.alert(
          '已向 macOS 请求测试通知。若没收到横幅，请检查通知中心、脚本编辑器通知权限和专注模式。',
        )
        return
      }
      if (op === 'refresh') {
        set({ ...v, status: { ...v.status, checking: true } })
        setTimeout(() => sync(), 2500)
        return
      }
      set(res)
      example(d)
      postpone('')
      if (['entry', 'decision', 'save', 'resetDemo', 'undo'].includes(op)) {
        pick(undefined)
        go(op === 'entry' || op === 'undo' ? 2 : 0)
      }
      return res
    } catch (e) {
      err((e as Error).message)
      window.scrollTo(0, 0)
    } finally {
      lock(false)
      active.current = false
    }
  }
  async function exportFile(cal = false) {
    try {
      const r = await fetch('/export' + url(demo) + (cal ? '&calendar=1' : ''), {
        headers: { 'X-Folio': 'local' },
      })
      if (!r.ok) throw Error()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(await r.blob())
      a.download = 'Folio-' + (demo ? 'demo' : 'personal') + (cal ? '.ics' : '.json')
      a.click()
      setTimeout(() => URL.revokeObjectURL(a.href), 10000)
    } catch {
      err('导出失败，请检查本机连接。')
    }
  }
  if (!local)
    return (
      <div className="pl">
        <section className="pl-card">
          <h2>开启本机投资助手</h2>
          <p>
            打开 Folio
            文件夹，双击「启动投资助手.command」。新窗口会自动打开资金计划、实际成交和监测服务。保持终端开启即可接收提醒。
          </p>
          <p>离线版保留原有回测与模拟，不能访问个人账簿。</p>
          <a href="http://127.0.0.1:18764/#plan">已启动，打开我的计划 →</a>
        </section>
      </div>
    )
  if (!v)
    return (
      <div className="pl">
        <p>{error || '正在读取本机账簿…'}</p>
        {error && <button onClick={() => sync()}>重新连接</button>}
      </div>
    )
  const f = v.focus,
    p = v.profile,
    l = v.ledger,
    book = v.book,
    fx = v.fx,
    s = v.summary,
    act = messages[v.action],
    q = v.bench,
    st = v.status
  const before = f && !f.done && f.day > v.today
  const hist = before ? archive(v) : null
  const decide = (choice: string) => call('decision', { i: f.i, choice, date: later })
  const choose = (i?: number) => {
    pick(i)
    go(0)
    if (i !== undefined) sync(demo, i)
  }
  const open = (x: Item = {}) => {
    go(2)
    entry(x)
  }
  const note = error && (
    <div className="pl-error" role="alert">
      {error}
    </div>
  )
  if (create || tab === 5)
    return (
      <div className="pl">
        {note}
        <Profile
          base={create ? dft(v.today) : p}
          existing={!create}
          fixed={!create && l.rows.length > 0}
          call={call}
          busy={loading}
          exit={() => go(0)}
        />
      </div>
    )
  if (form)
    return (
      <div className="pl">
        {note}
        <Trade v={v} call={call} initial={form} busy={loading} exit={() => entry(null)} />
      </div>
    )
  return (
    <div className="pl">
      {note}
      <div className="pl-switch">
        <span>
          <i className={demo ? 'sample' : ''} />
          {demo ? '演示账户 · 试算不会写入个人账簿' : '投资计划 · 仅本机'}　
          <small>
            纽约 {v.stamp} · {phases[v.phase]} · {p.currency}
          </small>
        </span>
        <div className="pl-row">
          {back && !v.exists ? (
            <button onClick={back}>返回投资首页</button>
          ) : demo && !v.exists ? (
            <button
              className="primary"
              onClick={() => {
                go(0)
                newPlan(true)
              }}
            >
              建立我的计划 →
            </button>
          ) : (
            <button
              onClick={() => {
                go(0)
                sync(!demo, undefined)
              }}
            >
              {demo ? '返回个人账簿' : '打开独立演示'}
            </button>
          )}
          {demo && (
            <button disabled={loading} onClick={() => call('resetDemo')}>
              重置演示
            </button>
          )}
        </div>
      </div>
      <div className="pl-tabs">
        {plans.map((x, i) =>
          i === 5 && p.mode === 'stocks' ? null : (
            <button aria-pressed={tab === i} key={i} onClick={() => go(i)}>
              {x}
            </button>
          ),
        )}
      </div>
      {tab === 0 && (
        <>
          {st.feedError && (
            <p className="pl-note flag">自动检查异常，保留最近数据。请先核对「行情与提醒」。</p>
          )}
          <div className="pl-hero">
            <div>
              <small>
                {f?.day || v.today}　·　
                {f ? (f.i === 0 ? '首次投入' : '第 ' + f.i + ' 期') : '暂无待办'}　/　{p.currency}
              </small>
              <strong>{v.fx ? money(v.limit) : '—'}</strong>
              <span>
                {before && !f.advance
                  ? '下期预算预览，尚未到期'
                  : before
                    ? '已安排提前额度'
                    : '本期可用上限'}{' '}
                · 仅估算
              </span>
            </div>
            <div>
              <b>{act[0]}</b>
              <p>{act[1]}</p>
              <div className="pl-row">
                <button onClick={() => go(1)}>查看日历 →</button>
                <button onClick={() => open()}>＋ 登记回单</button>
                {slot !== undefined && <button onClick={() => choose()}>最近一期</button>}
              </div>
            </div>
          </div>
          <Stats
            pairs={[
              ['资产估值', money(v.total), '包含留存现金'],
              ['账面现金', money(l.balance), '不含预期收入'],
              p.mode === 'stocks'
                ? ['本期剩余', money(f?.left || 0), '含待到账的追加资金']
                : ['可动用现金', money(v.room), '扣除预留与压力限制'],
              ['实际净投入', money(l.net), '本金 ＋ 已确认净入金'],
            ]}
          />
          <div className="pl-grid">
            <div>
              <section className="pl-card">
                <h2>买入清单 · {f?.day || '尚未排期'}</h2>
                {f?.pending > 0 && (
                  <div className="pl-note flag">
                    本期有 {money(f.pending)} 尚未到账，已从可用额度中剔除。{' '}
                    <button onClick={() => open({ kind: 'deposit', amount: f.pending })}>
                      登记实际入金
                    </button>
                  </div>
                )}
                <p>
                  优先补低配持仓，超配部分不主动卖出。按{p.fee}% 费用和
                  {p.fraction ? '四位碎股' : '整股'}估算，余款留在现金。
                  {p.currency === 'AUD' ? '1 AUD ≈ ' + (fx ?? '—') + ' USD。' : ''}
                  价格取盘中有效报价或已完成交易日的收盘价。
                </p>
                {v.orders.length ? (
                  <Estimate
                    v={v}
                    items={v.orders}
                    trade={(o) =>
                      open({ ticker: o.t, qty: o.qty, price: book[o.t].price, fee: o.fee })
                    }
                  />
                ) : (
                  <p>没有可计算的买单。</p>
                )}
                {v.orders.length > 0 && (
                  <p>
                    预计合计 {money(v.orders.reduce((sum: number, o: Item) => sum + o.cost, 0))}
                    　下单后现金{' '}
                    {money(
                      l.balance - v.orders.reduce((sum: number, o: Item) => sum + o.cost, 0),
                    )}
                  </p>
                )}
                {f && (
                  <>
                    <p>
                      本期原额 {money(f.base)}　已买 {money(f.paid)}　剩余 {money(f.left)}　待入金{' '}
                      {money(f.pending)}
                    </p>
                    <div className="pl-row">
                      <button
                        disabled={loading}
                        onClick={() => decide(f.done ? 'reopen' : 'done')}
                      >
                        {f.done ? '重新开启' : '结束本期，余款留现金'}
                      </button>
                      {!f.done && (
                        <>
                          <input
                            type="date"
                            aria-label="延期日期"
                            min={v.today}
                            value={later}
                            onChange={(e) => postpone(e.target.value)}
                          />
                          <button disabled={!later || loading} onClick={() => decide('later')}>
                            延期
                          </button>
                        </>
                      )}
                    </div>
                  </>
                )}
              </section>
              {before && hist && (
                <section className="pl-card">
                  <h2>要提前投入吗？</h2>
                  <p>
                    三种情形共享同一期预算。压力损失按股票下跌 {p.stress}%
                    估算。选择方案只更新计划，实际成交后才扣减现金。
                  </p>
                  <Table cols="方案|提前投入|原日剩余|压力损失|安排">
                    {v.choices.map((a: Item, i: number) => (
                      <tr key={i}>
                        <td>{['维持', '提前 40%', '尽量提前'][i]}</td>
                        <td>{money(a.amount)}</td>
                        <td>{money(a.rest)}</td>
                        <td>{money(a.stress)}</td>
                        <td>
                          <button
                            disabled={loading || (!!i && (!a.amount || v.action === 'pause'))}
                            onClick={() => decide(['keep', 'partial', 'all'][i])}
                          >
                            选择
                          </button>
                        </td>
                      </tr>
                    ))}
                  </Table>
                  <details>
                    <summary>比较各方案的买入股数</summary>
                    {v.choices.slice(1).map((a: Item, i: number) => (
                      <div key={i}>
                        <h3>
                          {i ? '尽量提前' : '提前 40%'} · {money(a.amount)}
                        </h3>
                        <Estimate items={a.orders} v={v} />
                      </div>
                    ))}
                  </details>
                  <p>
                    按同一目标配比，过去 {hist.n} 个重叠区间持有 {hist.sessions}{' '}
                    个交易日的平均涨跌为 {pct(hist.avg * 100)}，其中 {Math.round(hist.freq * 100)}
                    % 上涨，较差的 10% 分界为 {pct(hist.low * 100)}。按距计划日折算，最多 60
                    天，未计费用和汇率。
                  </p>
                  <Table cols="方案|过去均值对应盈亏|较差 10% 分界">
                    {v.choices.map((a: Item, i: number) => (
                      <tr key={i}>
                        <td>{['维持', '提前 40%', '尽量提前'][i]}</td>
                        <td>{money(a.amount * hist.avg)}</td>
                        <td>{money(a.amount * hist.low)}</td>
                      </tr>
                    ))}
                  </Table>
                </section>
              )}
            </div>
            <div>
              <Alerts v={v} />
              {p.mode !== 'stocks' && (
                <section className="pl-card">
                  <h2>预算边界</h2>
                  <p>
                    生活及短期支出　{money(s.safe)}
                    <br />
                    机会金　{money(p.opportunity)}
                    <br />
                    股票风险预算　{s.limit == null ? '按投资本金' : money(s.limit)}
                    <br />
                    每月新增上限　{money(s.extra)}
                  </p>
                  <button onClick={() => go(5)}>调整计划 →</button>
                </section>
              )}
            </div>
          </div>
        </>
      )}
      {tab === 1 && (
        <section className="pl-card">
          <div className="pl-row">
            <h2>投入日历</h2>
            <button onClick={() => exportFile(true)}>导出日历 .ics</button>
            <button onClick={() => open({ kind: 'deposit' })}>确认入金</button>
          </div>
          <p>
            纽约日期，周末与常规美股假日顺延。选一期可按当前价格、余额和持仓查看清单。未来新增款需先入账。导出的日历是静态副本。
          </p>
          <Table cols="投资日|期次|原计划|含预计新增|已成交|剩余|状态|">
            {v.calendar.map((a: Item) => (
              <tr key={a.i}>
                <td>{a.day}</td>
                <td>{a.i || '首投'}</td>
                <td>{money(a.base)}</td>
                <td>{money(a.extra)}</td>
                <td>{money(a.paid)}</td>
                <td>{money(a.left)}</td>
                <td>
                  {a.dust
                    ? '余款不足下单'
                    : a.done
                      ? '已结束'
                      : a.advance
                        ? '已安排提前'
                        : a.paid
                          ? '部分成交'
                          : a.day < v.today
                            ? '待补记'
                            : a.day === v.today
                              ? '今日'
                              : '计划中'}
                </td>
                <td>
                  <button onClick={() => choose(a.i)}>查看 →</button>
                </td>
              </tr>
            ))}
          </Table>
          {!v.calendar.length && <p>暂无待投入金额，请检查本金和分期计划。</p>}
        </section>
      )}
      {tab === 2 && (
        <>
          <Stats
            pairs={[
              ['账户估值', money(v.total)],
              ['股票与 ETF', money(v.invested)],
              ['账面现金', money(l.balance)],
              ['累计实际费用', money(l.fees)],
            ]}
          />
          <section className="pl-card">
            <div className="pl-row">
              <h2>已确认持仓</h2>
              <button className="primary" onClick={() => open()}>
                ＋ 登记成交
              </button>
              <button onClick={() => open({ kind: 'deposit' })}>登记资金变化</button>
            </div>
            <Table cols="证券|实际股数|价格 USD|市值|当前权重|目标权重">
              {symbols
                .filter((t) => l.units[t] > 0 || p.weights[t])
                .map((t) => (
                  <tr key={t}>
                    <td>
                      <span className="mk-ticker">
                        <StockIcon ticker={t} />
                        {t}
                      </span>
                    </td>
                    <td>{+l.units[t].toFixed(8)}</td>
                    <td>{money(book[t].price)}</td>
                    <td>{fx ? money((l.units[t] * book[t].price) / fx) : '—'}</td>
                    <td>{book[t].weight.toFixed(1)}%</td>
                    <td>{p.weights[t] || 0}%</td>
                  </tr>
                ))}
            </Table>
          </section>
          <section className="pl-card">
            <div className="pl-row">
              <h2>流水 · {p.currency}</h2>
              <button onClick={() => exportFile()}>导出账簿 JSON</button>
              <button
                disabled={!l.rows.length || loading}
                onClick={() => {
                  if (confirm('确认撤销最后一笔本地记录？不会撤销券商成交。')) call('undo')
                }}
              >
                撤销最后一条
              </button>
            </div>
            {!l.rows.length ? (
              <p>还没有流水。输入券商回单后，清单、余额和权重会自动重算。</p>
            ) : (
              <Table cols="日期|项目|股数|成交价 USD|现金变动|余额|备注">
                {[...l.rows].reverse().map((e: Item, i) => (
                  <tr key={i}>
                    <td>{e.day}</td>
                    <td>
                      {kinds[e.kind]} {['buy', 'sell'].includes(e.kind) ? e.ticker : ''}
                    </td>
                    <td>{e.qty || '—'}</td>
                    <td>{money(e.price)}</td>
                    <td>{money(e.delta)}</td>
                    <td>{money(e.balance)}</td>
                    <td>{e.note}</td>
                  </tr>
                ))}
              </Table>
            )}
          </section>
        </>
      )}
      {tab === 3 && (
        <>
          <div className="pl-switch">
            <span>
              {phases[v.phase]} ·{' '}
              {st.checking
                ? '更新中'
                : st.poll
                  ? '最近检查 ' + st.poll.slice(11, 16) + ' ET'
                  : '正在连接行情服务'}
              　{st.feedError ? '请求失败，保留上次结果' : ''}
            </span>
            <button onClick={() => call('refresh')}>检查更新</button>
          </div>
          <section className="pl-card">
            <h2>美股行情 · Nasdaq</h2>
            <p>
              正常交易时段约每分钟检查一次。报价可能延迟，非正常时段仅用收盘价估算计划。盘前与盘后报价只供参考。涨跌以清单估值对上一收盘计算。
            </p>
            <Table cols="证券|估值 USD|涨跌|报价 USD|报价时间 ET|20 日走势|收盘量比">
              {symbols.map((t) => {
                const a = book[t],
                  r = a.quote
                return (
                  <tr key={t}>
                    <td>
                      <span className="mk-ticker">
                        <StockIcon ticker={t} />
                        {t}
                      </span>
                    </td>
                    <td>
                      {money(a.price)}{' '}
                      <small>
                        {a.stale ? '过期' : a.live ? '盘中' : a.date.slice(5) + ' 收盘'}
                      </small>
                    </td>
                    <td className={a.move < 0 ? 'down' : 'up'}>{pct(a.move)}</td>
                    <td>{money(r?.price)}</td>
                    <td>
                      {r ? r.time.slice(5, 16).replace('T', ' ') + ' ' + phases[r.phase] : '—'}
                    </td>
                    <td>{pct(a.trend)}</td>
                    <td>{a.volume ? a.volume.toFixed(2) + '×' : '—'}</td>
                  </tr>
                )
              })}
            </Table>
            <p>
              VIX · {v.vix?.price ?? '—'}（{v.vix?.day ?? '—'}）　 AUD/USD ·{' '}
              {v.rate?.price ?? '—'}（{v.rate?.day ?? '—'}）
            </p>
          </section>
          <div className="pl-grid">
            <div>
              <section className="pl-card">
                <h2>公司基本面</h2>
                <p>
                  最新季度与上季度比较。估值用当前参考价格除以最近四个已报季度每股收益之和。缺少数据时不估算。
                </p>
                <Table cols="标的|季度截止|营收环比|净利润环比|估算市盈率">
                  {symbols.slice(3).map((t) => {
                    const a = book[t]
                    return (
                      <tr key={t}>
                        <td>
                          <span className="mk-ticker">
                            <StockIcon ticker={t} />
                            {t}
                          </span>
                        </td>
                        <td>{a.fund?.quarter || '—'}</td>
                        <td>{pct(a.fund?.revenue)}</td>
                        <td>{pct(a.fund?.profit)}</td>
                        <td>{a.pe?.toFixed(1) || '—'}</td>
                      </tr>
                    )
                  })}
                </Table>
              </section>
              <section className="pl-card">
                <h2>未来 90 天</h2>
                {v.events.map(([day, event]: string[], i: number) => (
                  <p key={i}>
                    <b>{day}</b>　{event}
                  </p>
                ))}
                <p>
                  财报日期可能变动，未提供日期的公司不会出现在此。CPI{' '}
                  {v.cpi ? '已检查近期日历' : '日历不完整，请自行核实'}。
                  <a
                    href="https://www.bls.gov/schedule/news_release/cpi.htm"
                    target="_blank"
                    rel="noreferrer"
                  >
                    BLS 发布日历 ↗
                  </a>
                </p>
                {v.missing.length > 0 && (
                  <p>部分来源不可用，可能保留旧值　{v.missing.join(' · ')}</p>
                )}
                {p.mode === 'stocks' ? (
                  <button onClick={back}>返回投资首页调整提醒</button>
                ) : (
                  <button onClick={() => go(5)}>添加个人事件 →</button>
                )}
              </section>
              <section className="pl-card">
                <h2>主动提醒</h2>
                <p>
                  {demo
                    ? '演示账户不发通知。'
                    : v.paused
                      ? '已暂停。'
                      : '运行中。保持 Mac 唤醒、联网和服务窗口开启，浏览器可关闭。'}
                  同一触发项每日合并提醒。检查 macOS 通知权限与专注模式。
                </p>
                <p>
                  除自设价格与风险阈值外，系统还会检查连续三天下跌、收盘量比、行业与大盘走弱、汇率变化、季报及未来三天的事件。没有触发时不强制改变策略。
                </p>
                <button disabled={loading} onClick={() => call('test')}>
                  发送 Mac 测试通知
                </button>
                {!demo && (
                  <>
                    <button disabled={loading} onClick={() => call('pause')}>
                      {v.paused ? '恢复提醒' : '暂停提醒'}
                    </button>
                    <p>{st.notifyError}</p>
                    <details>
                      <summary>手机推送 · {v.phone ? '已开启' : '未开启'}</summary>
                      <p>
                        自愿使用
                        ntfy.sh。点击启用后，服务向该第三方发送通用复核提示，不发送金额或标的。主题类似密码，请勿公开。先在手机
                        ntfy 订阅同一主题，连接失败时仍需打开本机检查。
                      </p>
                      <div className="pl-row">
                        <input
                          aria-label="随机主题"
                          value={topic}
                          placeholder="随机主题"
                          onChange={(e) => setTopic(e.target.value)}
                        />
                        <button onClick={() => setTopic(crypto.randomUUID())}>
                          生成随机主题
                        </button>
                        <button
                          disabled={loading || topic.length < 24}
                          onClick={() => call('phone', { topic })}
                        >
                          同意并启用
                        </button>
                        {v.phone && (
                          <button onClick={() => call('phone', { topic: '' })}>
                            关闭手机推送
                          </button>
                        )}
                      </div>
                    </details>
                  </>
                )}
              </section>
            </div>
            <Alerts v={v} />
          </div>
        </>
      )}
      {tab === 4 && (
        <>
          <section className="pl-card">
            <h2>实际记录与原计划</h2>
            {q ? (
              <>
                <p>
                  统一收盘估值 · {q.day} · {p.currency}
                </p>
                <Stats
                  pairs={[
                    ['实际记录', money(q.actual)],
                    ['按原定分批', money(q.plan)],
                    ['可投资金首日投入', money(q.immediate)],
                    ['仅买 SPY', money(q.spy)],
                  ]}
                />
                <p>
                  相对原计划 {money(q.actual - q.plan)}　相对首日投入{' '}
                  {money(q.actual - q.immediate)}　相对 SPY {money(q.actual - q.spy)}
                </p>
                <p>
                  对照按原始计划保留应急、机会与风险限制资金，仅使用已确认入金，按收盘成交。计入设定费率，未计税、额外滑点与基准股息。
                  {q.constant ? '沿用同一备用汇率。' : ''}
                </p>
              </>
            ) : (
              <p>
                有实际流水且价格覆盖记录日期后展示四组对照。尚未收盘、缺少汇率或存在净提款日时暂停比较，以免将现金流误算为收益。
              </p>
            )}
            <p>
              按当前参考行情计算的资产与净入金差额　
              {v.total != null ? money(v.total - l.net) : '—'}
            </p>
          </section>
          <section className="pl-card">
            <h2>决策记录</h2>
            {v.history.length ? (
              v.history.map((a: Item, i: number) => (
                <p key={i}>
                  {a.at.slice(0, 16).replace('T', ' ')}　{a.text}
                </p>
              ))
            ) : (
              <p>确认计划或记录第一笔成交后，复盘从这里开始。</p>
            )}
          </section>
        </>
      )}
    </div>
  )
}
