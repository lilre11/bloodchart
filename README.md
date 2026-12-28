# Blood Charts

A native Windows app for live charts of crypto, stocks, ETFs, commodities and a few currencies, written in [Blood](https://github.com/anomalyco/blood). It shows Binance's public prices, needs no account or key, and has no code that can place a real order.

![BTCUSDT 4h with Bollinger Bands, RSI and MACD](docs/screenshot.png)

**Early and experimental.** Blood is pre-alpha, and its Windows support is experimental. Don't rely on this app for trading decisions; nothing here is financial advice.

## Download

Get `bloodcharts-windows-x86_64.exe` from the [latest release](https://github.com/lilre11/bloodchart/releases/latest) and open it. There is nothing to install. It needs 64-bit Windows 10 or 11.

The file isn't signed, so Windows may warn that it doesn't know the publisher. To open it anyway, choose **More info**, then **Run anyway**. `SHA256SUMS.txt` in the release has its checksum.

## What it does

- **Charts:** live candles from 1 minute to 1 week, for any spot pair on Binance, and for its futures contracts on stocks, ETFs, commodities and currencies. Candles are saved, so a chart opens from disk.
- **Indicators:** SMA, EMA, Bollinger Bands, VWAP, RSI, MACD and ATR, up to 8 at once.
- **Your own indicators**, in small Lua files.
- **Drawings:** trendlines, horizontal levels and Fibonacci levels.
- **Watchlist and price alerts.** Alerts only go off while the app is open, but it catches up on the minutes it missed.
- **Paper trading** with 10,000 pretend USDT: market, limit and stop orders, with fees.
- **Bar replay** with a practice account.
- **CSV files:** drag one onto the program, or run `charts.exe FILE.csv`.

## Stocks, ETFs, gold and currencies

Press `/` and type a ticker, such as `AAPL`, `SPY` or `XAU`. There are two kinds:

- **`SPYUSDT.P`**, with `.P` at the end, is a Binance futures contract.
- **`SPYBUSDT`**, with a `B` after the ticker, is a token on Binance's spot market.

Both follow the real price but trade around the clock, so their candles aren't those of Nasdaq or the NYSE. Contracts only have history from the day Binance listed them, mostly in 2026.

## Build it

You need 64-bit Windows 10 or 11, and:

1. [Blood 0.0.25](https://github.com/anomalyco/blood/releases/tag/v0.0.25). Other versions may not build it.
2. LLVM with `clang.exe` and `lld-link.exe`, and the Visual Studio Build Tools with the C++ workload and a Windows SDK. See [Blood's Windows guide](https://github.com/anomalyco/blood/blob/v0.0.25/docs/windows-bootstrap.md). This project is built with LLVM 23.1.7.

If `blood` isn't on your `PATH`, `. ./env.sh` sets it up for one Git Bash window; the file says which folders it expects.

```sh
blood test
blood build charts.main -o charts.exe
./charts.exe
```

`bash release.sh` builds the download into `dist/`.

Your candles and settings are kept in `%LOCALAPPDATA%\BloodCharts`. `--data FILE` uses another file.

## Write an indicator

Save this as `mid.lua` in `%LOCALAPPDATA%\BloodCharts`, then choose it at the bottom of the **Indicators** menu:

```lua
name = "Middle"

function bar(o, h, l, c, v, t)
  return (h + l) / 2
end
```

`bar` is called once for each closed candle, oldest first. Return a number to draw it, or `nil` for a gap. `pane = true` gives the line its own pane. Up to 6 scripts work at once, and a saved change shows within about a second. There are more in [`examples/`](examples).

## Find your way around

| Folder | What is in it |
|---|---|
| `app/` | The window, input and wiring, and three command-line tools: `record`, `values` and `luavalues` |
| `pkg/` | One package each for candles, indicators, chart geometry, alerts, paper trading, Lua scripts, storage and the Binance feed |
| `examples/` | Lua indicators and a sample CSV file |
| `tools/` | Scripts that check saved candles against Binance and indicators against pandas, and one that drives the app in a hidden window |
| `docs/PLAN.md` | The design, the limits, and what was tested with which result |

## Licence

[MIT](LICENSE). The download also contains parts of Blood; their licences are in `THIRD-PARTY-LICENSES.txt` in each release. Not affiliated with Binance or TradingView. Binance's data comes under Binance's own terms.
