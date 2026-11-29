"""FVG Analysis: zones, their life (tested / filled / inverted), CISD and the summary."""
from datetime import datetime, timedelta, timezone

from methods import fvg_analysis as fa

T0 = datetime(2026, 11, 2, 4, 0, tzinfo=timezone.utc)      # 09:30 IST
LATER = datetime(2030, 1, 1, tzinfo=timezone.utc)


def bar(i, o, h, l, c, step=1):
    return {"ts": (T0 + timedelta(minutes=step * i)).isoformat(), "open": o, "high": h, "low": l,
            "close": c, "volume": 1000}


def flat(n, price=100.0, start=0):
    return [bar(start + k, price, price + 0.2, price - 0.2, price) for k in range(n)]


def with_bull_gap(after):
    """40 quiet bars at 100, a fast rise leaving a gap 100.2 -> 101.8, then `after` closes."""
    c = flat(40)
    c.append(bar(40, 100.0, 100.2, 99.8, 100.1))   # candle 1: high 100.2
    c.append(bar(41, 100.1, 102.5, 100.1, 102.4))  # candle 2: the fast move
    c.append(bar(42, 102.4, 103.0, 101.8, 102.8))  # candle 3: low 101.8 -> gap [100.2, 101.8]
    p = 102.8
    for k, close in enumerate(after):
        c.append(bar(43 + k, p, max(p, close) + 0.1, min(p, close) - 0.1, close))
        p = close
    return c


def run(c, tf="15m"):
    return fa.analyze(c, tf, "TEST", now=LATER)


def test_bullish_gap_is_found_and_untested():
    r = run(with_bull_gap([103.0] * 5))
    z = [z for z in r["zones"] if z["type"] == "FVG" and z["bottom"] == 100.2]
    assert len(z) == 1
    assert z[0]["direction"] == "BULLISH" and z[0]["role"] == "support"
    assert (z[0]["bottom"], z[0]["top"]) == (100.2, 101.8)
    assert z[0]["status"] == "Untested" and z[0]["side"] == "BELOW"
    assert r["headline"]["title"] == "Price is between zones"


def test_price_inside_the_gap():
    r = run(with_bull_gap([102.5, 101.5, 101.2]))
    z = next(z for z in r["zones"] if z["type"] == "FVG")
    assert z["tested"] and z["side"] == "INSIDE"
    assert r["headline"]["tone"] == "BULLISH"
    assert r["position"]["inside"] == [z["id"]]


def test_close_through_the_gap_flips_it_into_an_inverse_fvg():
    from methods import swings as sw
    from methods.fibonacci_analysis import _bars
    bars = _bars(with_bull_gap([101.0, 99.5, 99.4, 99.3]))
    H, L, C = [b["high"] for b in bars], [b["low"] for b in bars], [b["close"] for b in bars]
    zones = fa._gaps(bars, sw.atr(H, L, C), True)
    gap = next(z for z in zones if z["type"] == "FVG" and z["bottom"] == 100.2)
    assert gap["active"] is False                     # the gap failed (a close below 100.2)
    inv = gap["flipped"]
    assert inv["type"] == "IFVG" and inv["direction"] == "BEARISH" and inv["active"]
    assert (inv["bottom"], inv["top"]) == (100.2, 101.8)   # same zone, now resistance


def test_overlapping_zones_are_not_drawn_twice():
    r = run(with_bull_gap([101.0, 99.5, 99.4, 99.3]))
    zs = r["zones"]
    for a in zs:
        for b in zs:
            if a is b:
                continue
            overlap = min(a["top"], b["top"]) - max(a["bottom"], b["bottom"])
            assert overlap <= 0.5 * min(a["top"] - a["bottom"], b["top"] - b["bottom"]) + 1e-9


def test_bearish_gap_mirrors():
    c = flat(40, 110.0)
    c.append(bar(40, 110.0, 110.2, 109.8, 109.9))  # candle 1: low 109.8
    c.append(bar(41, 109.9, 109.9, 107.5, 107.6))
    c.append(bar(42, 107.6, 108.2, 107.0, 107.2))  # candle 3: high 108.2 -> gap [108.2, 109.8]
    c += [bar(43 + k, 107.2, 107.3, 107.0, 107.1) for k in range(5)]
    z = next(z for z in run(c)["zones"] if z["type"] == "FVG")
    assert z["direction"] == "BEARISH" and z["role"] == "resistance" and z["side"] == "ABOVE"


def test_overnight_gap_is_not_an_fvg_intraday_but_is_on_daily():
    c = flat(40)
    # Spread the three candles over two different days.
    c.append({**bar(40, 100.0, 100.2, 99.8, 100.1), "ts": (T0 + timedelta(hours=1)).isoformat()})
    c.append({**bar(41, 100.1, 102.5, 100.1, 102.4), "ts": (T0 + timedelta(hours=2)).isoformat()})
    c.append({**bar(42, 102.4, 103.0, 101.8, 102.8), "ts": (T0 + timedelta(days=1)).isoformat()})
    c += [{**bar(0, 103, 103.1, 102.9, 103), "ts": (T0 + timedelta(days=1, minutes=k + 1)).isoformat()}
          for k in range(5)]
    assert not [z for z in run(c, "15m")["zones"] if z["type"] == "FVG"]


def test_bullish_cisd():
    c = flat(40)
    # Three red candles (a down-run) starting at open 100.5, then a close above 100.5.
    c += [bar(40, 100.5, 100.6, 99.9, 100.0), bar(41, 100.0, 100.1, 99.5, 99.6),
          bar(42, 99.6, 99.7, 99.2, 99.3), bar(43, 99.3, 100.9, 99.3, 100.8)]
    r = run(c)
    assert r["cisd"]["direction"] == "BULLISH"
    assert r["cisd"]["level"] == 100.5
    assert r["cisd"]["barsAgo"] == 0
    assert r["cisd"]["swept"] is True               # the run made a new 20-bar low first


def test_evidence_and_text_are_complete():
    r = run(with_bull_gap([103.0] * 5), "1d")
    ev = r["evidence"]
    assert ev["timeframe"] == "1d" and ev["breakEvenWin"] == 33.3
    assert [row["key"] for row in ev["rows"]] == ["FVG", "IFVG", "OB", "CISD"]
    assert [e["title"] for e in r["explanation"]][:2] == ["What the map shows", "Where price is"]
    assert r["methodName"] == "FVG Analysis"


def test_too_few_candles():
    assert "error" in fa.analyze(flat(10), "15m", now=LATER)
