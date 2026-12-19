# Folio

A portfolio dashboard for investigating two questions. How much of a company do I own through funds as well as individual shares? Would acting on a price alert have helped once I account for trading costs and the delay before I could act?

**[Download the offline demo](https://github.com/roslako/Folio/raw/refs/heads/main/demo/Folio-demo.html)** · [Python pipeline](update_market.py) · [SQL views](sql/schema.sql) · [Data quality tests](tests/test_pipeline.py)

Open `Folio-demo.html` in a browser. It runs locally with **synthetic prices and fund weights**. No installation, sign-in or brokerage connection is needed. Reloading resets the example.

| Try this | What to look for |
| --- | --- |
| **Overview → Look through** | In the sample portfolio, direct NVIDIA shares make up 13.24%. Including the simulated holdings of QQQM and SMH brings the estimate to 18.38%. |
| **Backtest → 5Y** | Compare buy and hold, quarterly rebalancing, equal weighting and SPY. Inspect the contributions to return and risk, or export the daily series. |
| **Paper → Replay** | Change the cost per trade and compare an alert-driven rule with leaving the same starting positions alone. |
| **Paper → Alert outcomes** | Inspect returns 1, 5 and 20 trading sessions after unusual moves. |

## Why the pipeline checks dates first

If Tuesday’s quote is missing for one stock, SQL’s `LAG` compares Wednesday’s close with Monday’s. The result looks like an ordinary daily return even though it covers two sessions. That can distort an alert and every decision based on it.

1. **Parse and validate.** [Python](update_market.py) checks the symbol, daily price range, duplicate dates and freshness. All seven series must agree on the dates in the five-year window. A failed date check leaves the previous dashboard intact.
2. **Load and reconcile.** [SQLite](sql/schema.sql) stores one close per symbol and session. A transaction checks row counts and stores source information. Views calculate daily returns and group Alphabet share classes for exposure analysis.
3. **Analyse.** The [React dashboard](src/main.tsx) reads a validated snapshot. An unusual move is at least three standard deviations from the mean of the **previous** 60 returns. The current observation stays out of its own baseline.

[One test](tests/test_pipeline.py) removes a single AMD quote and checks that the refresh fails without replacing the dashboard. Others check duplicate records, repeat imports and rollback after an invalid fund weight. Cross-checking symbols alone can miss a date absent from every feed.

## Run from source

Use Node.js 24 or later, npm and Python 3.11 or later on macOS or Linux. The Python pipeline uses the standard library. Run these commands in a fresh checkout.

```sh
npm ci
npm run verify
npm run study
```

- `verify` generates fictional provider responses with a fixed seed, runs the normal parsers and database checks, builds `dist/index.html`, type-checks the app and runs the test suite.
- `study` writes one row per comparison window to `reports/rolling-synthetic.csv` when using the demo.
- Run `sqlite3 data/demo.sqlite3 < sql/inspect.sql` to inspect coverage, daily returns and company weights with the SQLite command-line tool.

## What changes when the benchmark changes?

[The rolling study](rolling.py) compares three uses of the same cash reserve. Keep it in cash, invest it at the start, or buy after three consecutive declines. The last rule buys at the next close, caps purchases at the available reserve, holds for 20 sessions and charges 0.10% per fill. Positions still open at the end are valued at the final close.

Each row covers a year. Start dates advance by one month after an initial warm-up, so the windows overlap. The two result columns show the dollar difference against each alternative. A gain over idle cash can still fall short of investing upfront.

The demo illustrates the calculation. Results from generated data say nothing about historical performance. The model excludes dividends, taxes and currency conversion. ETF exposure covers the top 25 reported positions in each fund and uses a single snapshot. The backtest uses instrument prices and does not project those fund constituents backwards.

## Optional local data

The demo requires no market data access. If you have permission to use the providers, `python3 update_market.py` retrieves Nasdaq closes and Stock Analysis fund weights. Run `npm run build` afterwards. Provider availability and formats may change. Use a separate checkout for an imported snapshot because the demo refuses to overwrite it.

Local data, reports, settings and trade journals are excluded from version control. The optional macOS planner and monitor require imported data. The planner runs on the loopback interface. Enabling mobile notifications sends messages through ntfy.sh. The offline demo uses neither service and cannot place orders.

Built with AI coding assistance. See [third-party notices](THIRD_PARTY_NOTICES.txt) for bundled libraries and icons.
