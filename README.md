# QQQ Daily

A journal that writes a short technical summary of QQQ after every US session, by fixed rules.
It has no server and needs no keys.

- **Top of the page**: the daily, weekly and monthly charts.
- **One card for each day**: the last session stands out, and every day opens in a window with its charts. The calendar goes to any date.
- **Only what is relevant**: a day shows the daily chart. The weekly chart is added on the last session of a week, and the monthly chart on the last session of a month.
- **Signals**: crosses of averages, stochastic and MACD, unusual volume, and a break or a touch of a trend line, support or resistance.

A past day is written only from prices that were known on that day.

## How It Works

`.github/workflows/site.yml` runs after the close, downloads the candles from Yahoo Finance to `public/data`,
runs the tests and publishes to GitHub Pages. The browser writes the journal from those files:

- `src/engine/indicators.ts`: the formulas, matched to TC2000. The MACD line is the histogram.
- `src/engine/signals.ts`: signals and trend lines.
- `src/engine/journal.ts`: levels, verdicts and the text of a day.

A verdict is the average of trend (price and averages) and momentum (stochastic, MACD, candle and volume).

## Run Locally

Needs Node 24.

```powershell
npm.cmd install
npm.cmd run update
npm.cmd run dev
```

Tests: `npm.cmd test`. This is not investment advice.
