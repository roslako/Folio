-- Run these queries against data/demo.sqlite3 or data/market.sqlite3.
SELECT symbol, MIN(session) AS first_day, MAX(session) AS last_day,
       COUNT(*) AS sessions, COUNT(change) AS daily_returns
FROM daily_returns
GROUP BY symbol ORDER BY symbol;

-- A complete snapshot returns no rows here.
SELECT session, COUNT(DISTINCT symbol) AS quoted_symbols
FROM closes
GROUP BY session HAVING COUNT(DISTINCT symbol) <> 7;

SELECT session, close, ROUND(100 * change, 2) AS change_pct
FROM daily_returns
WHERE symbol = 'NVDA'
ORDER BY session DESC LIMIT 5;

SELECT fund, as_of, company, weight
FROM company_weights
WHERE company IN ('GOOGL', 'NVDA') AND as_of = (
    SELECT MAX(h.as_of) FROM holdings AS h WHERE h.fund = company_weights.fund
)
ORDER BY fund, company;
