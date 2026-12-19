import test from 'node:test'
import assert from 'node:assert/strict'
import { history, defaults, sum } from '../src/engine.ts'
import {
  starting,
  firstSession,
  simulate,
  execute,
  account,
  emptyBook,
  evaluate,
  review,
  tickers,
} from '../src/paper.ts'

const eq = (a, b) => assert.ok(Math.abs(a - b) < 0.00001, a + ' != ' + b)
function tape(n = 25) {
  const dates = Array.from({ length: n }, (_, i) => '2026-01-' + String(i + 1).padStart(2, '0'))
  const closes = Object.fromEntries(tickers.map((t) => [t, Array(n).fill(100)]))
  return {
    dates,
    closes,
    anomalies: [{ symbol: 'NVDA', score: -4, move: -10, mean: 0, sd: 2.5, day: dates[1] }],
  }
}
const order = { symbol: 'NVDA', side: 'buy', qty: 10, reason: 'Test idea', source: '' }
test('two separate ledgers, realised and unrealised P&L after fees', () => {
  const t = tape(3),
    one = execute(emptyBook(), 'A', order, t)
  const previous = account(one.A, t)
  eq(previous.total, 999999)
  eq(previous.lots.NVDA.qty, 10)
  eq(account(one.B, t).cash, starting)
  t.closes.NVDA[2] = 120
  const two = execute(one, 'A', { ...order, side: 'sell', qty: 4 }, t)
  const held = account(two.A, t)
  eq(held.lots.NVDA.qty, 6)
  eq(held.realized, 79.12)
  eq(held.unrealized, 119.4)
  eq(held.total - starting, held.realized + held.unrealized)
  assert.equal(one.A.entries.length, 1)
  const pass = execute(two, 'B', { ...order, side: 'pass', qty: 0 }, t)
  eq(account(pass.B, t).total, starting)
  assert.equal(pass.A.entries.length, 2)
})
test('no shorting, leverage, future quote dates or malformed fills', () => {
  const t = tape(10)
  for (const bad of [
    { qty: 1e5 },
    { qty: -1 },
    { qty: 0 },
    { qty: 0.5 },
    { qty: NaN },
    { side: 'sell' },
    { reason: ' ' },
    { symbol: 'XYZ' },
  ])
    assert.throws(() => execute(emptyBook(), 'A', { ...order, ...bad }, t))
  const a = execute(emptyBook(), 'B', order, t)
  assert.throws(() => execute(a, 'B', order, tape(4)))
})
test('review uses the stored quote, pending sessions are not zero', () => {
  const e = execute(emptyBook(), 'A', order, tape(2)).A.entries[0]
  const t = tape(8)
  t.closes.NVDA[2] = 99
  t.closes.NVDA[6] = 110
  const [one, five, twenty] = review(e, t)
  eq(one.impact, -11)
  eq(five.impact, 99)
  assert.equal(twenty, null)
  const watch = review({ ...e, qty: 0, fee: 0, side: 'pass' }, t)
  assert.equal(watch[0].impact, null)
  eq(watch[0].move, -1)
})
test('next close only, ignore duplicate alerts, re-enter after 5 sessions, no lookahead', () => {
  const t = tape(9)
  t.closes.NVDA = [100, 90, 110, 100, 120, 100, 90, 100, 105]
  t.anomalies.push({ ...t.anomalies[0], day: t.dates[3] })
  const r = simulate(t, 0, 0)
  assert.equal(r.log.length, 1)
  assert.equal(r.log[0].sold, t.dates[2])
  assert.equal(r.log[0].reentry, t.dates[7])
  eq(r.model[2], r.hold[2])
  eq(r.log[0].sellPrice, 110)
  const expected =
    (((starting * defaults[2]) / sum(defaults)) * 0.5 * (110 / 100 - 1) * 105) / 100
  eq(r.stats[0].end - r.stats[1].end, expected)
  const short = simulate(tape(3), 0)
  assert.equal(short.log[0].reentry, '')
  eq(short.log[0].effect, short.stats[0].end - short.stats[1].end)
  assert.equal(simulate(tape(2), 0).log.length, 0)
})
test('alert statistics exclude open windows, use matched SPY and applicable timing', () => {
  const t = tape(7)
  t.closes.NVDA[2] = 101
  t.closes.NVDA[6] = 99
  t.closes.SPY[2] = 99
  const r = evaluate(t, 0, 'down', '')
  assert.equal(r.stats[0].count, 1)
  eq(r.stats[0].alpha, 2)
  eq(r.stats[1].mean, -1)
  assert.equal(r.stats[1].continuation, 1)
  assert.equal(r.stats[2].mean, null)
  assert.equal(evaluate(t, 0, 'down', '', 1).stats[1].pending, 1)
  assert.equal(evaluate(t, 0, 'up', '').rows.length, 0)
  assert.equal(evaluate(t, 0, 'all', 'SPY').stats[0].count, 0)
})
test('all round effects reconcile under different fees and time spans', () => {
  for (const n of [2, 12])
    for (const fee of [0, 0.001, 0.005]) {
      const first = firstSession(history.dates, n),
        res = simulate(history, first, fee)
      eq(sum(res.log.map((x) => x.effect)), res.stats[0].end - res.stats[1].end)
      assert.ok(res.log.every((x) => x.signal < x.sold && (!x.reentry || x.reentry > x.sold)))
      assert.ok(res.days.length > 10)
    }
})
