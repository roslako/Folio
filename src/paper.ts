import { history, holdings, defaults, sum } from './engine.ts'

export type Tape = Pick<typeof history, 'dates' | 'closes' | 'anomalies'>
export const names = holdings.slice(0, -1).map((h) => h.ticker)
export const tickers = [...names, 'SPY']
export const starting = 1_000_000,
  commission = 0.001,
  horizons = [1, 5, 20]
export function firstSession(dates: string[], months: number) {
  const date = new Date(dates[dates.length - 1] + 'T00:00:00Z'),
    d = date.getUTCDate()
  date.setUTCDate(1)
  date.setUTCMonth(date.getUTCMonth() - months)
  date.setUTCDate(
    Math.min(
      d,
      new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate(),
    ),
  )
  const target = date.toISOString().slice(0, 10)
  return dates.findIndex((day) => day >= target)
}
export function rate(p: number[], start: number, end: number) {
  return start >= 0 && end < p.length && p[start] > 0 ? (p[end] / p[start] - 1) * 100 : null
}
export function summarize(values: number[]) {
  let high = starting,
    dd = 0
  for (const v of values) {
    high = Math.max(high, v)
    dd = Math.max(dd, 100 * (1 - v / high))
  }
  const end = values[values.length - 1]
  return { end, profit: end - starting, ret: (end / starting - 1) * 100, dd }
}
type Round = {
  ticker: string
  signal: string
  sold: string
  reentry: string
  units: number
  sellPrice: number
  buyPrice: number
  proceeds: number
  fees: number
  effect: number
  buyUnits: number
}
export function simulate(tape: Tape, first: number, fee = commission, wait = 5, trim = 0.5) {
  const { dates, closes, anomalies } = tape
  if (
    !Number.isInteger(first) ||
    first < 0 ||
    first >= dates.length ||
    !Number.isInteger(wait) ||
    wait < 1 ||
    !(trim >= 0 && trim <= 1) ||
    !(fee >= 0 && fee < 1)
  )
    throw Error('Invalid simulation')
  const days = dates.slice(first),
    end = dates.length - 1
  const flagged = new Set(
    anomalies.filter((a) => a.score <= -3).map((a) => a.symbol + '@' + a.day),
  )
  const log: Round[] = [],
    cash = (starting * defaults[names.length]) / sum(defaults)
  let initialFees = 0
  const assets = names.map((ticker, j) => {
    const budget = (starting * defaults[j]) / sum(defaults)
    const shares = budget / (1 + fee) / closes[ticker][first]
    initialFees += (budget * fee) / (1 + fee)
    return { ticker, shares, original: shares, until: -1, held: null as Round | null }
  })
  const hold: number[] = [],
    model: number[] = [],
    spy: number[] = []
  for (let i = first; i <= end; i++) {
    let h = cash,
      m = cash
    for (const asset of assets) {
      const { ticker, held } = asset,
        price = closes[ticker][i]
      h += price * asset.original
      // Decisions are made after the signal close. Only yesterday's signal
      // can initiate a sale. Repeat signals during a cooldown are ignored.
      if (held && i === asset.until) {
        held.reentry = dates[i]
        held.buyPrice = price
        held.buyUnits = held.proceeds / (1 + fee) / price
        held.fees += held.buyUnits * price * fee
        asset.shares += held.buyUnits
        asset.held = null
      } else if (!held && i > first && trim > 0 && flagged.has(ticker + '@' + dates[i - 1])) {
        const units = asset.shares * trim,
          value = units * price
        asset.shares -= units
        asset.until = i + wait
        asset.held = {
          ticker,
          signal: dates[i - 1],
          sold: dates[i],
          reentry: '',
          units,
          sellPrice: price,
          buyPrice: 0,
          proceeds: value * (1 - fee),
          fees: value * fee,
          effect: 0,
          buyUnits: 0,
        }
        log.push(asset.held)
      }
      m += asset.shares * price + (asset.held?.proceeds ?? 0)
    }
    hold.push(h)
    model.push(m)
    spy.push(((starting / (1 + fee)) * closes.SPY[i]) / closes.SPY[first])
  }
  // The net share change from each round carried to the final valuation.
  // These dollar differences add exactly to model minus static holdings.
  for (const r of log)
    r.effect = (r.buyUnits - r.units) * closes[r.ticker][end] + (r.reentry ? 0 : r.proceeds)
  return {
    days,
    hold,
    model,
    spy,
    log,
    initialFees,
    extraFees: sum(log.map((x) => x.fees)),
    stats: [model, hold, spy].map(summarize),
  }
}

