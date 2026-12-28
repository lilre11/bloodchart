"""Checks indicator values against pandas: values FILE SYMBOL TIMEFRAME | python tools/indicators.py

pandas does the averages and deviations. Prints the largest relative difference of each line and
exits 1 if any is above 1e-9, or if a value is there in one and missing in the other.
"""
import sys
import numpy as np
import pandas as pd

d = pd.read_csv(sys.stdin, na_values=["NaN", "nan", "-nan"])
close, high, low, vol = d.close, d.high, d.low, d.volume


def smooth(x, n, alpha):
    """An exponential average that starts as the plain mean of its first n values."""
    x = x.copy()
    first = x.first_valid_index() + n - 1
    x[first] = x[first - n + 1:first + 1].mean()
    x[:first] = np.nan
    return x.ewm(alpha=alpha, adjust=False).mean()


def ema(x, n):
    return smooth(x, n, 2 / (n + 1))


def expect(name, p):
    if name == "SMA":
        return [close.rolling(int(p[0])).mean()]
    if name == "EMA":
        return [ema(close, int(p[0]))]
    if name == "Bollinger Bands":
        r = close.rolling(int(p[0]))
        mid, off = r.mean(), r.std(ddof=0) * float(p[1])
        return [mid, mid + off, mid - off]
    if name == "VWAP":
        day = pd.to_datetime(d.open_ms, unit="ms").dt.date
        out = ((high + low + close) / 3 * vol).groupby(day).cumsum() / vol.groupby(day).cumsum()
        if d.open_ms[0] % 86_400_000:
            out[day == day[0]] = np.nan
        return [out]
    if name == "RSI":
        n, move = int(p[0]), close.diff()
        up, down = (smooth(m, n, 1 / n) for m in (move.clip(lower=0), -move.clip(upper=0)))
        return [(100 - 100 / (1 + up / down)).where(up + down > 0, (up + down).where(lambda x: x != 0, 50))]
    if name == "MACD":
        fast, slow, sig = map(int, p)
        line = ema(close, fast) - ema(close, slow)
        signal = ema(line, sig)
        return [line, signal, line - signal]
    if name == "ATR":
        n = int(p[0])
        ranges = pd.concat([high - low, (high - close.shift()).abs(), (low - close.shift()).abs()], axis=1).max(axis=1)
        return [smooth(ranges, n, 1 / n)]


bad = False
print(f"{len(d)} candles")
for col in d.columns[6:]:
    label, k = col.rsplit("/", 1)
    words = label.split()
    params = [w for w in words if w[0].isdigit()]
    name = " ".join(w for w in words if not w[0].isdigit())
    want, got = expect(name, params)[int(k)], d[col]
    holes = int((want.isna() != got.isna()).sum())
    # MACD lines cross zero, so they are measured against the price.
    size = close if name == "MACD" else want.abs()
    worst = float(((want - got).abs() / size).max())
    wrong = holes > 0 or not worst < 1e-9
    bad |= wrong
    print(f"{'WRONG' if wrong else 'ok':5} {label:24} line {k}: {int(got.notna().sum())} values, largest difference {worst:.1e}, {holes} missing in one")
sys.exit(bad)
