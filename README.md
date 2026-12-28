# QQQ Daily

A site that writes a technical analysis of QQQ after every US session, by fixed rules.
Weekly next to daily, then monthly and hourly. It has no server and needs no keys.

- **Any day**: choose a past date and read the analysis as it was on that day. Later prices are never used.
- **Signals**: crosses of moving averages, stochastic and MACD, unusual volume, and a break or a touch of a trend line, support or resistance.
- **Track record**: what QQQ did after each signal since 1999, next to an ordinary day, week or month.

## How It Works

`.github/workflows/site.yml` runs after the close, downloads the candles from Yahoo Finance to `public/data`,
runs the tests and publishes to GitHub Pages. The browser does the analysis from those files:

- `src/engine/indicators.ts`: the formulas. They match TC2000: RSI 14 uses simple averages, the MACD line is the histogram, and hours start on the clock.
- `src/engine/signals.ts`: signals, trend lines and their limits.
- `src/engine/analysis.ts`: checks, verdicts and text. The limits are in `RULES`.
- `src/engine/record.ts`: the track record.

A verdict is the average of trend (4 checks of averages) and momentum (the other checks).
The daily VWAP starts at the high of the last year, or at its low when that high is less than a month old.

## Run Locally

Needs Node 24.

```powershell
npm.cmd install
npm.cmd run update
npm.cmd run dev
```

Tests: `npm.cmd test`. This is not investment advice.
