"""Compares saved candles with a fresh Binance download: compare.py FILE [SYMBOL TIMEFRAME].

Prints every missing or different candle, and exits 1 if there are any.
"""
import json, sqlite3, sys, urllib.request

db = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
only = tuple(sys.argv[2:4])
failed = False
for symbol, tf in db.execute("select distinct symbol, timeframe from candles").fetchall():
    if only and only != (symbol, tf):
        continue
    saved = {r[0]: r[1:] for r in db.execute(
        "select open_ms, open, high, low, close, volume from candles where symbol = ? and timeframe = ?", (symbol, tf))}
    first, last, real = min(saved), max(saved), {}
    base = "https://fapi.binance.com/fapi/v1" if symbol.endswith(".P") else "https://api.binance.com/api/v3"
    at = first
    while at <= last:
        page = json.load(urllib.request.urlopen(
            f"{base}/klines?symbol={symbol.removesuffix('.P')}&interval={tf}&startTime={at}&endTime={last}&limit=1000"))
        if not page:
            break
        real.update({r[0]: tuple(float(x) for x in r[1:6]) for r in page})
        at = page[-1][0] + 1
    missing = sorted(set(real) - set(saved))
    extra = sorted(set(saved) - set(real))
    different = sorted(t for t in real if t in saved and saved[t] != real[t])
    print(f"{symbol} {tf}: {len(saved)} saved, {len(real)} at Binance, {len(missing)} missing, {len(different)} different, {len(extra)} extra")
    for name, times in (("missing", missing), ("different", different), ("extra", extra)):
        for t in times[:20]:
            print(" ", name, t, saved.get(t), real.get(t))
    failed |= bool(missing or different or extra)
sys.exit(failed)
