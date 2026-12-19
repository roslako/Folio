import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  market,
  calculate,
  exposure,
  defaults,
  validAmounts,
  holdings,
  series,
  dates,
  starts,
  sum,
  periods,
  end,
  underlying,
} from '../src/engine.ts'
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-7, x + ' ≠ ' + y)
const { QQQM: q, SMH: s } = market.funds
test('all price series share a full, ordered trading calendar', () => {
  assert.ok(dates.length >= 240)
  assert.equal(dates[end], market.asOf)
  assert.deepEqual(dates, [...new Set(dates)].sort())
  assert.equal(Object.keys(market.closes).length, 7)
  for (const v of Object.values(market.closes)) {
    assert.equal(v.length, dates.length)
    assert.ok(v.every((x) => Number.isFinite(x) && x > 0))
  }
  for (const f of [q, s]) {
    assert.ok(f.asOf <= dates[end])
    close(sum(Object.values(f.positions)), sum(Object.values(f.companies)))
    // Published weights are rounded separately to two decimal places.
    assert.ok(
      sum(Object.values(f.companies)) <= 100 + Object.keys(f.positions).length * 0.005 + 1e-8,
    )
  }
})
test('USD bucket, disclosed positions and combined share classes', () => {
  const m = calculate(defaults)
  close(m.total, 51000)
  close(m.values.at(-1), m.total)
  const e = exposure(defaults)
  close(e.direct, 6750)
  close(e.q, 180 * q.positions.NVDA)
  close(e.s, 125 * s.positions.NVDA)
  close(e.weight, ((e.direct + e.q + e.s) / 51000) * 100)
  const a = exposure(
    defaults,
    underlying.findIndex((c) => c.ticker === 'GOOGL'),
  )
  close(a.direct, 3650)
  close(a.q, 180 * (q.positions.GOOG + q.positions.GOOGL))
  assert.ok(!underlying.some((c) => c.ticker === 'GOOG'))
})
test('removing direct holdings retains indirect holdings and updates attribution', () => {
  const a = defaults.slice()
  a[2] = 0
  const m = calculate(a)
  close(m.total, 44250)
  close(exposure(a).value, exposure(defaults).value - 6750)
  for (const p of periods.keys()) close(m.period(p).parts[2], 0)
})
test('daily rates, SPY and fixed-unit contributions for each interval', () => {
  const m = calculate(defaults)
  for (const [i, h] of holdings.entries()) close((1 / series[i][end - 1] - 1) * 100, h.day)
  for (const p of periods.keys()) {
    const w = m.period(p)
    close(w.base, w.ref[0])
    close(w.base, m.values[starts[p]])
    close(w.delta, sum(w.parts))
    close(w.delta, m.total - w.base)
    close((w.delta / w.base) * 100, w.gain)
    close(w.yard, (market.closes.SPY[end] / market.closes.SPY[w.start] - 1) * 100)
    assert.ok(w.drawdown >= 0 && w.drawdown < 100)
  }
})
test('no future ETF weights in historical alerts, equality triggers today only', () => {
  const m = calculate(defaults, [exposure(defaults).weight, 2, 5], [true, false, false])
  assert.ok(m.active.slice(0, end).every((row) => row.every((v) => !v)))
  assert.deepEqual(m.active[end], [true, false, false])
  assert.deepEqual(m.events, [])
  const b = calculate(defaults, [20, 1, 2])
  for (const e of b.events) {
    assert.notEqual(e.j, 0)
    assert.ok(b.active[e.d][e.j])
    assert.equal(b.active[e.d - 1][e.j], false)
  }
})
test('all cash produces no P&L or risk triggers', () => {
  const m = calculate([0, 0, 0, 0, 0, 0, 3000])
  assert.equal(m.events.length, 0)
  for (const i of periods.keys()) {
    const w = m.period(i)
    close(w.delta, 0)
    close(w.drawdown, 0)
  }
})
test('reject negative, zero, nonfinite and unsupported inputs', () => {
  for (const v of [
    [],
    [0, 0, 0, 0, 0, 0, 0],
    [-1, ...defaults.slice(1)],
    [0.001, ...defaults.slice(1)],
    [Infinity, ...defaults.slice(1)],
    [1000001, ...defaults.slice(1)],
  ])
    assert.equal(validAmounts(v), false)
  assert.ok(validAmounts(defaults))
})
