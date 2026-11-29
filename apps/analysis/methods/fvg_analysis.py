"""FVG Analysis: a map of fair value gaps, inverse FVGs, order blocks and CISD.

This is a MAP, not a signal: it shows where price moved fast (and where many traders
watch), which zones are still active, where price sits relative to them, and the
latest change in state of delivery (CISD). It gives no buy/sell plan, because our
test on NSE data (docs/FVG_RESEARCH.md) found these zones hold about as often as
random levels. The measured numbers are returned with every answer.

Rules (same as the research script, so the app and the evidence agree):
  Bullish FVG : candle 3 low  > candle 1 high  -> zone [c1 high, c3 low]
  Bearish FVG : candle 3 high < candle 1 low   -> zone [c3 high, c1 low]
                (intraday: all 3 candles in the same session; size >= 0.1 ATR)
  Gap life    : touched -> "tested"; a wick through the far edge -> filled (gone);
                a CLOSE beyond the far edge -> it flips into an inverse FVG.
  Inverse FVG : a failed gap with the opposite meaning (failed bullish -> resistance);
                gone when a candle closes back beyond its other edge.
  Order block : last opposite candle before a 3-candle move that closes beyond the
                10-candle high/low and travels >= 1.5 ATR; gone on a close beyond it.
  CISD        : a run of >= 2 same-colour candles; a later candle (within 5) closes
                beyond the open of the run's first candle. "Swept" = the run made a
                new 20-candle low/high first.
"""
from __future__ import annotations

from datetime import datetime, timezone

from . import swings as sw
from .fibonacci_analysis import IST, TF_WORDS, _bars, _inr, _is_forming, _ist, _iso, _r

VERSION = "fvg-1.0"
METHOD = "FVG"
METHOD_NAME = "FVG Analysis"

MIN_SIZE_ATR = 0.1
MAX_PER_SIDE = 4           # nearest active zones kept above and below price (calm chart)
CISD_LOOKBACK = 40
PRESSURE_WINDOW = 50

# Measured on NSE data, 2026-11-29 (docs/FVG_RESEARCH.md §4). Win = reached 2x risk.
# Break-even win rate at 2R is 33.3%. netR = average result per trade after costs.
EVIDENCE = {
    "15m": {"fill": (85, 84), "FVG": (26.6, 26.4, -0.54), "IFVG": (25.6, 26.1, -0.54),
            "OB": (27.5, 25.1, -0.24), "CISD": (32.6, 32.0, -0.15)},
    "30m": {"fill": (84, 84), "FVG": (26.4, 25.9, -0.34), "IFVG": (23.1, 25.1, -0.48),
            "OB": (30.8, 25.3, -0.06), "CISD": (33.9, 32.6, -0.06)},
    "1h": {"fill": (85, 85), "FVG": (25.6, 26.7, -0.25), "IFVG": (28.1, 26.9, -0.25),
           "OB": (28.2, 26.6, -0.18), "CISD": (32.2, 31.9, -0.10)},
    "1d": {"fill": (81, 80), "FVG": (29.5, 28.5, -0.06), "IFVG": (28.4, 28.2, -0.07),
           "OB": (30.6, 30.8, -0.04), "CISD": (32.5, 32.9, 0.00)},
}
LABELS = {"FVG": "Fair value gap", "IFVG": "Inverse FVG", "OB": "Order block", "CISD": "CISD"}

RELIABILITY_NOTE = (
    "How reliable is this? On NSE data (27 large stocks and indices, 15m to daily), price came back "
    "to these zones about as often as to random zones of the same size, and trading them lost money "
    "after costs on every timeframe. Use this as a map of where price moved fast, not as a buy or sell signal."
)


# --------------------------------------------------------------------------- entry point

