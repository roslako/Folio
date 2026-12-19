import { createElement } from 'react'
import { icons } from './icons'
export const assets: Record<string, string> = {
  SPY: '标普 500 ETF',
  QQQM: '纳斯达克 100 ETF',
  SMH: '半导体 ETF',
  NVDA: '英伟达',
  MSFT: '微软',
  GOOGL: 'Alphabet',
  AMD: '超威半导体',
}
export function Glyph({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {icons[name]?.map(([tag, props], i) => createElement(tag, { ...props, key: i }))}
    </svg>
  )
}
export function StockIcon({ ticker }: { ticker: string }) {
  return (
    <span className="security-logo glyph" aria-hidden="true">
      <Glyph
        name={
          ticker === 'USD'
            ? 'Banknote'
            : ['QQQM', 'SMH', 'SPY'].includes(ticker)
              ? 'ChartPie'
              : 'TrendingUp'
        }
        size={21}
      />
    </span>
  )
}
