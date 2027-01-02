# Plan: a TradingView alternative in Blood

Written 27 December 2026 against Blood 0.0.25 ([anomalyco/blood](https://github.com/anomalyco/blood)).

## Goal

A native Windows desktop charting app for one person: fast candlestick charts, live prices, indicators, drawings, alerts and paper trading. Crypto comes first, because its data is free, live and public.

**Not in version 1:** real orders, accounts, social features, a hosted service, a browser version, Pine Script compatibility.

### Assumptions

- It is for personal use, not a product to sell. Selling it would change the data licensing and rule out Blood's TLS for now.
- Being written in Blood is a requirement. If it weren't, a web app with TradingView's open-source Lightweight Charts would be the quicker and safer route.

## What Blood gives us today

| Need | State | Effect on the plan |
|---|---|---|
| Windows | Experimental. A release zip exists. | Prove it first (phase 0). |
| GPU window | `pkg/ui` uses Direct3D 12 on Windows. | Use it. |
| Chart drawing | The Windows renderer draws at most 4,096 triangles and 4,096 rectangles a frame and silently drops the rest. | Draw candles as rectangles, and merge them to stay under 3,400. |
| Timers | [Issue 8482](https://github.com/anomalyco/blood/issues/8482): on Windows (0.0.24), `ui.app.run` with `Cmds.after` never fires. Still open. | Live updates may freeze. Test in phase 0. |
| Browser UI | [Issue 2360](https://github.com/anomalyco/blood/issues/2360): `ui.web` silently skips `tris`. | No browser version through `ui.web`. |
| Live data | `pkg/http` has a WebSocket client with `wss://`. | Use it. |
| TLS | Version 1.3 only, and unaudited. | Public data only. No exchange keys, no orders. |
| Storage | `bsqlite`, a SQLite written in Blood. | Use it for candles and settings. |
| Scripting | `pkg/lua`: sandboxed Lua 5.1 with step limits, marked early. | Use it for custom indicators. |
| Stability | Pre-alpha, no backward compatibility, four releases from 24 to 27 December. | Pin 0.0.25. Upgrade only between phases. |

## Market data

TLS 1.3 support was tested on 27 December 2026.

| Source | TLS 1.3 | Use |
|---|---|---|
| Binance `api.binance.com`, `stream.binance.com:9443` | Yes | **First source.** History returned data without a key. |
| Binance `data-api.binance.vision`, `data-stream.binance.vision` | **No** | Blood can't connect to these. |
| Binance futures `fapi.binance.com`, `fstream.binance.com` | Yes | Contracts on stocks, ETFs, commodities and currencies, without a key. Tested on 28 December 2026. |
| Kraken, Coinbase, Bybit | Yes | Second crypto source. |
| Alpaca (US stocks) | Yes | Phase 4. The free plan streams 30 symbols and needs a key. |
| Borsa Istanbul | n/a | Distributed through licensed vendors, including delayed and end-of-day data. CSV import until you pick a vendor. |

We don't connect to TradingView's own data feed. It isn't a public API, and using it could put your account at risk.

## Architecture

One workspace. Everything that can be pure is pure, so it can be tested without a window or a network and reused if the UI has to change.

```text
     Binance / CSV
          |
        feed  ------>  store (bsqlite)
          |
        core  ------>  indicators, alerts, paper
          |
        chart (bars in, rectangles and labels out)
          |
         app  (pkg/ui window)
```

| Package | Job | Host access |
|---|---|---|
| `core` | Bars, symbols, timeframes, column storage, resampling | none |
| `indicators` | SMA, EMA, RSI, MACD, Bollinger Bands, ATR, VWAP, Supertrend, Stochastic, Ichimoku | none |
| `chart` | Zoom and pan, price and time axes, crosshair, hit testing, geometry | none |
| `alerts` | Price-crossing and candle-closing rules | none |
| `paper` | Simulated orders, positions, profit and loss | none |
| `feed` | Binance history and live prices | network, files, clock |
| `store` | Candles, watchlists, drawings, settings | database |
| `app` | Window, panels, input, wiring | everything |

### Design decisions

1. **`Feed` stays plain functions.** The plan was to make it a Blood service once replay gave it a second source. Replay turned out not to need one: it shows the first part of the candles the chart already has.
2. **No gaps between history and live.** On an open connection, ask for the stream first and hold its messages, fetch history, then merge by candle open time. A new connection takes longer than the history, so then history is fetched and shown first, and its newest candles again once the stream is open. Repeat after every reconnect.
3. **Indicators update one bar at a time.** A new tick must not recompute the whole series. A property test checks that the incremental and full results match.
4. **Draw only what is visible.** A candle is up to 3 rectangles: volume, wick and body. When there are too many for the pixels or the renderer, merge neighbours and keep each high and low.
5. **`f64` for charts, `pkg/decimal` for paper-trading money.**
6. **Time is stored in UTC** and converted only for display.
7. **Lua, not a Pine clone.** Pine is a whole language with its own runtime. Lua already exists here and can be limited.
8. **No third-party Blood packages in version 1.** Each one can break on every Blood release.

## Phases

Each phase ends with something that runs. Don't start the next until its check passes.

### Phase 0: can Blood do this on Windows?

Small throwaway programs, no architecture:

1. Install the toolchain, then build and run `blood new hello`.
2. Open a window with 5,000 made-up candles through `View.tris`, and pan and zoom.
3. Print live BTCUSDT candles from Binance over `wss://` for 30 minutes.
4. Update the open window from the network task.

**Pass:** panning holds 60 frames per second on the integrated GPU, the stream survives a forced disconnect, and the window repaints on new data without mouse movement.

**If it fails:**

| Failure | Do this |
|---|---|
| Timers or repainting | Try `ui.run` or wake the window another way. Otherwise wait for the fix. |
| WebSocket or TLS | Run a small local relay that handles TLS, with Blood connecting to localhost. |
| Windows graphics | Keep `core`, `indicators` and `chart` in Blood, compile them to WebAssembly, and draw with a small custom JavaScript page, not `ui.web`. |

### Phase 1: a chart worth looking at

`core`, `chart`, `store`, and CSV and Binance history. Candles, volume, axes, crosshair, zoom and pan, timeframes from 1 minute to 1 week, symbol search.

**Check:** the same symbol and day match Binance's own open, high, low and close exactly. A restart loads from disk.

### Phase 2: live

Streaming, reconnecting, a watchlist and price alerts with an in-app notice. Windows notifications wait, because Blood [doesn't have them yet](https://github.com/anomalyco/blood/issues/350).

**Check:** run for 24 hours, then compare stored 1-minute candles with a fresh download. No missing or different closed candles.

### Phase 3: analysis

The seven indicators, separate panes, trendline, horizontal line and Fibonacci drawings, saved layouts.

**Check:** indicator values match an independent library on the same data.

**This is the first version that replaces TradingView for daily crypto use.**

### Phase 4: pick by need

- **Paper trading and bar replay.** Done, see below.
- **Lua indicators.** Done, see below.
- **Stocks, ETFs, commodities and currencies through Binance futures.** Done, see below.
- **Real exchange prices for US stocks, through Alpaca.** Use a paper-account key and send it through a local relay with audited TLS, not Blood's.
- **Borsa Istanbul**, once you have a licensed vendor.

## Main risks

| Risk | Response |
|---|---|
| A Blood release breaks the code | Pin the version, use few packages, upgrade between phases with `blood rewrite`. |
| Compiler bugs, including unsafe programs it wrongly accepts | Small packages, many tests, minimal examples to report upstream. |
| Blood stalls as a project | The pure packages hold the logic and can be ported. |
| Wrong prices or indicators lead to a bad trade | The checks in phases 1 to 3. No real orders from this app. |

## Existing projects

- [bloodcharts](https://github.com/dsebban/bloodcharts) (Apache-2.0) draws Lightweight Charts images in Blood. It isn't interactive, but is a useful reference for how charts should look.
- [hemocharts](https://github.com/fcaravaca/hemocharts) (MIT) has candlesticks but renders to SVG, Canvas and WebGL, not to a native window.
- [BloodView](https://github.com/haeli05/BloodView) is close to this idea, for Mac only. Its licence (MITNC-1.0) gives Anthropic no rights, but section 2(c) lets independent users work on it with the tools they choose. A fork must keep the same licence. We decided to build our own instead, so none of its code is used.

## Phase 0 result (27 December 2026)

The code was a throwaway prototype and has been removed; the Git history still has it. Measured on the author's PC with Blood 0.0.25 and LLVM 23.1.7.

| Check | Result |
|---|---|
| Build, test and run on Windows | Works. |
| 5,000 candles, automatic pan and zoom, integrated GPU, 144 Hz screen | Median frame 5.6 ms, 99% under 8.6 ms. One 494 ms frame in 1,696; the next slowest was 16.2 ms. |
| Live candles over `wss://`, history over HTTPS | Works. 1,000 candles load, then live updates. |
| Reconnect after a cut | 4 of 4. The program cut its own connection; a real network failure is not tested. |
| Window updates with no input | Works. |
| Screens at 100% and 125% scaling | Works, including moving between them. |
| Stream for 30 minutes | Works: 806 updates on one connection, no drops. |
| Panning and zooming with a real mouse | Smooth, tried by hand. |

What we learned:

- Drive the window with `ui.app.Runner`, not `ui.app.run`. `Shell.every` timers fire (46 in 5 s at 100 ms). We don't use `Cmds.after`, which issue 8482 is about.
- Call `Runner.wake_now()` when the next frame is already due. Without it the loop waits for input first and drops to about 32 frames per second.
- The live loop checks for new prices every 16 ms. That is fine for now; a proper wake-up from the feed would use less power.

## Phase 1 result (27 December 2026)

Code: `app/` and `pkg/`. Live updates and reconnecting came over from phase 0, so part of phase 2 is already in.

| Check | Result |
|---|---|
| Saved candles against a fresh Binance download | 9,469 candles, two pairs, four timeframes: none missing, none different. |
| Restart loads from disk | Works. Tested with a pair Binance doesn't know, so it could only come from disk. |
| A hole of almost three days in saved candles | Filled when the chart opened. |
| 200,000 candles, automatic pan and zoom | Median frame 5.6 ms, 99% under 6.5 ms. One 495 ms frame in 2,062, probably startup. |
| Tests | 35 of 35 pass. |

Not tested: a real network failure, a clock change in a real time zone, and CSV files from a real broker.

## Phase 2 result (27 December 2026)

Added: a watchlist, price alerts, and `record.exe`, which saves live candles without a window.

- **Alerts** go off once. They check each minute's high and low, and catch up on minutes missed while the app was closed or offline (up to 20,000 minutes, about two weeks). They only go off while the app runs.
- **One gap:** in the minute an alert is made, only the prices the app receives count, because that minute's high may be older than the alert. A spike between two updates, or during a dropout, can be missed in that one minute.
- **Storage:** the watchlist and alerts are two rows in the existing `settings` table. No new tables. A row that can't be read is never written over: the header says so, and changes to it aren't saved.

| Check | Result |
|---|---|
| Alerts crossed while the app was closed | 2 of 2 went off with the right minute. 2 just out of reach kept waiting. |
| Connection refused for 3 minutes, then silent for 3 minutes | Noticed and reconnected both times. All 1,012 saved candles match Binance, and the alert stream missed no minute. |
| Tests | 47 of 47 pass. |
| 24 hours, BTCUSDT and the very quiet RKLBBUSDT | **Skipped on 29 December, so not passed.** Two runs on the PC stopped early, for a reason that wasn't found: the first after 3 hours, the second after 3.5. All their saved candles, 1,183 and 1,211 a pair, match Binance. |

Compare any recording with Binance: `python tools/compare.py FILE`. The app or recorder using that file must be closed first.

## Phase 3 result (27 December 2026)

Added: SMA, EMA, Bollinger Bands, VWAP, RSI, MACD and ATR; a pane each for RSI, MACD and ATR; trendlines, horizontal lines and Fibonacci levels; named layouts.

- **Definitions:** EMA, RSI, MACD and ATR start from a plain average. RSI and ATR use Wilder's smoothing. Bollinger Bands use the population deviation. VWAP starts over at midnight UTC, and is hidden for a first day that is cut off and on daily and weekly candles.
- **Live updates** rework only the last candle. A test checks that this gives exactly the same values as working everything out again.
- **Lines** use the renderer's stroke budget (4,096 a frame), separate from candles. They are simplified by a quarter of a point, which can't be seen, and by more only when there are too many.
- **Drawings** are tied to a time and a price, so they stay put on every timeframe. They belong to their pair.
- **Layouts** keep the pair, timeframe and indicators, not the drawings.
- **Limits:** 8 indicators at once, 60 drawings a pair, 30 layouts.
- **Storage:** three more rows in `settings`. No new tables.

| Check | Result |
|---|---|
| Indicator values against pandas | 11 settings, 17 lines, 6,326 real candles in three sets: all match to 1 part in a trillion. |
| 200,000 candles, 8 indicators, automatic pan and zoom | Median frame 6.1 ms, 99% under 11.3 ms. One 675 ms frame in 1,906, probably startup. |
| Hovering, drawing and deleting | Tested through the real view in a headless window. |
| Layouts and drawings after a restart | Come back. |
| Tests | 64 of 64 pass. |

pandas did the averages and deviations, but the formulas around them in `tools/indicators.py` were written for this check. Values haven't been compared with TradingView's own.

To repeat the check: `blood build charts.values.main -o values.exe`, then `./values.exe FILE SYMBOL TIMEFRAME | python tools/indicators.py`.

## Phase 4: paper trading (28 December 2026)

The **Paper** tab on the right holds 10,000 pretend USDT. It buys and sells with market, limit and stop orders at live Binance prices. Nothing is sent to an exchange, and the app has no code that could.

- **Money** uses Blood's own `decimal` package, in the pure package `charts.paper`. Amounts keep 8 decimals, and the rest is cut off.
- **Fee:** 0.1% of every trade.
- **Market orders** take the best offers from the real order book, one after another. An order bigger than the 1,000 offers on that side is refused.
- **Limit orders** fill at their own price, but only once the price has gone past it.
- **Stop orders** fill at their own price, or at the minute's open if that is worse. A stop buy that jumps out of reach is cancelled.
- **Same minute:** when a stop and a limit could both fill, the stop goes first.
- **While the app is closed**, orders wait. On the next start they are checked against every minute missed, up to about 13 days.
- **Not simulated:** pairs not priced in USDT, Binance's price and amount steps, and the effect of your own order on the price.
- **Limits:** 40 waiting orders, and the last 500 trades are kept.
- **Storage:** one more row in `settings`. No new tables.

| Check | Result |
|---|---|
| 30 orders caught up over three days of real candles (4,321 minutes) | 19 filled. Every fill, fee, gain and the cash match a separate Python calculation to the last digit. |
| One order filled while the app was closed | Matches the same calculation. |
| Random trading, 60 accounts over 119 minutes each | Cash plus the cost of what is held always equals the start plus what sales gained. |
| Tests | 82 of 82 pass. |

## Phase 4: bar replay (28 December 2026)

**Replay**, at the bottom left, hides everything after the candle you click. **Next** (→) shows one more candle, and **Play** (Space) shows 1, 3 or 10 a second.

- **No looking ahead:** the chart only holds the candles shown so far, so indicators, the price scale and orders can't use later ones.
- **Practice account:** each replay starts with its own 10,000 pretend USDT, which is gone when the replay ends. The real paper account, its waiting orders and the alerts carry on with live prices.
- **Market orders** get the closing price of the newest candle shown, because there is no order book for the past. The fee is still 0.1%.
- **Limit and stop orders** follow the same rules as in paper trading, but on the chart's own candles. On long candles the order of events inside one isn't known, so a stop goes before a target.
- **Other charts** can't be opened during a replay, because that would throw the practice account away.
- **Files** can be replayed, but not traded.
- **Drawings** made on later candles are still drawn.

| Check | Result |
|---|---|
| Two histories that differ only after candle 300, replayed side by side | Candles, all seven indicators and the price scale are identical up to that point. |
| A sell limit on real SOLUSDT 4h candles | Filled in the first candle that went above it, as listed by Binance. |
| The real paper account after practice trades | Unchanged. |
| Tests | 89 of 89 pass. |

## Phase 4: Lua indicators (28 December 2026)

Write `bar(o, h, l, c, v, t)` in a small Lua file and it is drawn over the candles. `name = "..."` names the line. Put the file next to `charts.db` (`%LOCALAPPDATA%\BloodCharts\`) under any name that ends in `.lua`, or open the app with `charts.exe --lua FILE.lua`, once for each file. Every script gets a row, **Lua: name**, at the bottom of the Indicators menu. Examples are in `examples/`.

- **Calls:** once for each closed candle, oldest first, over the newest 1,000. `t` is the open time in Unix seconds, UTC. A number is drawn; `nil`, and also an infinity, leaves a gap.
- **Sandbox:** Blood's own `lua` package, Lua 5.1, with `math`, `string`, `table` and `bit`, and no `io`, `os`, `debug`, `load*` or `require`. 20,000 steps per candle and 16 MiB of memory.
- **Fresh every time:** each run starts a new VM, so the same candles always give the same line, bit for bit.
- **When it runs:** only when the set of closed candles changes: another chart, older candles, a candle closing, the next candle in a replay. Price changes in the open candle don't run it.
- **No looking ahead in a replay:** it only sees the candles shown, like the built-in indicators.
- **More than one:** up to 6 scripts, in order of file name, each with its own colour, legend and, with `pane = true`, its own pane. One that fails leaves the others alone. The menu says how many files were left out. The scripts run one after another on the window's own thread, so six very slow ones could hold it up for most of a second when a candle closes (estimated from the 0.14 s below, not measured).
- **Mistakes** show in red in the header as `Lua: file: ...`: a syntax or runtime error, a missing `bar`, a wrong return type, or a candle that takes too many steps. The window doesn't freeze. A script that can't load keeps the last good name in the menu.
- **Not counted** in the 8 indicators.
- **Reloading:** the files are read again every second; a change or a new file is used at once. An empty or unreadable file keeps its last script. A file that is gone for about 3 seconds takes its line along, and brings it back if it returns.
- **Legend:** while a line is shown, its name (or its file's name, if it gives none) and value sit under the other legends, for the candle under the cursor or else the newest closed one; a gap shows as –.
- **Pane:** `pane = true` draws the line in a pane of its own under the others, with its own scale, for values far from the price; without it the line stays over the candles.
- **Remembered:** the files of the lines shown are kept in `settings` (`lua`) and come back when the app opens again, once those files are there; a layout keeps them too, and opening one shows exactly those. Layouts saved before this, or without a script, leave the lines as they are.
- **Storage:** one more row in `settings`; the scripts themselves are only read, never stored. Files are read at start and then once a second, at most 64 KiB each.

| Check | Result |
|---|---|
| `sma20.lua` on 1,200 sample candles against a separate Python average | 981 values, worst difference 5 parts in 10^16. The first 200 candles are outside the window and the next 19 are gaps. |
| SMA 20 in Lua against the built-in SMA 20, 300 candles | Same to 1 part in a trillion. |
| Two histories that differ only after candle 300, replayed | The Lua lines are identical up to that point, and differ after it. |
| `sma20.lua` over 1,200 candles through `luavalues.exe` | 0.04 s including start-up. A script that spends about 15,000 steps on every candle: 0.14 s. |
| `while true do end` | Stopped on the first candle, 0.04 s. |
| Clicking the menu row through the real view in a headless window | The line is added and drawn in its own colour. |
| Reading the file again: a changed, the same, a broken, a missing, an unreadable and a late script, and one in a replay | The line follows the new script at once and matches a fresh run bit for bit; the same text runs nothing; a missing or empty file keeps the last script; a replay still sees only the candles shown. |
| The legend, through the real view in a headless window and in the app | Under the mouse it gives that candle's value; without it, the newest closed one (`SMA 20   134.57` on the sample, as `luavalues.exe` gives); an open candle or a `nil` shows –. |
| `pane = true` (`roc10.lua`), through the real view in a headless window and in the app | The line gets its own pane at the bottom, under RSI, with its own scale; the legend sits at the pane's top (`ROC 10   3.75` on the sample, as `luavalues.exe` gives); the mouse in the pane is checked through the real view only (the headless window shows no crosshair). Taking `pane = true` out, or breaking the script, takes the pane away within a second; putting it back brings it back. Only the boolean `true` counts. Scripts without it are drawn as before. |
| Remembering the line: the window opened five times in a row on one test database (`--data`), headless | Shown, closed and opened without a click: SMA line and `SMA 20   134.57` are there. Hidden, closed and opened: no line. `roc10.lua` shown, closed and opened: its pane and `ROC 10   3.75` come back; an opening without `--lua` in between keeps the record (`lua` = `on`). A layout saved on live BTCUSDT 1h with the line shown brought both back after a restart on 4h with it hidden. A layout saved before this is checked by a state test. Every window ended with exit code 0. |
| Three scripts from the data folder at once, in a headless window | Three rows, two lines and a pane, each in its own colour (`EMA 10 hl2   136.13`, `SMA 20   134.57`, `ROC 10   3.75`), and all three again after a restart. While it ran: `roc10.lua` deleted, its pane went; a new `high.lua` got a row; `sma20.lua` broken, `Lua: sma20.lua: syntax: ...` in the header and the EMA line stayed. |
| Tests | 136 of 136 pass. |

To repeat the check: `blood build charts.luavalues.main -o luavalues.exe`, then `./luavalues.exe SCRIPT.lua CANDLES.csv`.

## Phase 4: stocks, ETFs, commodities and currencies (28 December 2026)

Binance's futures market lists contracts on these (`TRADIFI_PERPETUAL`), 273 on this day. They work like any pair: search, chart, watchlist, alerts, paper trading and replay.

- **Names** end in `.P`, as in `SPYUSDT.P`, because a spot pair could have the same bare name. The name is all that decides which of Binance's addresses is used, so nothing changed in the database.
- **Crypto futures** aren't listed.
- **Two watch connections**, one for spot and one for contracts. Each reports its own trouble.
- **Quiet streams:** Binance pings futures only about every 3 minutes, so after 25 quiet seconds the app pings it. No answer 20 seconds later counts as a dead connection.
- **Prices** are the contract's, not the exchange's. They move around the clock, and history starts when Binance listed the contract.
- **Currencies** are few (EUR, GBP and JPY against the dollar, and USDBRL), new and thinly traded. The first three are priced in USDC, so paper trading refuses them.
- **Not simulated:** funding payments, leverage and the futures fee. Paper trading treats a contract like a coin, with the same 0.1% fee.

| Check | Result |
|---|---|
| Alert on SPYUSDT.P crossed while the app was closed | Went off. Two out of reach kept waiting. |
| Pretend market order for 1,000 USDT of SPYUSDT.P | Filled from the futures order book at 739.18, fee 0.999. |
| 11 minutes of 1-minute candles, the busy SPYUSDT.P and the quiet EURUSDUSDC.P | No drops. All 1,010 saved candles of each match Binance. |
| Tests | 139 of 139 pass. |

## Log price scale (29 December 2026)

**Log**, at the bottom left, puts the prices on a log scale, for every pair, and is remembered.

- **Only the price chart** changes. The panes under it stay plain, and so does a chart with prices of 0 or less.
- **Labels** are round numbers whose steps grow with the price, so the gaps between them are uneven.
- **Trendlines** stay straight on screen between their two points, so the prices along them differ between the two scales. Fibonacci levels are the same prices on both.
- **Storage:** one more row in `settings` (`log`).

| Check | Result |
|---|---|
| BTCUSDT 1d in the app, plain and log | Same candles; the setting is saved. |
| Dragging a drawing and placing an alert on the log scale | Both land where the mouse is, to 0.01 of a point. |
| Tests | 144 of 144 pass. |

## Paper trading: short selling (29 December 2026)

**Short** sells borrowed coins and **Buy back** closes the short, in the paper account and in replays, with market, limit and stop orders.

- **Money:** a short sets aside as much cash as it sells for, so there is no leverage.
- **Forced close:** when buying back would take what it sold for and all it set aside, it is closed, at about twice the price. It never loses more, even when the price jumps past that point. A real exchange closes a little earlier.
- **Same minute:** stops go first, then a forced close, then limits.
- **While the app is closed**, an open short is checked against the minutes missed, like a waiting order.
- **One direction per pair.** Orders for both can wait; once one fills, the other is cancelled when its price comes.
- **Not simulated:** interest, funding and whether there are coins to borrow.
- **Storage:** inside the `paper` row. Older accounts still open. A version from before this can't read an account that has shorted; it says so and leaves it alone.

| Check | Result |
|---|---|
| 36 orders and 3 shorts caught up over three days of real candles, four pairs | 25 trades, one of them a forced close, and 5 orders cancelled for the other direction. Every fill, fee, gain and the cash match a separate Python calculation to the last digit. |
| Short 1,000 USDT of BTCUSDT and buy back 40%, with the buttons | Filled from the real order book. |
| Random trading in both directions, 60 accounts over 119 minutes each | Cash, the cost of what is held and what shorts set aside always equal the start plus the gains. |
| Tests | 153 of 153 pass. |

## Paper trading: results (29 December 2026)

**Results**, in the Paper tab above the trades, says how the closed trades went, for the paper account and for a replay's practice account.

- **A closed trade** is a sale or a buying back, also of only a part. One that gained nothing is not a win.
- **The curve** is the balance after each closed trade, in order of time. Open positions aren't in it, so a loss that hasn't been taken doesn't show, nor in the biggest drop.
- **Biggest drop** is the largest fall from an earlier high, as a share of that high.
- **Limits:** the newest 500 trades, because older ones aren't kept. The curve then starts at the balance they led to.
- **Storage:** none. It is worked out from the trades.

| Check | Result |
|---|---|
| The 25 trades from the short-selling check, in the app | Wins, averages, biggest drop and fees match a separate Python calculation. |
| Tests | 158 of 158 pass. |

## Faster chart changes (29 December 2026)

A chart that wasn't saved yet took 2.2 to 3.4 seconds to appear. Reading from disk took 2 to 15 milliseconds, and working out three Lua indicators under 4. The time went here:

| Cause | Fix |
|---|---|
| Every change closed the live connection and opened another (about 1.5 s), and candles were only asked for after that. | The connection stays open and changes its stream. Candles are asked for right away. |
| Every download looked Binance's address up again. Windows took 0.3 to 0.5 s for that on this PC, and didn't remember it. | The app remembers the download addresses for 10 minutes, and keeps the download connection for as long. |
| The disk waited behind other downloads, such as the symbol lists after the start (2.5 s). | Downloads have their own task. |

| Check | Before | After |
|---|---|---|
| New chart | 2.6 to 3.1 s | 0.5 to 1.3 s, 0.7 s in the middle of 15 changes |
| New chart 0.4 s after the start | 4.3 s | 2.3 s |
| 7 forced drops while recording 1-minute candles of two pairs | | All reconnected. All 2,001 candles match Binance. |
| First stock or commodity chart after a crypto one | 2.2 s | 1.6 s, and 0.8 s for the next one |

- **Crypto and contracts** still have a connection each, and only one is open. Changing between them shows candles as fast, but live prices follow about 2 seconds later.
- **Quick clicks:** a chart that is skipped still finishes its download, so the last one can take about a second.
- **Limit:** Binance closes a connection that sends it more than 5 messages a second. Streams of charts that were left are therefore given up together, after a second on the same chart.

## Ruler, loading ahead and two charts (29 December 2026)

**Ruler** measures from where the mouse is pressed to where it is let go: price, percent, candles and time. It counts candles, so a gap in the data doesn't count as any. It isn't saved.

**Loading ahead:** once the open chart is live, the watchlist's other pairs are saved one at a time, on the timeframes that show. A pair is skipped if its newest 500 candles are on disk without a gap and at most 200 are missing since.

**Split** shows a second chart. One of the two is active, and the buttons, drawings, alerts and paper trading are about that one.

- **In the code,** `pkg/desk/chart.blood` is one chart. `State` has the active one and, beside it, the other. Choosing a chart swaps them.
- **Live prices:** each chart has its own feed and connection, so either can be crypto or a contract.
- **Drawing limits** hold for the whole window, so each of two charts gets half. Far zoomed out, a candle on screen then stands for more candles.
- **A replay** hides the other chart, which would show what happens next.
- **Too narrow:** with less than 560 points for the charts, only the active one shows.
- **Storage:** a new setting, `beside`. Older versions ignore it.

| Check | Result |
|---|---|
| First click on a watchlist pair, after a restart | On screen in a picture taken 150 ms later. |
| Six minutes with two 1-minute charts, changing pairs, closing and reopening one | All 12,000 saved candles match Binance, including those loaded ahead. |
| Gold contract beside ETHUSDT for a minute, then a replay and back | Both live. All 2,006 candles match. |
| Tests | 171 of 171 pass. |

Not measured: how fast two charts draw with 200,000 candles each.

## Keys, linked charts and more drawing tools (29 December 2026)

**Keys:** ↑ and ↓ go through the watchlist, and 1 to 8 choose the timeframe. They do nothing in a text box, a menu or a replay.

**Two charts:** the crosshair shows the same moment on both, and the same price if they show the same pair. **Link** makes both show the same pair, each on its own timeframe.

**Tools:** the bar on the left has icons now. New shapes are the rectangle, XABCD pattern, long and short trade, brush, text and icon. A planned trade starts with a reward as large as the risk, and its prices and end can be dragged. New helpers are a magnet, undo and redo, keeping the tool in hand, locking and hiding drawings, and zooming in on a part.

- **In the code,** `pkg/chart/drawings.blood` has the shapes, `pkg/desk/tools.blood` what the tools do, and `pkg/desk/toolbar.blood` the bar.
- **Undo** is per pair and only for drawings. It is forgotten when the app closes.
- **Drawing limits:** lines of drawings share 850 strokes a frame. Brush strokes get fewer points when there are more.
- **Low windows:** the bar scrolls under 540 points, and shows no hints then.
- **Storage:** a new setting, `tools`. Drawings are saved where they were, but 0.2.0 can't read them once one has a new shape. It then shows none and leaves them as they are.

| Check | Result |
|---|---|
| Rectangle, pattern, long and short trade, brush, text and icon in the real window, then a restart | All drawn, and all there again. |
| ↑, ↓ and 4, Link, the crosshair on two charts, zoom, lock and hide in the real window | Work. |
| Tests | 194 of 194 pass. |

**Closer to TradingView (same day):** the magnet snapped only within 12 points, and nothing showed that it had. It now has a weak kind (within 50 points) and a strong one (always), can count indicators, and is turned around by Ctrl. The crosshair jumps to the price it takes. TradingView doesn't say how near its weak magnet is, so 50 is a choice of ours.

- **Two points:** by two clicks or by dragging, for shapes, the ruler and zooming in.
- **Zooming in** is to a box, so prices can stay where they are put (`Chart.prices`) until a double click.
- **Shapes:** eight handles on a rectangle, moving by the inside, colours and levels to 4.236 for Fibonacci, shaded patterns, and copies with Ctrl.
- **The bin** can remove all of a pair's drawings. Undo brings them back.
- **Left out:** the other tools in TradingView's submenus, settings of a single drawing, position size on a planned trade, and picking several drawings at once.

| Check | Result |
|---|---|
| 21 levels clicked 20 points apart on one candle, before and after | Even before. After, those near the candle lie on its prices. |
| Strong magnet, Ctrl, ruler and zoom by clicks, Shift, a copy, the right button, the bin and undo, the keys, a low window, lock after a restart, in the real window | Work. |
| Tests | 208 of 208 pass. |

Checked only by tests: snapping to indicators. The hints aren't checked by a picture.

## Every drawing tool of TradingView (29 December 2026)

The left bar has TradingView's drawing tools except its image tool, 91 shapes in seven menus, and what is under them in its bar.

- **In the code,** `pkg/chart/catalog.blood` lists the tools with their menus and icons. `Drawing.art` in `art.blood` and the `art_*.blood` files turns a drawing into lines, shaded parts, cards and words, and `app/view.blood` paints them. To add a tool, add its `Shape`, its row in `KINDS` and its art.
- **Limits:** drawings share 850 lines, 300 rectangles and cards, and 1,500 triangles a frame, half of that for each of two charts. Curves get fewer points when there are more.
- **Layouts:** a drawing made for one layout shows only there. Saving the layout under another name copies it, and deleting the layout makes it show everywhere.
- **Posts on X:** `pkg/market/posts.blood` and `pkg/feed/posts.blood` ask `publish.x.com`, which needs no account. The words are saved with the drawing.
- **Storage:** a new setting, `shelf`, for favourites and the tools last used.
- **Emojis** are drawn in one colour, because Blood's Windows renderer has no coloured ones yet.
- **Left out:** the image tool. Showing a picture needs a new package that reads PNG and JPEG files, which isn't worth it. The shape is still in the code (`Kind.offered`), so that a drawing saved with one can be read.

| Check | Result |
|---|---|
| Every tool in the real window, by saved drawings | All drawn. |
| Every tool made by clicks, moved and undone, and picked from its menu | Tested through the real view. |
| Trendline, text, planned trade, sticker and brush by hand in the real window | Drawn and saved. |
| Dragging a chart of 300 candles, processor time a move | 2.2 ms without drawings, 2.7 ms with 92, the image frame included. |
| A post on X, by its link, in the real window | Its writer and words are on the chart. |
| Tests | 230 of 230 pass. |

Checked only by tests: the dot cursor, the hints, hiding, and showing drawings in one layout or on one chart.

## More timeframes (29 December 2026)

3 minutes, 2 hours and 1 month. They only have buttons: the keys 1 to 8 stay as they were.

- **Months** differ in length, so `next_open` in `pkg/core/bars.blood` goes by the calendar. `MONTH_MS` is the average and only serves for distances.
- **Time labels** within a day fall on whole candles, so 4-hour charts have one every 12 hours where they had an uneven one every 6.

| Check | Result |
|---|---|
| 3m, 2h and 1M with live prices in the real window | Live. 112 monthly Bitcoin candles since August 2017, and they come back after a restart. |
| Tests | 232 of 232 pass. |

## Chart types and stretching the prices (29 December 2026)

- **Chart** at the bottom left chooses candles, Heikin Ashi or a line, for both charts. The choice is saved with the tools.
- Heikin Ashi is worked out while drawing, from 64 candles before the first visible one. Each open counts the one before it by half, so more would change nothing, and nothing has to be kept up to date.
- The top line shows the Heikin Ashi values, and the magnet pulls to what shows. The price at the right, indicators, alerts and paper orders keep the real prices.
- Dragging the prices at the right stretches them from the middle. Scrolling there keeps the price under the mouse. Windows sends a touchpad pinch as Ctrl and the wheel, so that does the same. They go from a hundredth to 20 times the range that fits.

| Check | Result |
|---|---|
| All three types, dragging, scrolling, a pinch as Windows sends it, and a restart, with live prices in the real window | Work. The pinch was not tried on a real touchpad. |
| Tests | 236 of 236 pass. |

## Drawing settings (29 December 2026)

- A picked drawing brings a bar under the chart with eight colours and four line widths. **Auto** is the usual look. The next drawing of the same tool starts with what was chosen last, saved with the favourites.
- The colour replaces every colour of a drawing except helping lines and the words on cards. Planned trades, forecasts, stickers, posts and ideas keep theirs, and so do the green and red of ghost candles and volume profiles.
- A planned trade takes an account and a percentage to risk. Its size is what loses that much at the stop, rounded down, without fees. If it costs more than the account, it says how many times.
- `pkg/chart/pens.blood` holds the colours and the size, `pkg/desk/pens.blood` the bar. Drawings saved before still read.

| Check | Result |
|---|---|
| A trendline and a Fibonacci in another colour, a planned trade's size and a restart, in the real window | Work |
| Every one of the 92 shapes takes the colour and width it offers | Tested |
| Tests | 242 of 242 pass. |

## Volume profile (29 December 2026)

- An eighth indicator, **Vol. profile**, once per chart. It shows what was traded at each price by the candles on screen and is worked out again whenever they change.
- Rows are about 10 points high, from the right edge and over at most 30% of the chart, green for rising candles and red for falling ones. A line marks the price with the most volume. The stronger rows hold 70% of all.
- Each candle's volume is spread evenly over its prices, since Binance's candles don't say more. TradingView uses finer candles, so its rows can differ a little.
- `on_screen` and `Profile.rows` are in `pkg/chart/art_forecast.blood`, on the same counting as the drawing tools.

| Check | Result |
|---|---|
| Live prices, zooming, a restart and two charts, in the real window | Work |
| 200,000 candles, zoomed all the way out, processor time a move | 2.1 ms without it, 2.9 ms with it |
| Tests | 244 of 244 pass. |

## Speed check for 1.0 (29 December 2026)

This version against 0.2.0, on the same PC. Frames were timed in a hidden window on a 180 Hz screen, where the shortest possible is 5.6 ms, by throwaway copies of both that moved and zoomed the chart by themselves for 3,000 frames. Three runs each, in turns, and four without indicators; ranges are over the runs.

| Check | 0.2.0 | Now |
|---|---|---|
| 200,000 candles: median frame, and 99% under | 5.6 ms, 6.2 to 6.6 ms | 5.6 ms, 6.2 to 9.1 ms |
| The same with 8 indicators | 5.6 ms, 6.2 to 8.5 ms | 5.6 ms, 6.3 to 7.5 ms |
| The same with the volume profile as one of the 8 | | 5.6 ms, 6.3 to 8.6 ms |
| Processor time for the 3,000 frames and starting, with 8 indicators, average | 6.7 s | 7.7 s |
| Start until saved candles are drawn, middle of 6 | 0.56 s | 0.60 s |
| A minute with live prices and nothing else, processor time | 0.4 to 0.6 s | 0.4 to 0.5 s |
| Memory, live prices | 134 MB | 136 MB |
| Size of `charts.exe` | 11.4 MB | 11.9 MB |

The slowest single frame was 65 ms. Each version had a few slow ones, in different runs. Not measured: two charts of 200,000 candles, and a visible window.

## Pictures, timeframes ahead and size (30 December 2026)

**Picture** draws the charts again in a window that never shows, twice as sharp and without buttons, crosshair and handles, and saves that in `Pictures\Blood Charts`.

**Timeframes:** Binance needs 0.35 to 0.5 s for any timeframe once connected, and fewer candles aren't faster. A timeframe was slow when it wasn't saved yet. The open pair's other ten are now loaded ahead, before the watchlist, which adds about 1 MB to the saved data for each pair that stays open for some seconds.

**Size:** of 9.9 MB of code, 5.0 MB is the database (`bsqlite`), 0.8 MB is Blood Charts, 0.7 MB the window (`ui`) and 0.7 MB TLS and cryptography. Releases are now built with `--opt s`. Frames were timed like in the speed check for 1.0, but with bigger moves, on 200,000 candles with 8 indicators, three runs each.

| Build | Size | Median frame | 99% under | Processor time, average |
|---|---|---|---|---|
| As before | 11.9 MB | 5.6 ms | 11.3 ms | 5.4 s |
| `--opt s` | 9.7 MB | 5.6 ms | 11.3 ms | 5.2 s |
| `--opt z` | 8.5 MB | 5.6 ms | 11.3 ms | 5.9 s |
| `--lto full` | 12.6 MB | | | |

| Check | Result |
|---|---|
| 5m chart 0.3 s after its key, 12 s after a first start | 1.0.0 still loads, now it shows |
| Saving a picture, 200,000 candles and 8 indicators | 34 to 57 ms |

**Free price data**, tried from this PC. All of these offer TLS 1.3, which Blood needs.

| Source | Key | What it gives |
|---|---|---|
| Yahoo Finance | No | US stocks and Borsa Istanbul with years of days, a month of 5-minute candles. Unofficial: no published terms for this use, and it turns some programs away (429). |
| Alpaca | Yes, free | US stocks since 2016, live from the IEX exchange only, 30 symbols |
| Hyperliquid | No | 153 contracts on stocks, indices, metals and currencies, the newest 5,000 candles |
| Kraken | No | Crypto, the newest 720 candles |
| Coinbase | No | Crypto |
| Twelve Data | Yes, free | US stocks, currencies and crypto, 800 requests a day, for personal use |

## Supertrend, Stochastic and Ichimoku (30 December 2026)

The first part of 1.1. The rest is in the next section.

- **Supertrend** (10 3) uses Wilder's average range and starts above the price. It is green below the price and red above it.
- **Stochastic** (14 1 3) has a pane from 0 to 100. It is 50 while the price doesn't move at all, like RSI.
- **Ichimoku** (9 26 52) draws its cloud 25 candles later and the close 25 earlier, counting the candle itself, as other apps do. The shift follows the second number. The cloud goes on past the last candle: drag the chart left to see it.
- **The cloud** may use 1,000 triangles a frame, shared by all clouds in the window. Zoomed far out, a shaded part covers several candles.

| Check | Result |
|---|---|
| Against TickerGlass, 7 made-up sets of candles, 9 decimals | Supertrend and Ichimoku: every value the same. Stochastic: the same except while the price is perfectly flat, where TickerGlass has a gap. |
| Against pandas | 16 settings, 30 lines, 7,326 real candles in five sets: all match to 3 parts in a trillion. |
| The real window, hidden, on live BTCUSDT | Added through the menu, drawn, and back after a restart. |
| Tests | 253 of 253 pass. |

Only TickerGlass's results were compared. None of its code is in here, as it has another license.

## Stocks, comparing, percent and the countdown (30 December 2026)

The rest of 1.1, which was published on 31 December 2026.

- **Istanbul and US stocks** come from Yahoo's chart address, which has no published terms for this use. So they are off until turned on in the search, and the chart says "Yahoo, up to 15 minutes late". Names end in `.IS` or `.US`, so they can't be mistaken for Binance's pairs.
- **Asking:** a chart asks every 15 s, and the watchlist every 30 s for 20 stocks at once. Both wait longer while nothing changes. When Yahoo says it is asked too often, each waits 15 minutes, unless a stock is opened or the watchlist changes.
- **Not saved:** Yahoo changes old prices after a split, so saved candles would stop fitting. There are no new tables; the settings are two new rows, `percent` and `compare`, and a switch in `tools`.
- **3 minutes, 2 and 4 hours** are put together from smaller candles, counted from the day's first one. Weeks start on Monday.
- **Comparing** takes the close of the other pair's last candle up to each of the chart's candles. Lines start at the first candle on screen, or at their own first candle if that is later. A replay shows no candle of theirs that is ahead of it.
- **The countdown** isn't shown for stocks, files, replays and pictures. Stock exchanges close, and their prices are late.
- **Time labels:** a stock's hourly chart said "12:30" again and again. When a trading day is too narrow for two labels, only days get them.

| Check | Result |
|---|---|
| Stock candles against a separate calculation in Python, from saved answers for THYAO, AAPL and IBM | 66,350 candles in 20 sets, every timeframe: none missing, none different |
| The real window, hidden, on live prices | Search, 1m, 5m, 1h, 1d and 1w of THYAO.IS, its watchlist price, an alert on it, three compared lines, percent, log, split view, a restart, and turning stocks off: all worked |
| Frames, 200,000 candles, moving and zooming for 3,000 frames, three runs each | 1.0.0 and now: median 5.6 ms, 99% under 6.1 to 6.3 ms, with 8 indicators and without. The slowest single frame was 16 ms. The same with the three new indicators among the 8, and with three compared lines. |
| Processor time for those, average | 8 indicators: 5.1 s in 1.0.0, 5.0 s now, 6.0 s with the three new ones among them. None: 3.2 s and 3.3 s, 3.9 s with three compared lines. |
| 70 s with live prices and nothing else, processor time | 0.9 s in 1.0.0, 1.1 s now. The countdown redraws the window every second. |
| Size of `charts.exe` | 9.7 MB |
| Tests | 271 of 271 pass |

Not tested: a full trading day, a stock on the day of its split, and what Yahoo does after many hours of asking.

## Phone version (30 December 2026)

This was the first one, which only showed charts. [The whole program on the phone](#the-whole-program-on-the-phone-31-december-2026) replaced its page and its package a day later.

- **One chart code.** `phone/` is a package that lays out a chart with `pkg/chart` and `pkg/indicators`, and returns rectangles, lines and words. It is built for WebAssembly, and the page paints what it returns. The page has no chart maths of its own, apart from moving and zooming.
- **Crossing over:** the page puts candles and settings into the module's memory as numbers, and reads back records of 11 numbers and a piece of text. The candles stay there, so a new price only writes one.
- **Prices** come straight from Binance, which lets web pages read them. Yahoo doesn't, so Istanbul and US stocks would need a server.
- **Quick to open:** a service worker keeps the page's files, and the browser keeps the last 300 candles. `phone/build.sh` stamps the files with a version, so a change is fetched in the background and shows on the next start. Prices are never kept by the service worker.
- **Publishing:** `phone/publish.sh` builds the page on the PC and pushes only the built files to the `gh-pages` branch, because GitHub's own machines have no Blood. Blood's license notices go with it.
- **At most** 4 indicators, 40 watched pairs and about 10,000 candles.
- **While hidden** the page closes its connection. When it is back, it loads the candles it missed.
- **Its content policy** only allows its own files and pictures, and connections to Binance's four addresses.

| Check, in Chromium at phone size on the PC | Result |
|---|---|
| Candles against a second download, 9 pairs and timeframes, spot and contracts | None missing, none different, no gaps |
| SMA, EMA, Bollinger, RSI, MACD and two Ichimoku lines against a separate calculation | The same to the 2 decimals shown |
| 3 candles removed, a dropped connection, and refused downloads | All recovered, with no candle missing |
| 8,000 candles loaded by moving back | No gaps, and the candles in view stay in place |
| Time to work out and paint a picture, 8,000 candles | Median 0.4 ms without indicators and 7.5 ms with the four slowest, on the PC. A phone is slower. |
| Opening with the web server off | Page ready in about 20 ms, with the last chart |
| Sizes | 320, 375 and 768 points wide, and a phone on its side |
| Download | About 90 KB zipped |
| Tests | 275 of 275 pass |
| The page online, in Chrome without a window | Prices move, and it opens again without a connection |

It also works on a real phone. Not tested one by one there: Safari, adding it to a home screen, and hours of use. The icon was made with Gemini: `docs/icon.png` is the original, and `phone/site/` has the smaller sizes. Chrome finds nothing that stops it from offering to install the page.

## Blood theme (31 December 2026)

A second set of colours, like the logo and website of the language: crimson on near-black, with greys that have no blue in them. The dark theme stays the usual one.

**Changed the same day:** the whole program now has the look of Blood's own widgets, `ui.kit` with `ui.Theme.dark()`, on Windows and on the page. This theme only swaps the candle colours, and is called **White and red candles**.

- **Widgets:** buttons, switches, tabs, dialogs, badges and tooltips are the kit's. Text fields, the timeframe strip on Windows and lists are our own, in the same look, because the kit's fields keep their own text and its segments cut "15m" short.
- **Colours:** the constants in `pkg/desk/view.blood` must equal the kit's dark theme, except the ground, and a test checks that. The page's own colours are in `phone/site/page.css`.

- **One table** in `pkg/chart/theme.blood`. Everything is still laid out in the dark theme's colours, and the last step before painting swaps them. New code uses the same constants as before, and `State.themed`, `State.rect`, `say` and `block` do the rest.
- **Rising is bone white and falling is red.** They differ 3.8 to 1 in brightness, against 1.2 to 1 for the usual green and red, so they can be told apart without seeing colours. Words on the white are dark.
- **Drawings stay blue**, and chosen colours stay as chosen, because on this theme red says that a price fell. Buttons that are on are grey.

## A calmer look (31 December 2026)

After looking at [Bleed](https://github.com/anomalyco/bleed), a design program in Blood. Only its look was a model; none of its code is used.

- **Red says that a price fell.** Tools, tabs and timeframes that are on are grey. Red also stays on Blood's own switches and main buttons.
- **The chart's own buttons** (two charts, candles, log, picture, replay) are icons at the right of the header, in `VIEWS`. Under 1,000 points wide they go under the drawing tools.
- **The tools are in one column.** A window under 684 points high or 1,000 wide gets two, so that every tool still shows. `State.rail` is how wide the bar is; don't use `TOOLS` for that.
- **Small arrows and the crosses in lists** show under the mouse only. They can be clicked all the same, and on a phone the crosses always show.
- **Words on a button** need room above them that leaves about one line, or Blood puts them at the top left (`LABEL`).

**Changed on 1 January 2027,** after the user drew what they wanted on a screenshot:

- **The ground is near-black** (10, 10, 10) everywhere, as in the Blood theme of 1.1. Header, tools and panel no longer have a shade of their own.
- **The header doesn't say "Live"** any more on Windows, only when the prices are not.
- **The bar of favourites** can be dragged by its left end. Its place is saved as a share of the free room (`Shelf.place`), so it stays on the charts in a window of any size. The colours and hints over the bottom only make room for it while it is down there (`stars_lift`).
- **The program has an icon.** Blood gives a window the icon with number 1 in the program file, which `release.sh` links in from `app/icon.rc`.

## Alerts on drawings (31 December 2026)

A right click on a line or rectangle offers an alert for a candle of the open timeframe that closes above or below it.

- **From minutes:** `Alert.finished` puts the 1-minute candles that alerts already get into candles of the alert's own timeframe. So it doesn't matter which chart is open, and candles that closed while the app was closed are caught up on.
- **Where the drawing is** comes from `Drawing.edge` at the middle of the candle, as the chart shows it, and on the log scale if that is on. It is worked out when the candle closes, so a moved drawing counts as it is then.
- **Missing minutes:** if nothing was traded in a candle's last minute, a later minute finishes it with the last price known, unless that is over four days old.
- **Deleted drawings** keep their waiting alerts until the app closes, because undo can bring them back. The next start forgets them, because ids are used again.
- **Stocks** have nights without candles, which a sloping line crosses in one step on the chart but not by the clock. Their candles over 30m don't start on the hour. Both are left out, and so are months.
- **Storage:** new fields in the `alerts` setting, all with a usual value, so older ones still load.

| Check | Result |
|---|---|
| Four 15m alerts that waited 10 hours while the app was closed, on a sloping line and a rectangle, above and below, against a separate calculation from Binance's 15m candles | The same candle and price for all four |
| The real window, hidden, on live prices: both alerts made with the right mouse button on a rectangle at 1m | The one above went off when the minute closed. The one below kept waiting. |
| Tests | 289 of 289 pass |

Not tested on live prices: stocks, and futures contracts.

**On the first phone version** there were three shapes, a line, a horizontal line and a rectangle, with the same alerts.

- **Same code:** the shapes, their prices and what a finger touches come from `pkg/chart`. The page only keeps the points.
- **Checking:** when a candle should have ended, the page asks Binance for the finished candles of that pair and timeframe. That also finds what was missed while it was closed, so there is one way instead of two.
- **No messages while it is closed.** Phones stop pages that don't show, so that would need a server.
- **Not shared** with the PC, like the rest of the phone's settings.

| Check, in Chrome at phone size, with touches | Result |
|---|---|
| Four 15m alerts that waited 10 hours, against a separate calculation | Three went off at the same candle and price, and the fourth rightly kept waiting |
| A rectangle drawn with a tap and a drag, with both alerts, on live 1m prices | The one above went off when the minute closed. The one below kept waiting. |
| Two fingers while drawing, cancelling, placing again, deleting, and loading the page again | All worked |
| Tests | 292 of 292 pass |

Not tested: a real phone, and futures contracts.

## The whole program on the phone (31 December 2026)

The phone runs the same program as the Windows app, not a copy of parts of it.

- **`pkg/desk` is the program:** its state, what each click does, and how it looks. `app/` puts a Windows window, downloads and storage around it. `phone/` puts a web page around it. `State.small` chooses the layout in `small.blood`: the charts fill the screen, and what a big screen has beside them comes up in a sheet.
- **A new feature** in `pkg/desk` is on both. It needs a place in `small.blood` only if it has a button of its own.
- **Painting:** `ui` works out the picture as on Windows, and `paint.blood` writes it as records of 17 numbers, which the page paints on one canvas.
- **Fingers** (`touch.blood`) become the same acts as the mouse's. With a tool in hand, a finger aims first, and the point goes where it lets go.
- **Writing:** the page lays a real text box over the one that is drawn, because only that brings up a phone's keyboard.
- **Prices:** `feed.blood` says what to ask for and takes in the answers, by the rules of `pkg/feed`. The page only carries them. If `api.binance.com` can't be reached or refuses a country, the page asks `data-api.binance.vision`.
- **Missed minutes:** the live minutes of a pair with an alert or a paper order wait until the ones missed are here, however many tries that takes. An alert only looks forward, so a live minute that came first would hide them. Until the evening of 31 December a failed try let them through, and such an alert never went off.
- **While Yahoo rests,** a stock that is opened shows the candles that the page kept, if it has them, and says why they aren't new.
- **Memory:** the program stays in memory that the page made room for, because a module built with Blood has no variables of its own.
- **Yahoo** goes through `phone/worker/`, a relay on Cloudflare. It passes on three kinds of questions, only for the page's address, at most 120 a minute from one place. It keeps an answer for 10 seconds, or a day for a search, and rests for 15 minutes when Yahoo says it is asked too often. Any program can claim to be the page, so the relay limits misuse but can't rule it out.
- **Settings of the first version** are taken over once, on the same address. Browsers don't share them between addresses.
- **Storage:** as on Windows, under the same names, in the browser. Candles are the last 40 downloads.

| Check, in Chrome without a window at phone size, with touches, on live prices | Result |
|---|---|
| Moving, two fingers, double tap, holding to read, a trendline, an alert on its close, an alert on a price, text, an indicator and its number, a layout, a paper order, replay, two charts, a picture, comparing, the Blood theme | All worked |
| Futures (XAUUSDT.P, AAPLUSDT.P), and AAPL.US through the relay on this PC: search, 1h, 1d, the watchlist, loading the page again | All worked |
| A CSV file, a Lua indicator, and settings of the first version | All worked |
| A connection cut and given back | Says so, then live again |
| 320, 390 and 760 points wide, the last on its side | Fits |
| Time to work out and paint a picture while moving | About 0.3 ms on the PC. A phone is slower. |
| Download | 2.3 MB, about 890 KB zipped. The first version had 90 KB. |
| The Windows app in a hidden window: chart, search, another pair | As before |
| A price passed while away, with every question about the missed minutes blocked for 75 s | Went off for the right minute. The page before the fix never did. |
| A stock opened from the watchlist while Yahoo rests | Shows its kept candles and asks Yahoo nothing |
| Tests | 300 of 300 pass, and 2 of the relay's |

Online since 31 December 2026 at <https://bloodcharts.github.io/>. There, live prices, AAPL.US through the relay on Cloudflare, and opening without a connection were checked in Chrome without a window.

Not tested: a real phone, Safari, and hours of use.

## Your own alarm server (31 December 2026)

Alerts only went off while the app was open. Now users can run a small server that watches them meanwhile and sends phone messages through ntfy. Everyone runs their own, so the project has no server, no accounts and no costs.

- **The server** (`server/`) is JavaScript for Node without packages, because it has to run on anything that stays on. `rules.mjs` has the same rules as `pkg/alerts`.
- **What to send and when** is in `pkg/desk/server.blood`, for both versions. The Windows app (`app/server.blood`) and the page only carry one request at a time.
- **The whole list** goes to the server on every change and once a minute, so nothing has to be kept in step. Whoever checked an alert further wins. `made_ms` tells alerts with the same id apart, because ids are used again.
- **Closing alerts** go with their line as two points, and the server works out its price at each candle.
- **Closing the app** waits for the last request, but not for a server that doesn't answer. Cancelling one task cancels its whole scope in Blood, so the request has to be over before the feeds are stopped.
- **The page's rule on connections** (`connect-src`) now allows every `https` address, because the user's server can be anywhere. Scripts still only come from the page itself.
- **False alerts:** a new price alert could go off for prices from before it was made, while the app was still catching up on that pair for another alert. It now counts from the minute it is made, like a paper order, and one on a stock from the newest minute there is.
- **Left out:** stocks, which would mean asking Yahoo from the server, and showing on the phone what went off on the PC.

| Check | Result |
|---|---|
| 16 closing alerts on sloping lines (15m, 1h and 4h, plain and log scale) that waited about 10 hours, against a separate calculation from Binance's candles | 14 went off at the same candle and price, 2 rightly kept waiting |
| The real window, hidden: two alerts typed and the app closed at once | Both reached the server. One went off 17 seconds later, with a message. |
| The page in Chrome at phone size: connected, a test message, disconnected, an `http` link | All worked, and the link was refused with a reason |

**Not tested:** the Docker image, messages through the real ntfy.sh, a real phone, and more than some minutes without a break.

## A review of the whole project (31 December 2026)

Version 1.5.0 fixes what the review found. The main ones:

- **Catching up** now covers the newest 14 days on Windows, the phone and the alarm server. After a longer break, the Windows app skipped the newest days.
- **One unknown pair** no longer stops the watchlist, alerts and paper orders for the others.
- **`pkg/desk`** is split into smaller files, without changes to what it does.

| Check | Result |
|---|---|
| Tests | 367 pass, 48 for the alarm server and 3 for the relay |
| The alarm server in Docker, with a real BTCUSDT price | The test message and the alert arrived through ntfy.sh, and it stayed fired after a restart |

## A new look for the interface (31 December 2026)

Published as version 1.6.0.

- **Right click** opens one menu for the place: an alert at the price, alerts for a drawing's edges, edit, delete and reset. It used to set an alert at once. The phone's long press opens the same menu.
- **The side panel** can be put away. Under 720 points it opens over the charts, so the header keeps its room.
- **Indicators** are listed with an eye, their settings and a ×. A hidden one keeps its place and settings.
- **On the chart:** pills for a planned trade, a band for RSI and Stochastic, a tag for the price with the most volume, and 6 to 12 candles of room after the newest one.
- **Paper orders** show their size, cost and fee before they are placed. `Account.estimate` works this out with the same steps as the order. A market order can still differ, because it walks the order book.
- **The search** shows up to 30 finds, and begins with the pairs chosen last.
- **The phone** has icons in the bottom bar, sheets that close with a pull, a keyboard that suits each box, and alerts that a screen reader says.
- **Saved settings:** the new fields (`side_off`, `recent`, `hidden`) have defaults, so older files still read. There are no new files.
- **Left out:** separators in big numbers, digits of equal width, filters in the search, and the big layout in a browser.

| Check | Result |
|---|---|
| Tests | 393 pass, 26 of them new |
| The phone page and the big layout in a headless browser | Looked at in screenshots, at 390 to 1200 points wide |
| The real window, hidden, with live prices | The indicators, the paper panel and hiding the panel work. A copy of older settings opened as before. |

**Not tested:** a real phone, its keyboards, a real screen reader, and the right-click menu and narrow windows in the real window.

## The same alerts on every device (1 January 2027)

Published as version 1.7.0. Devices on the same alarm server now share one list of alerts.

- **Each alert has a `uid`**, made from the device's name, the time and the id. Ids stay a device's own, because they are used again.
- **Deleting is said, not guessed.** A device sends what it has and what was deleted there (`gone`). An alert that is only missing may be new to that device. The server remembers the last 2,000 deleted ones, or a device that was away would bring them back. What a device deletes while the server is away is saved until it has heard.
- **Drawings aren't shared.** A closing alert goes with its line, which only the device with the drawing changes.
- **Older versions still work.** Sharing has its own request, `PUT /shared/NAME`. An older app keeps its own list, and an older server answers 404, after which the app sends its alerts as before.
- **Each device has a key of its own.** A link works once, for an hour, and is exchanged for that key with `POST /join`. The server keeps hashes, in `devices.json`. So one device can be removed, and a link that leaks later is worth nothing. The one key of older servers only gets at the old lists.
- **Only `https`,** or the same computer. A new server listens on 127.0.0.1. An address without `https` that an older version saved isn't used any more, except to say goodbye to it.
- **The key on the PC** is sealed with Windows' own protection (DPAPI) in `pkg/vault`. A little C does that, because Blood would need unsafe code for it.
- **Messages** don't say which alert went off on new servers, because ntfy can read them.
- **Setting up** was some eight steps on the first real phone. `server/setup.mjs` now does those on the PC: it runs the server, gives it Tailscale's address and opens the app with a link (`--connect`). The app follows such a link by itself only to the same computer.
- **A phone scans a code** (`pkg/desk/qr.blood`, written here from the standard). It holds the page's address and, after the #, the server's and a one-time code. The page asks first, because anyone can make such a code. Only a PC connected with a link from the server itself may ask for one (`POST /invite`), so a lost phone can't let others in.
- **Every 15 seconds** an open app asks for news, where it was once a minute.

| Check | Result |
|---|---|
| Tests | 421 pass, and 68 for the alarm server |
| 41 codes of every size, in 492 tilted, blurred pictures | OpenCV read 460 of mine and 453 of its own, and none wrong |
| `setup.mjs`, the real app, the code read from its screen, and the page in a phone-sized browser | Connected after one tap, and nothing was asked before it. The PC noticed and hid the code |
| Made-up and broken codes | Not offered, and nothing was asked |
| The real window, hidden, and the phone page in a headless browser on one server, with live prices | Alerts went both ways, one that went off gave one message, and deleting on the PC and dismissing on the phone reached the other |
| The real app at a server with a made-up certificate | It refused, and sent nothing |
| At a server that sends it on to another address | It didn't follow, and the other address got nothing |
| The link and the key in `charts.db` after connecting | Neither can be found |
| The same link a second time, and a removed device | Both refused |
| Both against the server of version 1.6.1, and connecting the real app to it | They went back to lists of their own |
| A real Android phone, through Tailscale | It connected with one scan, shared the PC's alert and got the test message |
| The server on an always-on Android tablet, in Termux, and a restart of it | It was back within a minute, with the alert and live prices, and the PC connected again by itself |

**Not tested:** an iPhone, the server in Docker after these changes, and sharing for days. Nobody from outside has looked at the security.

## The big layout in a browser (1 January 2027)

Online since the same day, at <https://bloodcharts.github.io/>. The page shows the layout of the Windows app when it is used with a mouse or trackpad and is at least 720 points wide (`small_for`). It changes along with the page, and what was open then shuts. Phones, tablets and narrow pages keep the small layout.

- **`web` is apart from `small`.** `small` says how it looks, and `web` that it runs in a page: the user chooses files, links need `https`, and there are no saved candles to clear.
- **The mouse** goes straight to the scene, as on Windows. Blood lets a scene hear only of a left button without keys, so `meant` in `phone/touch.blood` puts Shift, Ctrl and the right button into the message afterwards.
- **Files** can be dropped on the page. The side panel has a button for a CSV file, and the indicators one for a Lua file.
- **Left out:** moving what is saved between the two.
- **Added on 2 January 2027:** adding a phone to the alarm server from the page. With the big layout it connects as a PC (`pc-`), so the server lets it, if its link came from the server itself. Servers need no update for this. A phone, and a browser that came through another device's code, still can't let others in.

| Check | Result |
|---|---|
| Tests | 432 pass, 11 of them new |
| The page in headless Chrome with live prices, at 1440, 900 and 500 points wide | Search with the arrows, indicators, the right-click menu, an alert, a trendline, two charts, paper trading, a dropped CSV file and changing between the layouts work, without an error |
| At 390 points with touches | The small layout, as before |
| Moving with 8 indicators, at 1440 × 900 and 2560 × 1440, one and two charts | The page's own work is 3.4 to 5.8 ms for half of the frames, and under 9 ms for 99% |
| 200,000 candles with 8 indicators | 3.1 ms, and 4.9 ms for 99%. Zoomed out 8.2 and 13.1 ms |
| Adding a phone: the real server behind a made-up `https` certificate, the page at 1280 points, the code read from its picture, and the page at 390 points with touches | Connected after one tap. The big page noticed, and only its key may add devices |

**Not tested:** a visible window on a real screen, so how smooth it looks, other browsers, a trackpad, a laptop with a touch screen, and the Windows app itself after these changes, except by its tests.

## Backups (1 January 2027)

Published as version 1.8.0. One file with everything that is saved, which the Windows app and the browser version both write and read (`pkg/desk/backup.blood`). It takes what you have from one to the other, and brings it back after a browser's data was cleared.

- **The file** is JSON with the same names and texts as `charts.db` and the page's storage have, and the Lua files. `blood_charts` is the kind of file, now 1, so that an older version can say that it can't read a newer one.
- **All or nothing.** A backup with a part that can't be read is refused before anything changes. A good one is described first and needs a yes.
- **The alarm server isn't in it,** because its key would let anyone with the file change the alerts, and two devices would have one name. A device stays connected to its own server, also if a file says otherwise.
- **Shared alerts stay** when a connected device restores. Those of the backup that were deleted since get a new `uid`, or the server would delete them again.
- **Lua files** are only added. Names that could lead to another folder are left out.
- **On Windows** there is no window to choose a file, because Blood has none. The newest backup in `Documents\Blood Charts` is taken.

| Check | Result |
|---|---|
| Tests | 442 pass, 10 of them new |
| The page in headless Chrome, the real app in a hidden window, and back to an empty browser: two lines, an alert, two indicators, a Lua line and a paper purchase | Everything was the same at the end, but for the time up to which the alert had been checked. The app still had it after a restart |
| A backup cut short, and one that was declined | Refused, and nothing changed |

**Not tested:** a real phone, where the file goes through its share menu, and restoring while connected to a real alarm server, except by tests.

## The page looks like the Windows app (1 January 2027)

Published as version 1.8.0. Both versions draw the same scene, but a browser paints it in its own way. `phone/site/page.js` now paints as Windows does.

- **Letters** are Segoe UI Variable in the cut for their size, with the same widths, kerning and places. The page measures them and tells the program (`Letters`). Other systems keep their own font.
- **Colours** are mixed by light, as on Windows, where a canvas mixes numbers: see-through boxes, soft edges, shadows, and the dark behind a dialog. `over`, `cover` and `extra` work out the colour that looks the same, from the box behind it.
- **Lines and boxes** fill whole dots by the same rule.
- **The box to write in** has the program's size of letters, colours and caret when a mouse is used. On phones it stays at 16 pixels, or they zoom in on it.
- **Differences that stay:** the page has buttons to open CSV and Lua files and to remove a Lua line, and says where its data is. The Windows app can clear its saved candles instead. Letters in the box that is being written in are a little heavier.
- **Fixed on the way:** with `--data`, a restore on a PC without the folder `BloodCharts` left the Lua files out (`add_lua`).

| Check | Result |
|---|---|
| Tests | 443 pass, one of them new |
| The real app in a hidden window and the page in headless Chrome, 1200 × 720, with the same CSV chart | 0.3% of the chart's dots differ by more than 24 of 255, 0.1% of the top bar's, and 1.1% of the tools', along the edges of slanted lines |
| Search, Indicators, Layouts, a tool's menu, replay, the alarm server and the Paper tab, opened in both | Everything is in the same place. The dark behind dialogs is at most 6 of 255 off at the places measured |
| Moving with 8 indicators, up to 2560 × 1440 and two charts | The page's own work is 1.5 to 7.4 ms for half of the frames, and under 13 ms for 99% |

**Not tested:** other browsers, a phone, Windows 10, which doesn't have this font, and a screen at 150% next to the Windows app. There only the page was looked at.

## Everything the same on every device (1 January 2027)

Published as version 1.8.0, and it needs the new server. Devices on the same alarm server now also have the same drawings, watchlist, layouts and indicators (`pkg/desk/sync.blood`).

- **Each thing is a text under a key:** a drawing under its `uid`, a layout under its name, and the two lists under theirs. The server doesn't know what a text means, so it needs no update when drawings get something new.
- **Who changed what** both sides see from `Synced`: the number of the last change that the device saw, and a mark for each text it had then. What differs from its mark was changed here. What has a mark but isn't here was deleted here.
- **The server takes a change only from a device that has seen the one before** (`PUT /kept/NAME`). Otherwise it sends back what it has, and the app decides: its own edit goes again, and an edit counts for more than a deletion. The watchlist is put together from what both added and took off.
- **Deleted things aren't remembered.** After a deletion the server lists all keys that are left.
- **Lost isn't deleted.** `Synced` has a mark of what was saved along with it. If that doesn't fit, as with a full disk or a second window, or if the server starts anew, everything is compared again and nothing is deleted.
- **Nothing moves under the mouse:** while a drawing is held or written in, nothing is sent or taken.
- **Undo** is about what was done on that device. Changes from others are put into the earlier states too.
- **An alert on a drawing** names it (`on`), so every device can move its line. The line is sent before the drawing and once more after it. On a log scale it is as straight as on the device that made the alert.
- **Indicators** are those of the left chart, or clicking the other one would change them everywhere.
- **Not shared:** the paper account, which isn't a list that can be put together, Lua files, and settings such as the theme, the log scale and the open pair.
- **Older versions still work.** An older server doesn't send `kept`, and then only alerts are shared. Version 1.7 leaves `kept` and `on` aside.

| Check | Result |
|---|---|
| Tests | 461 pass, 18 of them new, and 75 for the alarm server, 7 of them new |
| Two devices with 30 random changes, restarts and undos, 60 times over | They always end up the same, and then nothing more is sent |
| The real app in a hidden window and the page in headless Chrome on a local server, with live prices | Lines went both ways. One drawn on the PC was moved and given an alert in the browser, also while the PC was off, and the alert's line followed. Deleting and indicators arrived too |
| A phone-sized page that connects later | It had everything when first looked at, 7 seconds after opening |
| The server stopped while a line was drawn, an indicator added and the page loaded again | Everything was on the other device 4 seconds after it was back |
| Two pages on the server of version 1.7.0, which was then replaced by the new one | Only alerts were shared before, and everything after, without connecting again |
| The server on the Android tablet, updated from 1.7.0 | It kept its alert, devices and settings, and followed live prices again |

**Found by this:** after a start, the PC said that its old line was the newest one, and the server took it. It now waits until it knows.

**Not tested:** sharing all this with a real phone or through the tablet, and days of use. The test server had no `https`, so the browser's rule about that was off.

## Setup

See the [README](../README.md#build-it).
