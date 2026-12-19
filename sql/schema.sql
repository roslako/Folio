-- One closing price per security per session. Fund weights use percentage points.
CREATE TABLE IF NOT EXISTS closes (
    symbol TEXT NOT NULL,
    session TEXT NOT NULL,
    close REAL NOT NULL CHECK (close > 0),
    PRIMARY KEY (symbol, session)
);

CREATE TABLE IF NOT EXISTS holdings (
    fund TEXT NOT NULL,
    as_of TEXT NOT NULL,
    symbol TEXT NOT NULL,
    weight REAL NOT NULL CHECK (weight > 0 AND weight <= 100),
    PRIMARY KEY (fund, as_of, symbol)
);

CREATE TABLE IF NOT EXISTS sync (
    as_of TEXT PRIMARY KEY,
    retrieved TEXT NOT NULL,
    provenance TEXT NOT NULL
);

-- Input series must be aligned first. LAG refers to the previous available
-- row, which would span multiple sessions if a security had a missing quote.
CREATE VIEW IF NOT EXISTS daily_returns AS
SELECT
    symbol,
    session,
    close,
    close / LAG(close) OVER (PARTITION BY symbol ORDER BY session) - 1 AS change
FROM closes;

-- Merge Alphabet share classes only for company-level exposure.
CREATE VIEW IF NOT EXISTS company_weights AS
SELECT
    fund,
    as_of,
    CASE WHEN symbol = 'GOOG' THEN 'GOOGL' ELSE symbol END AS company,
    ROUND(SUM(weight), 6) AS weight
FROM holdings
GROUP BY fund, as_of, company;