def analyze(candles: list[dict], timeframe: str = "1h", symbol: str = "", now: datetime | None = None) -> dict:
    bars = _bars(candles)
    if len(bars) < 30:
        return {"method": METHOD, "methodName": METHOD_NAME, "version": VERSION, "timeframe": timeframe,
                "bars": len(bars), "error": f"Not enough candles on the {timeframe} chart ({len(bars)}). Need at least 30."}

    now = now or datetime.now(timezone.utc)
    forming = _is_forming(bars[-1]["dt"], timeframe, now)
    closed = bars[:-1] if forming else bars           # zones are judged on closed candles only
    H = [b["high"] for b in closed]
    L = [b["low"] for b in closed]
    C = [b["close"] for b in closed]
    A = sw.atr(H, L, C)
    price = bars[-1]["close"]
    intraday = timeframe != "1d"

    gaps = _gaps(closed, A, intraday)
    obs = _order_blocks(closed, A)
    active = [z for z in gaps + obs if z["active"]]
    for z in active:
        _place(z, price)

    inside = _distinct(sorted([z for z in active if z["side"] == "INSIDE"], key=lambda z: -z["startIndex"]), 3)
    below = _distinct(sorted([z for z in active if z["side"] == "BELOW"], key=lambda z: z["distancePct"]), MAX_PER_SIDE)
    above = _distinct(sorted([z for z in active if z["side"] == "ABOVE"], key=lambda z: z["distancePct"]), MAX_PER_SIDE)
    shown = sorted(inside + below + above, key=lambda z: z["startIndex"])
    for n, z in enumerate(shown):
        z["id"] = f"z{n + 1}"

    support = next((z for z in below if z["direction"] == "BULLISH"), below[0] if below else None)
    resistance = next((z for z in above if z["direction"] == "BEARISH"), above[0] if above else None)
    cisd = _cisd(closed, A)
    pressure = _pressure(gaps, len(closed))
    headline = _headline(inside, support, resistance, price)
    ev = _evidence(timeframe)

    out_zones = [_public(z, closed) for z in shown]
    return {
        "method": METHOD,
        "methodName": METHOD_NAME,
        "version": VERSION,
        "timeframe": timeframe,
        "bars": len(bars),
        "lastClose": _r(price),
        "asOf": _iso(bars[-1]["dt"]),
        "lastBarForming": forming,
        "atr": _r(A[-1]),
        "zones": out_zones,
        "counts": {
            "activeFvg": sum(1 for z in active if z["type"] == "FVG"),
            "activeIfvg": sum(1 for z in active if z["type"] == "IFVG"),
            "activeOb": sum(1 for z in active if z["type"] == "OB"),
            "shown": len(out_zones),
        },
        "position": {
            "inside": [z["id"] for z in inside],
            "support": _public(support, closed) if support else None,
            "resistance": _public(resistance, closed) if resistance else None,
        },
        "cisd": cisd and _cisd_public(cisd, closed, timeframe),
        "cisdWatch": _cisd_watch(closed),
        "pressure": pressure,
        "headline": headline,
        "evidence": ev,
        "explanation": _explain(symbol, timeframe, price, active, inside, support, resistance,
                                cisd, pressure, closed),
        "reliabilityNote": RELIABILITY_NOTE,
    }


# --------------------------------------------------------------------------- zones

def _gaps(bars, A, intraday) -> list[dict]:
    """Every FVG with its life story: tested, filled (gone), or flipped into an inverse FVG."""
    out = []
    n = len(bars)
    for i in range(1, n - 1):
        a, c = bars[i - 1], bars[i + 1]
        if intraday and _ist_date(a["dt"]) != _ist_date(c["dt"]):
            continue                      # spans the overnight break: an opening gap, not an FVG
        if c["low"] > a["high"]:
            z = {"type": "FVG", "direction": "BULLISH", "bottom": a["high"], "top": c["low"]}
        elif c["high"] < a["low"]:
            z = {"type": "FVG", "direction": "BEARISH", "bottom": c["high"], "top": a["low"]}
        else:
            continue
        if (z["top"] - z["bottom"]) < MIN_SIZE_ATR * A[i]:
            continue
        z.update(startIndex=i, createdIndex=i + 1, tested=False, depth=0.0, active=True, endIndex=None)
        _life(z, bars, i + 2)
        out.append(z)
        if z.get("flipped"):
            out.append(z["flipped"])
    return out


