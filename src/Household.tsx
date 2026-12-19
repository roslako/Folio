import { useEffect, useState } from 'react'
import { api } from './Plan'
type Flow = 'expense' | 'income'
type Line = {
  id?: string
  day: string
  kind: Flow
  currency: string
  category: string
  cents: number
  note: string
}
type Diary = { rev: number; items: Line[] }
const cats = {
  expense: ['餐饮', '住房', '交通', '购物', '医疗', '娱乐', '其他'],
  income: ['工资', '兼职', '其他'],
}
const asLocal = () => {
  const d = new Date()
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
function format(cents: number) {
  return (
    (cents < 0 ? '−' : '') +
    '$' +
    (Math.abs(cents) / 100).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  )
}
function move(month: string, i: number) {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + i, 1)).toISOString().slice(0, 7)
}
export function Household() {
  const now = asLocal(),
    [month, monthSet] = useState(now.slice(0, 7)),
    [currency, cur] = useState('AUD')
  const [book, set] = useState<Diary>(),
    [entry, edit] = useState<Line | null>(null),
    [amount, amt] = useState(''),
    [error, warn] = useState(''),
    [busy, lock] = useState(false)
  useEffect(() => {
    api('/api/household')
      .then(set)
      .catch(() => warn('暂时无法读取收支，请重新打开投资助手。'))
  }, [])
  const lines = (book?.items || [])
    .filter((x) => x.currency === currency && x.day.startsWith(month))
    .reverse()
    .sort((a, b) => b.day.localeCompare(a.day))
  const total = (kind: Flow) =>
    lines.filter((x) => x.kind === kind).reduce((n, x) => n + x.cents, 0)
  const out = total('expense'),
    inc = total('income')
  const totals = new Map<string, number>()
  for (const x of lines)
    if (x.kind === 'expense') totals.set(x.category, (totals.get(x.category) || 0) + x.cents)
  function start(item?: Line) {
    edit(
      item || {
        kind: 'expense',
        category: '餐饮',
        day: now.startsWith(month) ? now : month + '-01',
        currency,
        cents: 0,
        note: '',
      },
    )
    amt(item ? (item.cents / 100).toFixed(2) : '')
    warn('')
  }
  async function save(remove = false) {
    if (!entry || !book || busy) return
    if (remove && !window.confirm('确定删除这笔收支记录吗？')) return
    const cents = Math.round(Number(amount) * 100)
    if (
      !remove &&
      (!entry.day || !(cents > 0) || !Number.isSafeInteger(cents) || !entry.category.trim())
    )
      return warn('请填写日期、分类和正数金额。')
    lock(true)
    warn('')
    try {
      const update = await api('/api/household', {
        rev: book.rev,
        item: { ...entry, category: entry.category.trim(), cents },
        remove,
      })
      set(update)
      if (!remove) monthSet(entry.day.slice(0, 7))
      edit(null)
    } catch (err) {
      warn((err as Error).message)
    } finally {
      lock(false)
    }
  }
  return (
    <section className="folio-sheet">
      <div className="fs-between">
        <h1>日常收支</h1>
        {!entry && (
          <select aria-label="收支币种" value={currency} onChange={(e) => cur(e.target.value)}>
            <option>AUD</option>
            <option>USD</option>
          </select>
        )}
      </div>
      <p className="fs-muted">单独记录生活开销和收入，不改变股票投资金额。</p>
      {error && (
        <p role="alert" className="fs-warn">
          {error}
        </p>
      )}
      {entry ? (
        <form
          className="fs-entry"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <div className="fs-choice">
            {(['expense', 'income'] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={entry.kind === k}
                onClick={() => edit({ ...entry, kind: k, category: cats[k][0] })}
              >
                {k === 'income' ? '收入' : '支出'}
              </button>
            ))}
          </div>
          <div className="fs-pair">
            <label>
              金额 · {currency}
              <input
                autoFocus
                name="dailyAmount"
                required
                type="number"
                min=".01"
                step=".01"
                inputMode="decimal"
                value={amount}
                onChange={(e) => amt(e.target.value)}
              />
            </label>
            <label>
              日期
              <input
                name="dailyDate"
                type="date"
                required
                value={entry.day}
                onChange={(e) => edit({ ...entry, day: e.target.value })}
              />
            </label>
          </div>
          <label>
            分类
            <input
              name="dailyCategory"
              required
              maxLength={40}
              value={entry.category}
              onChange={(e) => edit({ ...entry, category: e.target.value })}
            />
          </label>
          <div className="fs-choices">
            {cats[entry.kind].map((x) => (
              <button
                type="button"
                key={x}
                aria-pressed={entry.category === x}
                onClick={() => edit({ ...entry, category: x })}
              >
                {x}
              </button>
            ))}
          </div>
          <label>
            备注（可选）
            <input
              name="dailyNote"
              maxLength={180}
              value={entry.note}
              onChange={(e) => edit({ ...entry, note: e.target.value })}
            />
          </label>
          <div className="fs-actions">
            <button className="fs-cta" disabled={busy}>
              保存记录
            </button>
            <button
              type="button"
              onClick={() => {
                edit(null)
                warn('')
              }}
            >
              取消
            </button>
            {entry.id && (
              <button type="button" className="down" disabled={busy} onClick={() => save(true)}>
                删除
              </button>
            )}
          </div>
        </form>
      ) : (
        <>
          <div className="fs-month">
            <button aria-label="上个月" onClick={() => monthSet(move(month, -1))}>
              ‹
            </button>
            <b>{month.replace('-', ' 年 ')} 月</b>
            <button aria-label="下个月" onClick={() => monthSet(move(month, 1))}>
              ›
            </button>
          </div>
          <div className="fs-totals">
            {[
              ['支出', out],
              ['收入', inc],
              ['结余', inc - out],
            ].map(([x, n]) => (
              <div key={x}>
                <small>{x}</small>
                <b>{format(Number(n))}</b>
              </div>
            ))}
          </div>
          <button className="fs-cta" disabled={!book} onClick={() => start()}>
            ＋ 记一笔
          </button>
          {totals.size > 0 && (
            <div className="fs-summary">
              {[...totals]
                .sort((a, b) => b[1] - a[1])
                .map(([k, n]) => (
                  <div key={k}>
                    {k} <b>{format(n)}</b>
                  </div>
                ))}
            </div>
          )}
          {lines.map((a) => (
            <button key={a.id} className="fs-line" onClick={() => start(a)}>
              <span>
                {a.category}
                <small>
                  {a.day.slice(5)}　{a.note}
                </small>
              </span>
              <b className={a.kind === 'income' ? 'up' : ''}>
                {a.kind === 'income' ? '+' : '−'}
                {format(a.cents)}
              </b>
            </button>
          ))}
          {!lines.length && book && <p className="fs-muted">本月还没有记录。</p>}
        </>
      )}
    </section>
  )
}
