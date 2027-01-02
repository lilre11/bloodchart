# Blood Charts

A native Windows app for live charts of crypto, stocks, ETFs, commodities and a few currencies, written in [Blood](https://github.com/anomalyco/blood). It shows Binance's public prices and, if you turn them on, Istanbul and US stocks from Yahoo. It needs no account or key, and has no code that can place a real order.

![BTCUSDT 4h with a trendline, EMA and RSI](docs/screenshot.png)

**Early and experimental.** Blood is pre-alpha, and its Windows support is experimental. Don't rely on this app for trading decisions; nothing here is financial advice.

## Download

Get `bloodcharts-windows-x86_64.exe` from the [latest release](https://github.com/lilre11/bloodchart/releases/latest) and open it. There is nothing to install. It needs 64-bit Windows 10 or 11.

The file isn't signed, so Windows may warn that it doesn't know the publisher. To open it anyway, choose **More info**, then **Run anyway**. `SHA256SUMS.txt` in the release has its checksum.

## What it does

- **Charts:** live candles from 1 minute to 1 month, for any spot pair on Binance, and for its futures contracts on stocks, ETFs, commodities and currencies. Candles are saved, so a chart opens from disk. The open pair's other timeframes and the rest of your watchlist are loaded ahead.
- **[Istanbul and US stocks](#istanbul-and-us-stocks)** from Yahoo, up to 15 minutes late. Off until you turn them on.
- **Comparing:** up to three other pairs or stocks as lines on the same chart, in percent.
- **The time left** until the candle closes, under the last price.
- **Two charts side by side**, both live, each with its own pair, timeframe and indicators.
- **Indicators:** SMA, EMA, Bollinger Bands, VWAP, RSI, MACD, ATR, Supertrend, Stochastic, Ichimoku and a volume profile of the candles on screen, up to 8 at once.
- **[Your own indicators](#write-an-indicator)**, in small Lua files.
- **Drawings:** 91 tools: lines, channels and pitchforks, Fibonacci and Gann, chart patterns and Elliott waves, planned trades, forecasts and volume profiles, shapes and brushes, notes, icons, emojis and stickers. With undo, favourites and a magnet that snaps to candle prices. They belong to their pair and show on every timeframe.
- **A ruler** that measures a move: in price and percent, in candles, in time and in volume.
- **Layouts:** save a pair, timeframe and set of indicators under a name.
- **Watchlist and alerts**, on a price, or on a candle that closes above or below a line or rectangle you drew. Alerts only go off while the app is open, but it catches up on the minutes it missed, up to about two weeks. To get them on your phone while it is closed, you can run [your own alarm server](#alerts-while-the-app-is-closed).
- **[Paper trading](#paper-trading-and-replay)** with 10,000 pretend USDT: market, limit and stop orders, with fees, short selling, and results such as your win rate and biggest drop.
- **[Bar replay](#paper-trading-and-replay)** with a practice account.
- **[CSV files](#open-a-csv-file)** with your own candles.

## Use it

Every icon says what it is for when the mouse is on it. In a window narrower than 1,000 points, the ones at the top right are under the drawing tools instead.

| To do this | Do this |
|---|---|
| Open another pair | Press `/`, or click the pair's name at the top left. Type, choose with ↑ and ↓, and press Enter. |
| Zoom, move | Scroll the mouse wheel, drag the chart |
| Show equal percentages at equal heights | **log** at the top right. Charts with prices of 0 or less stay as they are. |
| Show percentages instead of prices | The candles at the top right, then **Percentages instead of prices**. They count from the first candle on screen. |
| Compare with other pairs or stocks | The candles at the top right, then **Compare with another pair**. All lines start at 0% at the first candle on screen, and move with the chart. The same menu removes them. |
| Stretch or squeeze the prices | Drag the prices at the right up or down, or scroll or pinch on them. Double-click them, or click **Auto** under them, to fit the candles again. |
| Show Heikin Ashi candles or a line | The candles at the top right. Heikin Ashi candles are averages, so their prices aren't real ones; the price at the right still is. Indicators, alerts and orders always use the real prices. |
| Change how the chart looks | The gear at the top right, or **Chart settings** under the candles there. On a phone it is under **More**. Start from one of the looks, then change what you like: a solid or gradient background, the grid, the crosshair, the pair's name as a watermark, the scales, the room above and below the candles, the candle colours, and whether **Volume bars** show. |
| Hide the volume bars | Right-click the chart, or hold a finger on it, and choose **Hide volume bars**. The switch is also in **Indicators**, in the candles menu (**More** on a phone) and in **Chart settings**. It stays as you leave it, whichever look you choose. |
| Go back to the newest candle | Double-click the chart |
| Add an indicator, change its settings or hide it for a while | **Indicators** at the top. The eye beside an indicator hides it, and × removes it. |
| See at which prices the most was traded | **Vol. profile** in the indicators. It counts the candles on screen and changes as you move. The line is the price with the most volume, and the stronger rows hold 70% of it. |
| Draw | The buttons on the left hold the tool last used of their kind. The small arrow at their side, which shows under the mouse, opens the others. Then click the chart once for every point the tool needs, or drag if it needs two. Drag for the brushes. A path goes on until a double click, Enter or the right mouse button, which gives up any other tool. Alt+T is a trendline, Alt+H a level, Alt+J a horizontal ray, Alt+V a vertical line, Alt+C a cross line, Alt+F Fibonacci levels and Alt+Shift+R a rectangle. Shift keeps a line straight and a rectangle square. |
| Change a drawing's colour or line width | Click the drawing and choose on the bar under the chart. New drawings from the same tool start the same. **Auto** brings the usual colours back. |
| See how much to buy or sell | Click a planned trade (the long or short tool) and write your account and the percentage to risk. The chart then shows the size that loses that much at the stop, without fees. |
| Keep favourite tools at hand | The star beside a tool in its menu puts it on a bar over the chart. Drag the bar by the dots at its left end to put it anywhere on the charts, except on a phone. The star button on the left hides it. |
| Change the cursor | The arrow at the first button: cross, dot, arrow, a red spot for presenting, a trail of sparks, or an eraser that removes the drawings it touches |
| Write a table, a post or an idea | In a table, `;` ends a row and `,` a cell. A post takes a link to a post on X, an idea a link or your own words. |
| Undo a change to a drawing | Ctrl+Z, and Ctrl+Y to do it again |
| Snap to open, high, low and close | The magnet on the left, on by default. Its small arrow chooses the weak one, which snaps when a price is near, or the strong one, which always does, and whether indicators count too. Hold Ctrl to turn the magnet around for a moment. |
| Keep a tool in hand, or lock the drawings | The buttons under the magnifying glasses |
| Hide drawings, indicators, or positions and orders | The eye on the left hides the drawings. Its arrow has the others, and all of them. |
| Choose where new drawings show | The button beside the eye: in every layout, only in the open one, or only on the chart they are made on |
| Zoom in on a part | The magnifying glass with a plus, then click two corners of the part or drag across it. The one with a minus goes back. A double click, or **Auto** at the bottom right, fits the prices to the candles again. |
| Go through the watchlist | ↑ and ↓ |
| Change the timeframe | The buttons, from 1 minute to 1 month (`1M`). 1 to 8 are 1m, 5m, 15m, 30m, 1h, 4h, 1d and 1w. |
| Change or remove a drawing | Drag it or one of its handles. With Shift it moves in one direction only, and with Ctrl you drag a copy. Click it and press Delete to remove it. The bin on the left removes the picked one, or with none picked offers to remove all drawings, all indicators, or both. |
| Measure a move | The ruler on the left, or hold Shift, then click two places or drag. The next click clears it. |
| Show two charts | The button with two halves at the top right. Click a chart to make it the active one, which the buttons, drawing and paper trading are about. The button again closes the other one, and the × above a chart closes that one. The crosshair shows the same moment on both, and the chain beside the button makes both show the same pair. |
| Save the chart as a picture | The camera at the top right, or Ctrl+Alt+S. It saves what the charts show, without the buttons, in `Pictures\Blood Charts`. |
| See what can be done at a place | Right-click the chart. The menu sets an alert at that price and resets the view. On a drawing it also has alerts for its edges, **Edit text** and **Delete drawing**. Locked drawings can't be changed there. |
| Set an alert | Right-click the chart at a price and choose **Alert when the price reaches** it, or type a price under **Alerts** and press Enter |
| Change or cancel an alert | Each waiting alert has a small tag on the chart, and one at a price also has a dashed line. Drag the tag or the line up or down to move it. Click it to write another price or to cancel it. Where there are too many tags, **+2** opens a list of the rest. |
| Be alerted when a candle closes past a drawing | Choose the timeframe, such as 15m. Right-click a line or rectangle, then **Alert when 15m closes above** or **below**. Choose it again to take it away, or click its tag on the chart to cancel it or to wait for the other side. |
| Replay the past | The two arrows at the top right, then click a candle. → shows the next candle, and Space plays and pauses. |
| Hide the watchlist and paper panel | The last button at the top right. In a window narrower than 720 points it opens the panel over the charts, and a click beside it closes it. |
| Close a menu or put a tool down | Esc |

An alert that goes off shows in the window, and in its title in the taskbar. There are no Windows notifications or sounds.

**Alerts on a drawing** wait for a candle's close, so a wick doesn't set them off. They go off once.

- They keep their timeframe when you open another one, and follow the drawing when you move it.
- They work on trendlines, rays, extended, info and angle lines, horizontal lines and rays, cross lines and rectangles. For a rectangle, above means its top and below its bottom.
- Lines and rectangles count on past their ends. The list under **Alerts** shows where a line is now.
- If the price is already past the drawing, the next close sets the alert off.
- There are none on 1M candles. For stocks they need 30m or less and a level line or a rectangle, and the last candle of a day only counts once the next day begins.

## Alerts while the app is closed

This is optional, and off until you set it up. A small server that you run yourself, on an old PC, a Raspberry Pi or a rented server, watches your alerts and sends a message to your phone. Blood Charts has no server of its own for this and gets nothing from yours.

[`server/`](server/README.md) says how to set it up: one command on the PC, and a code to scan with the phone.

All devices on the same server have the same alerts, drawings, watchlist, layouts and indicators. What you change on the PC changes on the phone within about 15 seconds while the app is open there, and the other way round. What you change without a connection follows later. If two devices changed the same drawing, the change that reaches the server last counts, and a change counts for more than a deletion. The open pair and timeframe, other settings, Lua files and the paper account stay each device's own.

## Stocks, ETFs, gold and currencies

Press `/` and type a ticker, such as `AAPL`, `SPY` or `XAU`. There are two kinds:

- **`SPYUSDT.P`**, with `.P` at the end, is a Binance futures contract.
- **`SPYBUSDT`**, with a `B` after the ticker, is a token on Binance's spot market.

Both follow the real price but trade around the clock, so their candles aren't those of Nasdaq or the NYSE. Contracts only have history from the day Binance listed them, mostly in 2026.

Paper trading only takes pairs priced in USDT, so `EURUSDUSDC.P` can be charted but not traded. Binance's crypto futures aren't included.

## Istanbul and US stocks

These are the real shares, ETFs and indexes, such as `THYAO.IS`, `XU100.IS` or `AAPL.US`. To turn them on, press `/` and choose **Also find Istanbul and US stocks**. Then type a ticker or a company's name.

- **The prices come from Yahoo**, for personal use. Yahoo doesn't offer this officially, so it can stop working any day.
- **They are up to 15 minutes late**, so alerts on them go off late too. The chart asks for new prices every 15 seconds, and less often while nothing changes.
- **How far back:** 1-minute candles go back 7 days, 5 to 30 minutes 60 days, hours 2 years, and days as far as Yahoo has them.
- **Not saved on your PC**, because old prices change after a stock split. They are downloaded each time.
- **No paper trading and no countdown** for them.

## On a phone

The phone version is a web page that runs the same program as the Windows app, laid out for fingers. Open **<https://bloodcharts.github.io/>** on your phone. Added to the home screen, it opens like an app, even without a connection.

On a computer the same page looks and works like the Windows app, as long as it is used with a mouse and is at least 720 points wide. CSV files and Lua indicators are opened with buttons there, or dropped on the page.

- **It has everything** the Windows app has: all drawing tools, indicators, layouts, two charts, comparing, alerts, paper trading, replay, Istanbul and US stocks, pictures, CSV files and Lua indicators. The buttons at the bottom open them.
- **Touch:** drag to move, pinch to zoom, and drag the prices to stretch them. A double tap goes back to the newest candle.
- **Hold a finger** on the chart, then move it to read candles. Let go without moving for an alert on that price or drawing.
- **Tap an alert** on the chart to change its price or cancel it, or drag it up or down.
- **Draw:** choose a tool, then tap where each point goes, or drag to aim and let go. Tap a drawing to change its colour or width, or to delete it.
- **Alerts only go off while the page is open and on the screen.** When you come back, it checks the minutes you missed. [Your own alarm server](#alerts-while-the-app-is-closed) can watch them meanwhile.
- **Stocks** come through a small relay, because Yahoo doesn't let web pages read its prices. It passes on what you search for and open, and keeps no record of it. Its code is in [`phone/worker/`](phone/worker/worker.js).
- **Nothing is shared** between the phone and the PC, unless both use [your own alarm server](#alerts-while-the-app-is-closed). Then they have the same alerts, drawings, watchlist, layouts and indicators. The phone keeps its settings, drawings, alerts and last charts in its browser. [A backup](#your-data) takes everything from one to the other.

## Paper trading and replay

The **Paper** tab buys and sells at live prices with pretend money. Nothing is sent to an exchange.

- **Market orders** fill from the real order book. **Limit orders** fill only once the price has gone past them. **Stop orders** fill at their price, or worse if the price jumps over it.
- **Short** sells borrowed coins, and **Buy back** closes the short. It sets aside as much money as you sell for, and can't lose more than that: once it is gone, at about twice the price, the short is closed.
- **One direction at a time.** Sell what you hold of a pair before you short it, and the other way round.
- **Every trade costs 0.1%.** Leverage, funding payments and interest on borrowed coins aren't simulated.
- **Waiting orders** are checked against the minutes missed while the app was closed, up to about 13 days.
- **Results** appear after the first closed trade: how many you won, the average win and loss, the biggest drop, fees, and a curve of the balance. Every sale and buying back counts as one trade, and open positions don't count. They cover the newest 500 trades.

**Replay** hides everything after the candle you click, so neither indicators nor orders can see ahead. It has its own practice money, which is gone when you leave the replay. Your paper account and alerts carry on with live prices.

## Open a CSV file

Drag it onto the program, or run `charts.exe FILE.csv`. It needs a header row with `time` (or `date`), `open`, `high`, `low` and `close`. `volume` is optional.

```csv
time,open,high,low,close,volume
2026-12-01 00:00,100.00,100.59,99.71,100.52,76.4
```

Times are UTC: a date, a date and time, or Unix seconds or milliseconds. Prices use a point, not a comma. A file can be replayed, but not traded or given alerts. There is one to try in [`examples/sample.csv`](examples/sample.csv).

## Your data

- **On your PC:** candles, settings, drawings, alerts and the paper account are in one file, `charts.db`, in `%LOCALAPPDATA%\BloodCharts`. `--data FILE` uses another file. **Clear saved candles** at the bottom of the Watchlist tab clears cached candles while keeping your settings, drawings, alerts and paper account. To start fresh, close the app and delete the files that begin with `charts.db`; your Lua files stay.
- **Backups:** **Save a backup**, at the bottom of the Watchlist tab and under **More** on a phone, puts your settings, drawings, alerts, layouts, paper account and Lua indicators in one file. The Windows app saves it in `Documents\Blood Charts`, and a browser in its downloads. **Restore a backup** first says what is in the file, and then replaces what you have with it. Windows takes the newest one in that folder, and a browser lets you choose it, or drop it on the page. Lua files that are there already stay. The key of an alarm server isn't in it, but anyone who has the file can read the rest.
- **To move from the Windows app to the browser,** or back, save a backup in one and restore it in the other.
- **Online:** the app connects to Binance's public addresses, to download prices. If you put a post from X on a chart, it asks `publish.x.com` once what that post says. If you turn on stocks, it asks Yahoo for their prices, and Yahoo sees what you search for and which stocks you open. If you connect it to [your own alarm server](server/README.md), it sends your alerts, drawings, watchlist, layouts and indicators there and gets those of your other devices, only over `https`. It connects to nothing else. It has no accounts, keys, ads or tracking.
- **The key of your alarm server** is the only secret that the app keeps. On Windows only your own account can read it. In the phone's browser it isn't encrypted.
- **One window saves.** A second window on the same file still works, but says "Not saving" and keeps nothing.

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

`bash phone/build.sh` builds the [phone version](#on-a-phone) into `dist/phone/`. `bash phone/publish.sh` also puts it online, by pushing the built files to their own repository. Stocks there need the relay in `phone/worker/`: `npx wrangler deploy` in that folder puts it on your Cloudflare account, and its address goes into the file `phone/worker/address`.

## Write an indicator

Save this as `mid.lua` in `%LOCALAPPDATA%\BloodCharts`, then choose it at the bottom of the **Indicators** menu:

```lua
name = "Middle"

function bar(o, h, l, c, v, t)
  return (h + l) / 2
end
```

`bar` is called once for each closed candle, oldest first. Return a number to draw it, or `nil` for a gap. `pane = true` gives the line its own pane. Up to 6 scripts work at once, and a saved change shows within about a second. There are more in [`examples/`](examples). `charts.exe --lua FILE.lua` uses that script instead of those in the folder.

Scripts are Lua 5.1 in a sandbox, without files or the network. They see the newest 1,000 closed candles. `t` is the candle's opening time in Unix seconds. A script with a mistake, or one that never ends, shows an error at the top and leaves the rest of the app alone.

## How well it is tested

| Check | Result |
|---|---|
| Saved candles against a fresh Binance download | 9,469 candles, two pairs, four timeframes: none missing, none different |
| Connection refused for 3 minutes, then silent for 3 minutes | Reconnected both times, with no candle missing |
| Indicators against pandas, on 7,326 real candles | All match to 3 parts in a trillion |
| 30 paper orders over three days of real candles | Every fill, fee and gain matches a separate calculation |
| 25 short trades over three days of real candles, one closed by force | Every fill, fee and gain matches a separate calculation |
| 200,000 candles with 8 indicators, moving and zooming | Half of the frames under 5.6 ms, the pace of the 180 Hz screen, and 99% under 8.6 ms, on one PC with integrated graphics |
| Stock candles from Yahoo against a separate calculation | 66,350 candles of three stocks, every timeframe: none missing, none different |
| Alarm server: 16 closing alerts that waited 10 hours, against a separate calculation from Binance's own candles | The same candle and price for the 14 that went off, and 2 rightly kept waiting |
| The same in the browser version, in Chrome on that PC | The page's own work takes under 3.1 ms for half of the frames and 4.9 ms for 99%. Zoomed out, 8.2 ms and 13.1 ms |
| Automated tests | 461 pass, and 75 for the alarm server |

**Not tested:** a full day without a break. The longest recording ran for about 3.5 hours, with every candle correct. Indicators haven't been compared with TradingView's own values.

The details are in [the plan](docs/PLAN.md).

## Limits

- **Blood's TLS code**, which encrypts the connection to Binance, hasn't been audited. That is one reason the app has no keys and no real orders.
- **An alert can miss a spike in the minute you make it**, if it falls between two price updates. Every later minute is checked by its high and low.
- **At most:** 8 indicators, 6 Lua scripts, 60 drawings a pair, 30 layouts, 40 pairs in the watchlist, 40 waiting alerts and 40 waiting paper orders.

## Find your way around

| Folder | What is in it |
|---|---|
| `app/` | The Windows app around the shared program: its window, downloads and storage, and three command-line tools: `record`, `values` and `luavalues` |
| `pkg/desk/` | The program itself, the same on Windows and the phone: what you can do, and how it looks, with the widgets and dark colours of Blood's own UI package |
| `pkg/` | One package each for candles, indicators, chart geometry, alerts, paper trading, Lua scripts, storage, protecting the saved key (`vault`, with a little C), the price sources (`market`) and downloading from them (`feed`) |
| `phone/` | The phone version around the shared program: touches, prices and painting as a package, the web page, and the relay for stocks (`worker/`) |
| `server/` | The optional [alarm server](server/README.md), in JavaScript for Node |
| `examples/` | Lua indicators and a sample CSV file |
| `tools/` | Scripts that check saved candles against Binance and indicators against pandas, and one that drives the app in a hidden window |
| `docs/PLAN.md` | The design, the limits, and what was tested with which result |

## Licence

Copyright © 2026 Emre Yılmaz. Blood Charts is free software under the [GNU Affero General Public License, version 3 only](LICENSE) (AGPL-3.0-only), without any warranty. You may use, change and share it. If you share a changed version, or let others use one over a network, you must offer them its source under the same licence.

- **Commercial licence:** to use the code in a product without those terms, ask for a separate licence by [opening an issue](https://github.com/lilre11/bloodchart/issues).
- **Older versions:** everything published up to and including 1.6.0 stays under the MIT License it came with.
- **Contributions:** ideas and bug reports are welcome. Code from others can't be accepted yet, because it first needs an agreement that allows both licences. See [CONTRIBUTING.md](CONTRIBUTING.md).

The download also contains parts of Blood; their licences are in `THIRD-PARTY-LICENSES.txt` in each release. Not affiliated with Binance, Yahoo or TradingView. Their data comes under their own terms.
