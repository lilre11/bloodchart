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


def atr(n):
    ranges = pd.concat([high - low, (high - close.shift()).abs(), (low - close.shift()).abs()], axis=1).max(axis=1)
    return smooth(ranges, n, 1 / n)


def supertrend(n, width):
    """The line under the price while it rises, and the one over it while it falls."""
    mid, off = (high + low) / 2, atr(n) * width
    tops, bottoms, c = (mid + off).to_numpy(copy=True), (mid - off).to_numpy(copy=True), close.to_numpy()
    under, over = np.full(len(c), np.nan), np.full(len(c), np.nan)
    rising = False
    for i in range(n - 1, len(c)):
        if i >= n:
            tops[i] = min(tops[i], tops[i - 1]) if c[i - 1] <= tops[i - 1] else tops[i]
            bottoms[i] = max(bottoms[i], bottoms[i - 1]) if c[i - 1] >= bottoms[i - 1] else bottoms[i]
            rising = c[i] >= bottoms[i] if rising else c[i] > tops[i]
        if rising:
            under[i] = bottoms[i]
        else:
            over[i] = tops[i]
    return [pd.Series(under), pd.Series(over)]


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
        return [atr(n)]
    if name == "Supertrend":
        return supertrend(int(p[0]), float(p[1]))
    if name == "Stochastic":
        n, slow, sig = map(int, p)
        top, bottom = high.rolling(n).max(), low.rolling(n).min()
        place = ((close - bottom) / (top - bottom) * 100).mask(top == bottom, 50)
        line = place.rolling(slow).mean()
        return [line, line.rolling(sig).mean()]
    if name == "Ichimoku":
        a, b, c = ((high.rolling(int(n)).max() + low.rolling(int(n)).min()) / 2 for n in p)
        far = int(p[1]) - 1
        return [a, b, ((a + b) / 2).shift(far), c.shift(far), close.shift(-far)]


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
