import snapshot from '../data/market.json' with { type: 'json' }
type Fund = { asOf: string; positions: Record<string, number>; companies: Record<string, number> }
type Anomaly = {
  day: string
  symbol: string
  move: number
  score: number
  mean: number
  sd: number
}
export const history: {
  synthetic?: boolean
  asOf: string
  anomalies: Anomaly[]
  dates: string[]
  closes: Record<string, number[]>
  funds: Record<string, Fund>
  retrieved: string
} = snapshot
// Preserve the one-year fixed-unit dashboard. The lab uses all five years.
const cutoff = new Date(history.asOf + 'T00:00:00Z')
const month = cutoff.getUTCMonth()
cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1)
if (cutoff.getUTCMonth() !== month) cutoff.setUTCDate(0)
const offset = history.dates.findIndex((d) => d >= cutoff.toISOString().slice(0, 10))
export const market = {
  ...history,
  dates: history.dates.slice(offset),
  closes: Object.fromEntries(
    Object.entries(history.closes).map(([t, values]) => [t, values.slice(offset)]),
  ),
}
export const dates = market.dates
export const end = dates.length - 1
export const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)
export const defaults = [18000, 12500, 6750, 5800, 3650, 1850, 2450]
export const defaultLimits = [20, 2, 5]
export const periods = ['1W', '1M', '3M', '6M', '1Y']
function start(months: number) {
  const d = new Date(market.asOf + 'T00:00:00Z'),
    n = d.getUTCDate()
  if (!months) d.setUTCDate(n - 7)
  else {
    d.setUTCDate(1)
    d.setUTCMonth(d.getUTCMonth() - months)
    d.setUTCDate(
      Math.min(n, new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate()),
    )
  }
  return dates.findIndex((x) => x >= d.toISOString().slice(0, 10))
}
export const starts = [0, 1, 3, 6, 12].map(start)
export const holdings = [
  ['QQQM', 'Nasdaq 100 ETF', '#42634a'],
  ['SMH', 'Semiconductor ETF', '#91ad87'],
  ['NVDA', 'NVIDIA', '#cc9857'],
  ['MSFT', 'Microsoft', '#956d5d'],
  ['GOOGL', 'Alphabet', '#baa976'],
  ['AMD', 'Advanced Micro Devices', '#cd7663'],
  ['USD', 'Cash', '#adb1a6'],
].map(([ticker, name, color]) => {
  const prices = ticker === 'USD' ? dates.map(() => 1) : market.closes[ticker]
  return {
    ticker,
    name,
    color,
    prices,
    close: prices[end],
    day: (prices[end] / prices[end - 1] - 1) * 100,
  }
})
const known: Record<string, string> = {
  NVDA: 'NVIDIA',
  MSFT: 'Microsoft',
  GOOGL: 'Alphabet',
  AMD: 'Advanced Micro Devices',
  AVGO: 'Broadcom',
  TSM: 'TSMC',
  AAPL: 'Apple',
  AMZN: 'Amazon',
  MU: 'Micron',
  INTC: 'Intel',
  TXN: 'Texas Instruments',
  META: 'Meta',
  TSLA: 'Tesla',
  QCOM: 'Qualcomm',
}
const { QQQM, SMH } = market.funds
const names = new Set([
  'NVDA',
  'MSFT',
  'GOOGL',
  'AMD',
  'AVGO',
  'TSM',
  ...Object.keys(QQQM.companies),
  ...Object.keys(SMH.companies),
])
export const underlying = [...names].map((ticker) => ({
  ticker,
  name: known[ticker] || '',
  weights: [QQQM.companies[ticker] || 0, SMH.companies[ticker] || 0],
}))
export const series = holdings.map((h) => h.prices.map((v) => v / h.close))
export const benchmark = market.closes.SPY.map((v) => v / market.closes.SPY[end])
// Reconstruct a hypothetical fixed-unit portfolio, using the loaded closing prices.
export function exposure(amounts: number[], idx = 0) {
  const c = underlying[idx],
    v = holdings.findIndex((h) => h.ticker === c.ticker)
  const direct = amounts[v] ?? 0,
    q = (amounts[0] * c.weights[0]) / 100,
    s = (amounts[1] * c.weights[1]) / 100
  const value = direct + q + s
  return {
    ...c,
    direct,
    q,
    s,
    value,
    weight: sum(amounts) > 0 ? (value / sum(amounts)) * 100 : 0,
  }
}
export function calculate(
  amounts: number[],
  limits = defaultLimits,
  enabled = [true, true, true],
) {
  const days = dates.map((_, d) => amounts.map((a, i) => a * series[i][d]))
  const values = days.map(sum)
  let high = 0
  const risks = days.map((a, i) => {
    high = Math.max(high, values[i])
    return [
      i === end ? exposure(a).weight : 0,
      i && values[i - 1] ? (1 - values[i] / values[i - 1]) * 100 : 0,
      high ? (1 - values[i] / high) * 100 : 0,
    ]
  })
  const active = risks.map((r) => r.map((n, j) => enabled[j] && n >= limits[j] - 1e-9))
  const events = active
    .flatMap((row, d) =>
      row.flatMap((on, j) =>
        j !== 0 && d > 0 && on && !active[d - 1]?.[j] ? [{ d, j, value: risks[d][j] }] : [],
      ),
    )
    .reverse()
  function period(p: number) {
    const start = starts[p],
      base = values[start],
      totals = values.slice(start)
    const ref = benchmark.slice(start).map((v) => (base * v) / benchmark[start])
    const delta = values[end] - base,
      gain = base ? (delta / base) * 100 : 0,
      yard = (benchmark[end] / benchmark[start] - 1) * 100
    const parts = amounts.map((a, i) => a - days[start][i])
    let peak = base,
      drawdown = 0
    for (const v of totals) {
      peak = Math.max(v, peak)
      if (peak) drawdown = Math.max(drawdown, (1 - v / peak) * 100)
    }
    return { start, base, totals, ref, delta, gain, yard, parts, drawdown }
  }
  return {
    days,
    values,
    risks,
    active,
    events,
    period,
    total: values[end],
    n: active[end].filter(Boolean).length,
  }
}
export function validAmounts(a: unknown): a is number[] {
  return (
    Array.isArray(a) &&
    a.length === defaults.length &&
    a.every(
      (n) => Number.isFinite(n) && n >= 0 && n <= 1000000 && Math.round(n * 100) / 100 === n,
    ) &&
    sum(a) > 0
  )
}
