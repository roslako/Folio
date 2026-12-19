import test from 'node:test'
import assert from 'node:assert/strict'
import { bounds, periodPoints, segments, withQuote } from '../src/marketSeries.ts'

test('range starts at the preceding available close and clamps month ends', () => {
  const data = [
    ['2024-02-15', 1],
    ['2024-02-29', 2],
    ['2024-03-22', 3],
    ['2024-03-25', 4],
    ['2024-03-31', 5],
  ]
  assert.deepEqual(periodPoints(data, 1), data.slice(1))
  assert.deepEqual(periodPoints(data, 0), data.slice(2))
  assert.deepEqual(periodPoints(data, 60), data)
})
test('current quote is appended once and never replaces a completed close', () => {
  const closes = [
    ['2026-12-15', 101],
    ['2026-12-16', 102],
  ]
  const quote = { time: '2026-12-17T11:30:00-05:00', price: 99, realtime: true }
  const now = Date.parse(quote.time),
    s = { closes, quote, stale: false }
  assert.deepEqual(withQuote(s, now), [...closes, ['2026-12-17', 99]])
  assert.equal(withQuote(s, now + 16 * 60000), closes)
  assert.equal(withQuote({ ...s, stale: true }, now), closes)
  assert.equal(withQuote({ ...s, quote: null }, now), closes)
  assert.equal(
    withQuote(
      { ...s, quote: { ...quote, time: '2026-12-16T16:00:00-05:00' } },
      Date.parse('2026-12-16T21:01:00Z'),
    ),
    closes,
  )
  assert.equal(closes.length, 2)
})
test('a flat series draws a horizontal line with a finite axis', () => {
  const data = [
    ['2026-12-15', 0],
    ['2026-12-16', 0],
  ]
  const { mid, distance } = bounds(data)
  assert.equal(
    segments(
      data,
      (i) => i * 50,
      (n) => 10 + (n - mid) / distance,
    ),
    'M0.00 10.00L50.00 10.00',
  )
})
