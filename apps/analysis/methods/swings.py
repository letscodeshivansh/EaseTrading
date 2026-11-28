"""Swing highs and lows, found the same way every time (no hand-drawing).

Used by Fibonacci Analysis today, and later by FVG, harmonic patterns and market
structure, so every method sees the same swings.

How it works (an "ATR zigzag"):
  - ATR(14) measures how much this stock normally moves per candle.
  - A swing high is confirmed only once price has fallen at least `k` x ATR below it
    (and the other way round for a swing low). Smaller wiggles are ignored as noise.
  - Because the threshold is in ATRs, the same rule works on a ₹100 stock and a
    ₹10,000 stock, and on 15-minute or daily candles.
  - The latest extreme that has NOT yet been confirmed is returned separately as the
    "running" swing — the move that is still unfolding.
"""
from __future__ import annotations

from dataclasses import dataclass

# Default reversal size, in ATRs, needed to confirm a swing.
DEFAULT_K = 3.0


@dataclass(frozen=True)
class Swing:
    i: int            # bar index
    price: float
    kind: str         # "HIGH" | "LOW"
    confirmed: bool


def atr(highs: list[float], lows: list[float], closes: list[float], n: int = 14) -> list[float]:
    """Wilder's Average True Range. The first bars use the average range so far."""
    out: list[float] = []
    prev_close = None
    value = 0.0
    for i, (h, l, c) in enumerate(zip(highs, lows, closes)):
        tr = h - l if prev_close is None else max(h - l, abs(h - prev_close), abs(l - prev_close))
        value = (value * i + tr) / (i + 1) if i < n else (value * (n - 1) + tr) / n
        out.append(value)
        prev_close = c
    return out


def zigzag(highs: list[float], lows: list[float], atrs: list[float], k: float = DEFAULT_K) -> list[Swing]:
    """Return the swings in time order. All but the last are confirmed; the last is
    the running extreme (confirmed=False) when a move is in progress."""
    n = len(highs)
    if n < 2:
        return []

    swings: list[Swing] = []
    direction = None          # "up" | "down" once the first swing is known
    hi_i = lo_i = 0           # candidate extremes before the first swing
    ext = 0                   # index of the running extreme

    for i in range(1, n):
        thr = k * atrs[i]
        if direction is None:
            if highs[i] > highs[hi_i]:
                hi_i = i
            if lows[i] < lows[lo_i]:
                lo_i = i
            if highs[hi_i] - lows[lo_i] >= thr:
                if lo_i < hi_i:
                    swings.append(Swing(lo_i, lows[lo_i], "LOW", True))
                    direction, ext = "up", hi_i
                else:
                    swings.append(Swing(hi_i, highs[hi_i], "HIGH", True))
                    direction, ext = "down", lo_i
        elif direction == "up":
            if highs[i] >= highs[ext]:
                ext = i
            elif highs[ext] - lows[i] >= thr:
                swings.append(Swing(ext, highs[ext], "HIGH", True))
                direction, ext = "down", i
        else:
            if lows[i] <= lows[ext]:
                ext = i
            elif highs[i] - lows[ext] >= thr:
                swings.append(Swing(ext, lows[ext], "LOW", True))
                direction, ext = "up", i

    if direction == "up":
        swings.append(Swing(ext, highs[ext], "HIGH", False))
    elif direction == "down":
        swings.append(Swing(ext, lows[ext], "LOW", False))
    return swings


def structure(swings: list[Swing]) -> str:
    """Market structure from the last two highs and the last two lows:
    UP (higher highs + higher lows), DOWN (lower highs + lower lows), else SIDEWAYS."""
    highs = [s.price for s in swings if s.kind == "HIGH"][-2:]
    lows = [s.price for s in swings if s.kind == "LOW"][-2:]
    if len(highs) < 2 or len(lows) < 2:
        return "UNKNOWN"
    if highs[1] > highs[0] and lows[1] > lows[0]:
        return "UP"
    if highs[1] < highs[0] and lows[1] < lows[0]:
        return "DOWN"
    return "SIDEWAYS"


def ema(values: list[float], n: int) -> list[float]:
    """Exponential moving average (seeded with the first value)."""
    if not values:
        return []
    a = 2 / (n + 1)
    out = [values[0]]
    for v in values[1:]:
        out.append(out[-1] + a * (v - out[-1]))
    return out