def _life(z, bars, start):
    """Walk forward from `start` and update the zone's state (and create its inverse FVG)."""
    bull = z["direction"] == "BULLISH"
    size = z["top"] - z["bottom"]
    for k in range(start, len(bars)):
        b = bars[k]
        if z["type"] in ("FVG", "OB"):
            near = z["top"] if bull else z["bottom"]
            if (bull and b["low"] <= near) or (not bull and b["high"] >= near):
                z["tested"] = True
                pen = (near - b["low"]) if bull else (b["high"] - near)
                z["depth"] = max(z["depth"], min(1.0, pen / size if size else 1.0))
            if (bull and b["close"] < z["bottom"]) or (not bull and b["close"] > z["top"]):
                z["active"], z["endIndex"] = False, k
                if z["type"] == "FVG":
                    inv = {"type": "IFVG", "direction": "BEARISH" if bull else "BULLISH",
                           "bottom": z["bottom"], "top": z["top"], "startIndex": k, "createdIndex": k,
                           "tested": False, "depth": 0.0, "active": True, "endIndex": None}
                    _life(inv, bars, k + 1)
                    z["flipped"] = inv
                return
            if z["type"] == "FVG" and ((bull and b["low"] < z["bottom"]) or (not bull and b["high"] > z["top"])):
                z["active"], z["endIndex"] = False, k          # wick went all the way through: filled
                return
        else:  # IFVG: the zone now works the other way round
            near = z["top"] if bull else z["bottom"]
            if (bull and b["low"] <= near) or (not bull and b["high"] >= near):
                z["tested"] = True
                pen = (near - b["low"]) if bull else (b["high"] - near)
                z["depth"] = max(z["depth"], min(1.0, pen / size if size else 1.0))
            if (bull and b["close"] < z["bottom"]) or (not bull and b["close"] > z["top"]):
                z["active"], z["endIndex"] = False, k
                return


def _order_blocks(bars, A) -> list[dict]:
    out = []
    n = len(bars)
    for i in range(10, n - 3):
        b = bars[i]
        prev = bars[i - 10:i]
        nxt = bars[i + 1:i + 4]
        hh, ll = max(x["high"] for x in prev), min(x["low"] for x in prev)
        if b["close"] < b["open"] and max(x["close"] for x in nxt) > hh \
                and max(x["high"] for x in nxt) - b["high"] >= 1.5 * A[i]:
            z = {"type": "OB", "direction": "BULLISH", "bottom": b["low"], "top": b["high"]}
        elif b["close"] > b["open"] and min(x["close"] for x in nxt) < ll \
                and b["low"] - min(x["low"] for x in nxt) >= 1.5 * A[i]:
            z = {"type": "OB", "direction": "BEARISH", "bottom": b["low"], "top": b["high"]}
        else:
            continue
        z.update(startIndex=i, createdIndex=i + 3, tested=False, depth=0.0, active=True, endIndex=None)
        _life(z, bars, i + 4)
        out.append(z)
    return out


def _distinct(zones, limit) -> list[dict]:
    """Keep zones in order, skipping any that mostly (>50%) overlaps one already kept."""
    kept = []
    for z in zones:
        size = z["top"] - z["bottom"]
        if any(min(z["top"], k["top"]) - max(z["bottom"], k["bottom"]) > 0.5 * min(size, k["top"] - k["bottom"])
               for k in kept):
            continue
        kept.append(z)
        if len(kept) == limit:
            break
    return kept


def _place(z, price):
    if z["bottom"] <= price <= z["top"]:
        z["side"], z["distancePct"] = "INSIDE", 0.0
    elif z["top"] < price:
        z["side"], z["distancePct"] = "BELOW", (price - z["top"]) / price * 100
    else:
        z["side"], z["distancePct"] = "ABOVE", (z["bottom"] - price) / price * 100


def _public(z, bars) -> dict:
    role = "support" if z["direction"] == "BULLISH" else "resistance"
    status = ("Untested" if not z["tested"] else
              f"Tested, {round(z['depth'] * 100)}% filled" if z["type"] != "OB" else "Tested")
    return {
        "id": z.get("id"),
        "type": z["type"],
        "typeLabel": LABELS[z["type"]],
        "direction": z["direction"],
        "role": role,
        "top": _r(z["top"]),
        "bottom": _r(z["bottom"]),
        "startTs": _iso(bars[z["startIndex"]]["dt"]),
        "createdTs": _iso(bars[min(z["createdIndex"], len(bars) - 1)]["dt"]),
        "ageBars": len(bars) - 1 - z["createdIndex"],
        "tested": z["tested"],
        "filledPct": round(z["depth"] * 100),
        "status": status,
        "side": z.get("side"),
        "distancePct": _r(z.get("distancePct"), 2),
    }


