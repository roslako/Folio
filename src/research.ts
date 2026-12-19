import { history, holdings, sum } from './engine.ts'
const average = (a: number[]) => sum(a) / a.length
export function covariance(a: number[], b: number[]) {
  if (a.length !== b.length || a.length < 2) throw Error('Need paired observations')
  const x = average(a),
    y = average(b)
  return a.reduce((total, v, i) => total + (v - x) * (b[i] - y), 0) / (a.length - 1)
}
export function correlation(a: number[], b: number[]) {
  const scale = Math.sqrt(covariance(a, a) * covariance(b, b))
  return scale > 1e-20 ? Math.max(-1, Math.min(1, covariance(a, b) / scale)) : null
}
const q = (date: string) => date.slice(0, 4) + 'Q' + Math.ceil(Number(date.slice(5, 7)) / 3)
const pctChanges = (values: number[]) => values.slice(1).map((v, i) => v / values[i] - 1)
export function backtest(
  dates: string[],
  columns: number[][],
  initial: number[],
  quarterly: boolean,
) {
  if (
    dates.length < 3 ||
    columns.length !== initial.length ||
    !initial.length ||
    initial.some((x) => !Number.isFinite(x) || x < 0) ||
    sum(initial) <= 0 ||
    columns.some((c) => c.length !== dates.length || c.some((v) => v <= 0 || !Number.isFinite(v)))
  )
    throw Error('Invalid simulation inputs')
  const weights = initial.map((v) => v / sum(initial))
  let legs = weights.slice(),
    peak = 1,
    high = 0,
    from = 0,
    to = 0,
    drawdown = 0
  const nav = [1],
    changes: number[] = [],
    daily = legs.map(() => [] as number[]),
    parts = legs.map(() => 0),
    trades: string[] = []
  for (let i = 1; i < dates.length; i++) {
    const prev = nav[i - 1]
    legs = legs.map((v, j) => {
      const delta = v * (columns[j][i] / columns[j][i - 1] - 1)
      parts[j] += 100 * delta
      daily[j].push(delta / prev)
      return v + delta
    })
    const value = sum(legs)
    nav.push(value)
    changes.push(value / prev - 1)
    if (value > peak) {
      peak = value
      high = i
    }
    const dd = 100 * (1 - value / peak)
    if (dd > drawdown) {
      drawdown = dd
      from = high
      to = i
    }
    // Target weights apply only after trading at the last closing price of each quarter.
    if (quarterly && i + 1 < dates.length && q(dates[i + 1]) !== q(dates[i])) {
      legs = weights.map((w) => w * value)
      trades.push(dates[i])
    }
  }
  const variance = covariance(changes, changes)
  // Daily component returns sum to the portfolio return. Their covariances
  // with the portfolio add up to its variance, even when weights drift.
  const risk = daily.map((c) =>
    variance > 1e-20 ? (100 * covariance(c, changes)) / variance : 0,
  )
  return {
    nav,
    weights,
    weightPercentages: weights.map((w) => w * 100),
    risk,
    parts,
    drawdown,
    from,
    to,
    trades,
    vol: 100 * Math.sqrt(252 * variance),
    gain: 100 * (nav[nav.length - 1] - 1),
  }
}
export function analyse(amounts: number[], years: number) {
  const d = new Date(history.asOf + 'T00:00:00Z')
  const y = d.getUTCFullYear() - years,
    m = d.getUTCMonth()
  const first = new Date(
    Date.UTC(y, m, Math.min(d.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate())),
  )
    .toISOString()
    .slice(0, 10)
  const start = history.dates.findIndex((t) => t >= first)
  const dates = history.dates.slice(start)
  const names = holdings.slice(0, -1).map((h) => h.ticker)
  const prices = names.map((t) => history.closes[t].slice(start))
  const spy = history.closes.SPY.slice(start)
  const daily = [...prices, spy].map(pctChanges)
  const matrix = daily.map((a) => daily.map((b) => correlation(a, b)))
  const cols = [...prices, prices[0].map(() => 1)]
  const invested = sum(amounts.slice(0, -1)),
    equal = [...prices.map(() => invested / prices.length), amounts[amounts.length - 1]]
  const runs = [
    backtest(dates, cols, amounts, false),
    backtest(dates, cols, amounts, true),
    backtest(dates, cols, equal, true),
    backtest(dates, [spy], [1], false),
  ]
  return { runs, names: [...names, 'SPY'], dates, matrix }
}
export type Study = ReturnType<typeof analyse>
export function exportCSV(study: Study) {
  const { runs, dates } = study
  return [
    'session,hold_index,quarterly_index,equal_quarterly_index,spy_index,rebalanced_after_close',
    ...dates.map((d, i) =>
      [
        d,
        ...runs.map((r) => (100 * r.nav[i]).toFixed(6)),
        runs[1].trades.includes(d) ? 1 : 0,
      ].join(','),
    ),
  ].join('\r\n')
}
