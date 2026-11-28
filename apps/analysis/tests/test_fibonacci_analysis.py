"""Fibonacci Analysis: each verdict state on a hand-built price path.

Base path (prices): 105 -> 90 (a swing low) -> 120 (a new high above 105, so this is
the impulse) -> then a pullback whose depth decides the state. Move = 30 points, so
the 61.8% level is 120 - 0.618 * 30 = 101.46 and the 78.6% level is 96.42.
"""
from datetime import datetime, timedelta, timezone

from methods import fibonacci_analysis as fa
from methods import swings as sw

T0 = datetime(2026, 11, 2, 3, 45, tzinfo=timezone.utc)
LATER = datetime(2030, 1, 1, tzinfo=timezone.utc)   # every candle is closed


def path(*legs, start=105.0):
    """legs = (target, bars) pairs; returns a list of closes walking linearly between them."""
    closes, p = [start], start
    for target, n in legs:
        step = (target - p) / n
        for _ in range(n):
            p += step
            closes.append(round(p, 4))
    return closes


def candles(closes, wick=0.1, flip=False):
    out = []
    for i, c in enumerate(closes):
        o = closes[i - 1] if i else c
        if flip:
            o, c = 200 - o, 200 - c
        out.append({"ts": (T0 + timedelta(minutes=15 * i)).isoformat(), "open": o, "close": c,
                    "high": max(o, c) + wick, "low": min(o, c) - wick, "volume": 1000})
    return out


BASE = [(90, 10), (120, 30)]


def run(closes, **kw):
    return fa.analyze(candles(closes, flip=kw.pop("flip", False)), "15m", now=LATER, **kw)


def test_levels_are_drawn_on_the_impulse():
    r = run(path(*BASE, (103.5, 15)))
    assert r["impulse"]["direction"] == "UP"
    assert r["impulse"]["start"]["price"] == 89.9 and r["impulse"]["end"]["price"] == 120.1
    move = 120.1 - 89.9
    l618 = next(lv for lv in r["levels"] if lv["ratio"] == 0.618)
    assert abs(l618["price"] - (120.1 - 0.618 * move)) < 0.01
    ext = r["extensions"][0]
    assert abs(ext["price"] - (89.9 + 1.272 * move)) < 0.01


def test_pullback_in_golden_zone_waits_for_confirmation():
    r = run(path(*BASE, (103.5, 15)))
    assert r["retracement"]["zone"] == "GOLDEN"
    assert r["verdict"]["status"] == "IN_ZONE"
    assert r["verdict"]["direction"] == "BULLISH"
    p = r["plan"]
    assert p["side"] == "BUY" and p["entryType"] == "TRIGGER"
    l786 = next(lv for lv in r["levels"] if lv["ratio"] == 0.786)["price"]
    assert p["stop"] < l786                      # stop sits beyond 78.6%
    assert p["targets"][0]["price"] == r["impulse"]["end"]["price"]


def test_engulfing_candle_in_zone_confirms_the_setup():
    closes = path(*BASE, (103, 14)) + [102, 103.5]
    r = run(closes)
    assert r["verdict"]["status"] == "CONFIRMED"
    assert r["confirmation"]["pattern"] == "Bullish engulfing candle"
    assert r["plan"]["entryType"] == "NOW"
    assert r["plan"]["stop"] < r["retracement"]["deepestPrice"]


def test_close_beyond_786_fails_the_setup():
    r = run(path(*BASE, (95, 20)))
    assert r["verdict"]["status"] == "FAILED"
    assert r["plan"] is None


def test_no_pullback_yet_means_wait():
    r = run(path(*BASE, (118.5, 2)))
    assert r["verdict"]["status"] == "WAIT_PULLBACK"
    assert r["plan"]["entryType"] == "ZONE"


def test_down_move_mirrors_to_a_sell():
    r = run(path(*BASE, (103.5, 15)), flip=True)
    assert r["impulse"]["direction"] == "DOWN"
    assert r["verdict"]["direction"] == "BEARISH"
    assert r["plan"]["side"] == "SELL"
    assert r["plan"]["stop"] > r["plan"]["entry"]


def test_user_anchors_replace_the_auto_swing():
    c = candles(path(*BASE, (103.5, 15)))
    anchors = {"start": {"ts": c[10]["ts"], "price": 88.0}, "end": {"ts": c[40]["ts"], "price": 122.0}}
    r = fa.analyze(c, "15m", anchors=anchors, now=LATER)
    assert r["impulse"]["source"] == "user"
    l50 = next(lv for lv in r["levels"] if lv["ratio"] == 0.5)
    assert l50["price"] == 105.0


def test_anchor_start_after_end_is_rejected():
    c = candles(path(*BASE, (103.5, 15)))
    anchors = {"start": {"ts": c[40]["ts"], "price": 88}, "end": {"ts": c[10]["ts"], "price": 122}}
    assert "error" in fa.analyze(c, "15m", anchors=anchors, now=LATER)


def test_too_few_candles():
    assert "error" in fa.analyze(candles([100, 101, 102]), "15m", now=LATER)


def test_explanation_and_checklist_are_complete():
    r = run(path(*BASE, (103.5, 15)))
    titles = [e["title"] for e in r["explanation"]]
    assert titles[0] == "The move" and "What to do now" in titles
    assert len(r["checklist"]) == 6 and r["score"]["total"] == 6
    assert r["methodName"] == "Fibonacci Analysis"


def test_indian_rupee_format():
    assert fa._inr(123456.78) == "₹1,23,456.78"
    assert fa._inr(999.5) == "₹999.50"
    assert fa._inr(25974.9) == "₹25,974.90"


def test_zigzag_finds_the_three_swings():
    c = candles(path(*BASE, (103.5, 15)))
    H, L, C = [x["high"] for x in c], [x["low"] for x in c], [x["close"] for x in c]
    s = sw.zigzag(H, L, sw.atr(H, L, C))
    assert [x.kind for x in s] == ["HIGH", "LOW", "HIGH", "LOW"]
    assert [x.confirmed for x in s] == [True, True, True, False]