# --------------------------------------------------------------------------- CISD

def _cisd(bars, A) -> dict | None:
    """The most recent CISD within the last CISD_LOOKBACK candles."""
    n = len(bars)
    latest = None
    for i in range(max(21, n - CISD_LOOKBACK - 10), n - 1):
        for bull, red in ((True, True), (False, False)):
            is_run = (lambda k: bars[k]["close"] < bars[k]["open"]) if red else (lambda k: bars[k]["close"] > bars[k]["open"])
            if not is_run(i) or is_run(i - 1):
                continue
            j = i
            while j + 1 < n and is_run(j + 1):
                j += 1
            if j - i + 1 < 2:
                continue
            level = bars[i]["open"]
            ext = min(b["low"] for b in bars[i:j + 1]) if bull else max(b["high"] for b in bars[i:j + 1])
            prior = min(b["low"] for b in bars[i - 20:i]) if bull else max(b["high"] for b in bars[i - 20:i])
            for k in range(j + 1, min(n, j + 6)):
                if (bull and bars[k]["close"] > level) or (not bull and bars[k]["close"] < level):
                    if n - 1 - k <= CISD_LOOKBACK and (latest is None or k >= latest["index"]):
                        latest = {"index": k, "direction": "BULLISH" if bull else "BEARISH", "level": level,
                                  "runStart": i, "swept": ext < prior if bull else ext > prior}
                    break
    return latest


def _cisd_public(c, bars, timeframe) -> dict:
    return {
        "direction": c["direction"],
        "level": _r(c["level"]),
        "ts": _iso(bars[c["index"]]["dt"]),
        "runStartTs": _iso(bars[c["runStart"]]["dt"]),
        "barsAgo": len(bars) - 1 - c["index"],
        "swept": c["swept"],
        "when": _ist(bars[c["index"]]["dt"], timeframe),
    }


def _cisd_watch(bars) -> dict | None:
    """If the last closed candles form a run, the level whose close-through would be a CISD."""
    n = len(bars)
    last = bars[-1]
    red = last["close"] < last["open"]
    if last["close"] == last["open"]:
        return None
    k = n - 1
    while k - 1 >= 0 and ((bars[k - 1]["close"] < bars[k - 1]["open"]) == red) and bars[k - 1]["close"] != bars[k - 1]["open"]:
        k -= 1
    if n - k < 2:
        return None
    return {"direction": "BULLISH" if red else "BEARISH", "level": _r(bars[k]["open"]), "runLength": n - k}


# --------------------------------------------------------------------------- reads & words

def _pressure(gaps, n) -> dict:
    recent = [g for g in gaps if g["type"] == "FVG" and g["startIndex"] >= n - PRESSURE_WINDOW]
    bull = sum(1 for g in recent if g["direction"] == "BULLISH")
    bear = sum(1 for g in recent if g["direction"] == "BEARISH")
    if bull + bear == 0:
        lean, text = "NONE", "No fast moves in the last 50 candles."
    elif bull >= 2 * max(bear, 1) and bull >= 2:
        lean, text = "BULLISH", "Recent fast moves were mostly up: buyers were the more aggressive side."
    elif bear >= 2 * max(bull, 1) and bear >= 2:
        lean, text = "BEARISH", "Recent fast moves were mostly down: sellers were the more aggressive side."
    else:
        lean, text = "MIXED", "Fast moves happened in both directions: no side is clearly in control."
    return {"bullish": bull, "bearish": bear, "window": PRESSURE_WINDOW, "lean": lean, "text": text}


def _zone_name(z) -> str:
    kind = {"FVG": "fair value gap", "IFVG": "inverse FVG", "OB": "order block"}[z["type"]]
    return f"{'bullish' if z['direction'] == 'BULLISH' else 'bearish'} {kind}"