export type EventRow = {
  symbol: string
  day: string
  move: number
  score: number
  forward: (number | null)[]
  relative: (number | null)[]
}
export function evaluate(
  tape: Tape,
  first: number,
  direction: 'all' | 'down' | 'up',
  symbol: string,
  delay = 0,
) {
  const { dates, closes } = tape
  const index = new Map(dates.map((d, i) => [d, i]))
  const rows: EventRow[] = []
  for (const a of tape.anomalies) {
    const i = index.get(a.day)
    if (
      i == null ||
      i < first ||
      (direction === 'down' && a.score >= 0) ||
      (direction === 'up' && a.score <= 0) ||
      (symbol && a.symbol !== symbol)
    )
      continue
    const start = i + delay
    const forward = horizons.map((n) => rate(closes[a.symbol], start, start + n))
    const relative = forward.map((x, j) => {
      const spy = rate(closes.SPY, start, start + horizons[j])
      return x == null || spy == null || a.symbol === 'SPY' ? null : x - spy
    })
    rows.push({ ...a, forward, relative })
  }
  const stats = horizons.map((n, j) => {
    const ready = rows.filter((r) => r.forward[j] != null),
      xs = ready.map((r) => r.forward[j]!)
    const rel = ready.flatMap((r) => (r.relative[j] == null ? [] : [r.relative[j]!]))
    const continuation = ready.filter((r) => r.score * r.forward[j]! > 0).length
    return {
      horizon: n,
      count: xs.length,
      pending: rows.length - xs.length,
      continuation,
      up: xs.filter((x) => x > 0).length,
      mean: xs.length ? sum(xs) / xs.length : null,
      alpha: rel.length ? sum(rel) / rel.length : null,
      relativeN: rel.length,
    }
  })
  return { rows, stats, days: new Set(rows.map((r) => r.day)).size }
}

export type Entry = {
  id: string
  created: string
  session: string
  symbol: string
  side: 'buy' | 'sell' | 'pass'
  qty: number
  price: number
  fee: number
  reason: string
  source: string
  note: string
  reviewed?: string
}
export type Journal = { start: string; spy: number; entries: Entry[] }
export type Books = { A: Journal; B: Journal }
export const emptyBook = (): Books => ({
  A: { start: '', spy: 0, entries: [] },
  B: { start: '', spy: 0, entries: [] },
})
export const last = (a: number[]) => a[a.length - 1]
export function account(journal: Journal, tape: Tape = history) {
  const lots = Object.fromEntries(tickers.map((t) => [t, { qty: 0, basis: 0 }]))
  let cash = starting,
    fees = 0,
    realized = 0
  for (const e of journal.entries) {
    const x = lots[e.symbol],
      v = e.price * e.qty
    if (
      !x ||
      !Number.isFinite(v) ||
      !Number.isFinite(e.fee) ||
      e.fee < 0 ||
      e.price <= 0 ||
      !Number.isInteger(e.qty) ||
      e.qty < 0 ||
      !['buy', 'sell', 'pass'].includes(e.side) ||
      (e.side === 'pass' ? e.qty !== 0 : e.qty === 0)
    )
      throw Error('invalid')
    fees += e.fee
    if (e.side === 'buy') {
      if (v + e.fee > cash + 1e-7) throw Error('cash')
      x.qty += e.qty
      x.basis += v + e.fee
      cash -= v + e.fee
    } else if (e.side === 'sell') {
      if (e.qty > x.qty) throw Error('units')
      const cost = (x.basis * e.qty) / x.qty
      realized += v - e.fee - cost
      x.basis -= cost
      x.qty -= e.qty
      cash += v - e.fee
    }
  }
  const positions = tickers
    .filter((t) => lots[t].qty)
    .map((t) => ({ symbol: t, ...lots[t], value: lots[t].qty * last(tape.closes[t]) }))
  const total = cash + sum(positions.map((x) => x.value))
  const spy = journal.start
    ? (starting * last(tape.closes.SPY)) / journal.spy / (1 + commission)
    : starting
  return {
    cash,
    total,
    fees,
    realized,
    unrealized: sum(positions.map((p) => p.value - p.basis)),
    lots,
    positions,
    spy,
  }
}
export type Draft = Pick<Entry, 'symbol' | 'side' | 'qty' | 'reason' | 'source'>
export function execute(
  books: Books,
  key: keyof Books,
  draft: Draft,
  tape: Tape = history,
): Books {
  const j = books[key],
    session = tape.dates[tape.dates.length - 1],
    lastEntry = j.entries[j.entries.length - 1]
  if (
    !tickers.includes(draft.symbol) ||
    !draft.reason.trim() ||
    draft.reason.length > 400 ||
    (lastEntry && session < lastEntry.session)
  )
    throw Error('invalid')
  const price = last(tape.closes[draft.symbol]),
    created = new Date().toISOString()
  const entry = {
    ...draft,
    id: created + '-' + j.entries.length,
    created,
    session,
    price,
    fee: price * draft.qty * commission,
    note: '',
  }
  const next = {
    start: j.start || session,
    spy: j.spy || last(tape.closes.SPY),
    entries: [...j.entries, entry],
  }
  account(next, tape)
  return { ...books, [key]: next }
}
export function review(entry: Entry, tape: Tape = history) {
  const i = tape.dates.indexOf(entry.session)
  return horizons.map((n) => {
    if (i < 0 || i + n >= tape.dates.length) return null
    const price = tape.closes[entry.symbol][i + n]
    const impact =
      entry.side === 'pass'
        ? null
        : (entry.side === 'buy' ? 1 : -1) * (price - entry.price) * entry.qty - entry.fee
    return { day: tape.dates[i + n], move: 100 * (price / entry.price - 1), impact }
  })
}
