export type Point = [day: string, price: number]
export type Quote = { time: string; price: number; realtime: boolean }
export type Security = { closes: Point[]; quote: Quote | null; stale: boolean }
export const ranges = [
  [0, '1周'],
  [1, '1个月'],
  [3, '3个月'],
  [6, '半年'],
  [12, '1年'],
  [60, '5年'],
] as const

export function withQuote({ closes, quote, stale }: Security, now: number): Point[] {
  if (!quote || stale || !closes.length) return closes
  const age = now - Date.parse(quote.time)
  const day = quote.time.slice(0, 10)
  if (!Number.isFinite(age) || age > 900000 || age < -90000 || day <= closes.at(-1)![0])
    return closes
  return [...closes, [day, quote.price]]
}

export function periodPoints(all: Point[], months: number) {
  if (all.length < 2) return all
  const dt = new Date(all.at(-1)![0] + 'T00:00:00Z')
  const day = dt.getUTCDate()
  if (!months) dt.setUTCDate(day - 7)
  else {
    dt.setUTCDate(1)
    dt.setUTCMonth(dt.getUTCMonth() - months)
    dt.setUTCDate(
      Math.min(
        day,
        new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate(),
      ),
    )
  }
  const cutoff = dt.toISOString().slice(0, 10)
  // Use the last observed close on or before the boundary, including holiday weekends.
  let start = all.length - 2
  while (start > 0 && all[start][0] > cutoff) start--
  return all.slice(start)
}

export function bounds(points: Point[]) {
  let hi = -Infinity,
    lo = Infinity
  for (const [, price] of points) {
    hi = Math.max(hi, price)
    lo = Math.min(lo, price)
  }
  const distance = hi - lo || Math.max(1, Math.abs(hi) * 0.03)
  return { lo, hi, mid: (hi + lo) / 2, distance }
}
export function segments(points: Point[], x: (i: number) => number, y: (v: number) => number) {
  return points
    .map(([, price], j) => (j ? 'L' : 'M') + x(j).toFixed(2) + ' ' + y(price).toFixed(2))
    .join('')
}