def _headline(inside, support, resistance, price) -> dict:
    if inside:
        z = sorted(inside, key=lambda z: {"FVG": 0, "IFVG": 1, "OB": 2}[z["type"]])[0]
        bull = z["direction"] == "BULLISH"
        return {
            "tone": "BULLISH" if bull else "BEARISH",
            "title": f"Price is inside a {_zone_name(z)}",
            "text": (f"This is an area {'traders watch as support' if bull else 'traders watch as resistance'} "
                     f"({_inr(z['bottom'])} to {_inr(z['top'])}). Watch how price reacts here; on its own "
                     "it isn't a reason to trade."),
        }
    parts = []
    if support:
        parts.append(f"nearest support zone {_inr(support['bottom'])}–{_inr(support['top'])} "
                     f"({support['distancePct']:.1f}% below)")
    if resistance:
        parts.append(f"nearest resistance zone {_inr(resistance['bottom'])}–{_inr(resistance['top'])} "
                     f"({resistance['distancePct']:.1f}% above)")
    return {
        "tone": "NEUTRAL",
        "title": "Price is between zones",
        "text": ("The " + " and the ".join(parts) + ".") if parts else "No active zones near the price right now.",
    }


def _evidence(timeframe) -> dict:
    e = EVIDENCE.get(timeframe, EVIDENCE["1h"])
    rows = [{"key": k, "label": LABELS[k], "realWin": e[k][0], "randomWin": e[k][1], "netR": e[k][2]}
            for k in ("FVG", "IFVG", "OB", "CISD")]
    return {
        "timeframe": timeframe,
        "fillReal": e["fill"][0],
        "fillRandom": e["fill"][1],
        "breakEvenWin": 33.3,
        "rows": rows,
        "source": "NSE, 25 large stocks + Nifty + Bank Nifty, tested 2026-11-29 (docs/FVG_RESEARCH.md)",
    }


def _explain(symbol, tf, price, active, inside, support, resistance, cisd, pressure, bars) -> list[dict]:
    tfw = TF_WORDS.get(tf, tf)
    name = symbol or "The stock"
    nb = sum(1 for z in active if z["direction"] == "BULLISH")
    ns = len(active) - nb
    out = [{"title": "What the map shows", "text": (
        f"On the {tfw} chart, {name} has {len(active)} active zone{'s' if len(active) != 1 else ''}: "
        f"{nb} bullish (possible support, green) and {ns} bearish (possible resistance, red). "
        "The chart shows the ones nearest to the price.")}]

    if inside:
        z = inside[0]
        where = (f"Price ({_inr(price)}) is inside a {_zone_name(z)} between {_inr(z['bottom'])} and {_inr(z['top'])}. "
                 f"{'If it holds, buyers are defending it' if z['direction'] == 'BULLISH' else 'If it holds, sellers are defending it'}; "
                 f"a candle closing {'below' if z['direction'] == 'BULLISH' else 'above'} {_inr(z['bottom'] if z['direction'] == 'BULLISH' else z['top'])} means it failed.")
    else:
        bits = []
        if support:
            bits.append(f"the nearest zone below is a {_zone_name(support)} at {_inr(support['bottom'])}–{_inr(support['top'])}, "
                        f"{support['distancePct']:.1f}% away")
        if resistance:
            bits.append(f"the nearest zone above is a {_zone_name(resistance)} at {_inr(resistance['bottom'])}–{_inr(resistance['top'])}, "
                        f"{resistance['distancePct']:.1f}% away")
        where = f"Price is {_inr(price)}. " + ("; ".join(bits).capitalize() + "." if bits else "There are no active zones nearby.")
    out.append({"title": "Where price is", "text": where})

    if cisd:
        bull = cisd["direction"] == "BULLISH"
        ago = len(bars) - 1 - cisd["index"]
        out.append({"title": "Latest CISD", "text": (
            f"{ago} candle{'s' if ago != 1 else ''} ago a candle closed {'above' if bull else 'below'} {_inr(cisd['level'])}, "
            f"the start of the previous {'down' if bull else 'up'}-run. That is a {'bullish' if bull else 'bearish'} CISD: "
            f"the short-term direction flipped {'up' if bull else 'down'}"
            f"{', right after price swept a recent ' + ('low' if bull else 'high') if cisd['swept'] else ''}.")})
    else:
        out.append({"title": "Latest CISD", "text": f"No CISD in the last {CISD_LOOKBACK} candles."})

    out.append({"title": "Recent pressure", "text": (
        f"In the last {pressure['window']} candles: {pressure['bullish']} bullish and {pressure['bearish']} bearish gaps. "
        + pressure["text"])})
    return out


def _ist_date(dt):
    return dt.astimezone(IST).date()
