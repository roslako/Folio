import test from 'node:test'
import assert from 'node:assert/strict'
import { backtest, analyse, correlation, exportCSV } from '../src/research.ts'
import { history, defaults, sum } from '../src/engine.ts'
const eq = (x, y) => assert.ok(Math.abs(x - y) < 1e-7, x + ' vs ' + y)
test('trade at quarter close, then apply weights to the next day, no future trades', () => {
  const dates = ['2021-03-30', '2021-03-31', '2021-04-01']
  const cols = [
    [100, 200, 100],
    [100, 100, 100],
  ]
  const q = backtest(dates, cols, [1, 1], true),
    h = backtest(dates, cols, [1, 1], false)
  assert.deepEqual(q.trades, ['2021-03-31'])
  eq(q.nav[1], 1.5)
  eq(q.gain, 12.5)
  eq(h.gain, 0)
  eq(q.drawdown, 25)
  eq(h.drawdown, 100 / 3)
  eq(q.risk[0], 100)
  eq(q.risk[1], 0)
  assert.equal(q.from, 1)
  assert.equal(q.to, 2)
})
test('starting allocation labels use percentage points while the simulation uses fractions', () => {
  const [hold] = analyse(defaults, 5).runs
  eq(sum(hold.weightPercentages), 100)
  eq(sum(hold.weights), 1)
  assert.equal(hold.weightPercentages[0].toFixed(2), '35.29')
})

test('flat portfolio and correlation limits', () => {
  const s = backtest(['2025-01-01', '2025-01-02', '2025-01-03'], [[1, 1, 1]], [1], true)
  assert.deepEqual(s.risk, [0])
  eq(s.vol, 0)
  eq(s.drawdown, 0)
  eq(correlation([1, 3, 2], [-2, -6, -4]), -1)
  assert.equal(correlation([1, 1], [0, 2]), null)
  assert.throws(() => backtest(['a', 'b', 'c'], [[1, 3, 2]], [0], false))
})
test('five years, all four strategies, cash, attribution and index export', () => {
  assert.ok(history.dates.length >= 1200)
  for (const y of [1, 3, 5]) {
    const a = analyse(defaults, y)
    assert.equal(a.runs.length, 4)
    assert.ok(a.dates.length > 240 * y)
    assert.equal(exportCSV(a).split('\r\n').length, a.dates.length + 1)
    for (const [i, r] of a.runs.entries()) {
      eq(r.nav[0], 1)
      eq(r.gain, sum(r.parts))
      eq(sum(r.risk), 100)
      if (i < 3) eq(r.weights[6], defaults[6] / sum(defaults))
      assert.ok(r.vol > 0 && r.drawdown > 0 && r.drawdown < 100)
      eq(100 * (1 - r.nav[r.to] / r.nav[r.from]), r.drawdown)
      assert.equal(r.nav.length, a.dates.length)
    }
    for (const [i, row] of a.matrix.entries())
      for (const [j, c] of row.entries()) {
        eq(c, a.matrix[j][i])
        if (i === j) eq(c, 1)
      }
  }
  for (const r of analyse([0, 0, 0, 0, 0, 0, 100], 5).runs.slice(0, 3)) {
    eq(r.vol, 0)
    eq(r.gain, 0)
  }
})
test('rolling alert dates and scores match 60 previous sessions, independently', () => {
  const flags = new Set(history.anomalies.map((a) => a.day + a.symbol))
  for (const [symbol, p] of Object.entries(history.closes)) {
    const r = p.slice(1).map((x, i) => x / p[i] - 1)
    for (let d = 60; d < r.length; d++) {
      const a = r.slice(d - 60, d),
        avg = sum(a) / 60,
        sd = Math.sqrt(sum(a.map((v) => (v - avg) ** 2)) / 59)
      assert.equal(
        flags.has(history.dates[d + 1] + symbol),
        sd > 1e-12 && Math.abs(r[d] - avg) >= 3 * sd,
      )
    }
  }
})
