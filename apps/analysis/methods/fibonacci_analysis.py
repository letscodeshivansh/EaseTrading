"""Fibonacci Analysis — retracements and extensions on one timeframe.

Given the candles of one timeframe (15m / 30m / 1h), this module:
  1. finds the swings (ATR zigzag, see swings.py),
  2. picks the last impulse: the latest move that broke the previous swing,
  3. draws the retracement levels (23.6 … 78.6%) and the extensions (127.2%, 161.8%),
  4. reads where price is now (no pullback / shallow / golden zone / deep / failed),
  5. looks for a confirmation candle in the zone (engulfing, hammer, close back across a level),
  6. checks the trend, the higher timeframe, pullback volume and confluence,
  7. and returns a verdict (direction + status), a trade plan, a 6-point checklist and a
     plain-English explanation built only from these numbers.

The user can move the swing start / end on the chart; then `anchors` replaces step 2
and everything after it is recomputed on the user's swing.

Every number in the output is calculated here. The written text only describes them.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from . import swings as sw

VERSION = "fib-1.0"
METHOD = "FIBONACCI"
METHOD_NAME = "Fibonacci Analysis"

RETRACEMENTS = [0.236, 0.382, 0.5, 0.618, 0.786]
EXTENSIONS = [1.272, 1.618]
ZONE_TOP, ZONE_BOTTOM = 0.382, 0.786       # the tradable pullback area
GOLDEN = (0.5, 0.618)
CONFIRM_FRESH_BARS = 6                     # a confirmation older than this is stale
TF_MINUTES = {"15m": 15, "30m": 30, "1h": 60, "1d": 375}
TF_WORDS = {"15m": "15-minute", "30m": "30-minute", "1h": "1-hour", "1d": "daily"}
IST = timezone(timedelta(hours=5, minutes=30))
SESSION_CLOSE = (15, 30)

RELIABILITY_NOTE = (
    "How reliable is this? In our test on 41 large NSE stocks (2007–2026), pullbacks did not "
    "stop at Fibonacci levels more often than at random levels. Treat this as a clear plan with "
    "a known risk, not a prediction. We will keep score of every signal."
)


# --------------------------------------------------------------------------- entry point

def analyze(candles: list[dict], timeframe: str = "1h", higher_candles: list[dict] | None = None,
            higher_timeframe: str | None = None, anchors: dict | None = None,
            symbol: str = "", now: datetime | None = None) -> dict:
    bars = _bars(candles)
    if len(bars) < 30:
        return _not_enough(timeframe, len(bars))

    now = now or datetime.now(timezone.utc)
    H = [b["high"] for b in bars]
    L = [b["low"] for b in bars]
    C = [b["close"] for b in bars]
    V = [b["volume"] for b in bars]
    atrs = sw.atr(H, L, C)
    atr_now = atrs[-1]
    swings = sw.zigzag(H, L, atrs)
    forming = _is_forming(bars[-1]["dt"], timeframe, now)
    last_closed = len(bars) - 2 if forming else len(bars) - 1

    # ---- Step 2: the impulse (auto, or the user's own drawing) ----
    if anchors and anchors.get("start") and anchors.get("end"):
        imp = _user_impulse(bars, anchors)
        if "error" in imp:
            return {"method": METHOD, "methodName": METHOD_NAME, "error": imp["error"]}
    else:
        imp = _auto_impulse(swings)
        if imp is None:
            return _not_enough(timeframe, len(bars), "No clear swing yet on this timeframe.")

    s_i, e_i = imp["startIndex"], imp["endIndex"]
    start, end = imp["startPrice"], imp["endPrice"]
    move = end - start
    up = move > 0
    if move == 0:
        return {"method": METHOD, "methodName": METHOD_NAME, "error": "Swing start and end are at the same price."}

    def level(r: float) -> float:        # r = 0 at the swing end, 1 at the swing start
        return end - r * move

    def retr(price: float) -> float:     # how much of the move has been given back
        return (end - price) / move

    def ext(x: float) -> float:          # x = 1.272 -> 27.2% beyond the swing end
        return start + x * move

    price = C[-1]
    after = range(e_i + 1, len(bars))
    closed_after = [i for i in after if i <= last_closed]
    extreme_i = None
    if after:
        extreme_i = min(after, key=lambda i: L[i]) if up else max(after, key=lambda i: H[i])
    extreme_price = (L[extreme_i] if up else H[extreme_i]) if extreme_i is not None else end
    deepest = max(0.0, retr(extreme_price))
    now_r = retr(price)

    # ---- Step 4–6: zone, confirmation, failure ----
    failed_i = next((i for i in closed_after if retr(C[i]) > ZONE_BOTTOM), None)
    confirm = _find_confirmation(bars, closed_after, up, retr, level)
    status = _status(deepest, now_r, failed_i, confirm, last_closed, end, price, up)

    # ---- Trend, higher timeframe, volume, confluence ----
    struct = sw.structure(swings)
    ema50 = sw.ema(C, 50)
    ema_slope = ema50[-1] - ema50[-11] if len(ema50) > 11 else 0.0
    trend = {
        "structure": struct,
        "structureText": _structure_text(struct),
        "ema50": _r(ema50[-1]),
        "priceVsEma50": "above" if price > ema50[-1] else "below",
        "ema50Slope": "rising" if ema_slope > 0 else "falling",
    }
    imp_dir = "UP" if up else "DOWN"
    htf = _higher_trend(higher_candles, higher_timeframe)
    volume = _volume_read(V, s_i, e_i, closed_after)
    confluence = _confluence(level, swings, s_i, e_i, bars, H, L, higher_candles, atr_now, price, timeframe)

    trend_agrees = struct == imp_dir
    trend_opposite = struct in ("UP", "DOWN") and struct != imp_dir
    if status == "FAILED":
        direction = "NEUTRAL"
    elif trend_opposite:
        direction = "MIXED"
    else:
        direction = "BULLISH" if up else "BEARISH"

    levels = _levels(level, up)
    extensions = [{"ratio": x, "label": f"{x * 100:.1f}% extension", "price": _r(ext(x))} for x in EXTENSIONS]
    plan = _plan(status, direction, up, price, bars, last_closed, level, ext, extreme_price, end, atr_now)

    checklist = [
        _check("trend", "Trend agrees", True if trend_agrees else (False if trend_opposite else None),
               f"{TF_WORDS.get(timeframe, timeframe)} chart: {trend['structureText']}"),
        _check("zone", "Pulled back into the zone (38.2–78.6%)",
               ZONE_TOP <= deepest <= ZONE_BOTTOM + 0.02 if failed_i is None else False,
               f"Deepest pullback so far: {deepest * 100:.0f}%"),
        _check("confirmation", "Confirmation candle",
               confirm is not None and status in ("CONFIRMED", "MOVED_AWAY"),
               f"{confirm['pattern']} at {_ist(bars[confirm['index']]['dt'], timeframe)}" if confirm else "None yet"),
        _check("volume", "Quiet pullback (lower volume)", volume["healthy"], volume["text"]),
        _check("higherTimeframe", "Higher timeframe agrees",
               None if htf is None or htf["trend"] in ("SIDEWAYS", "UNKNOWN") else htf["trend"] == imp_dir,
               f"{TF_WORDS.get(htf['timeframe'], htf['timeframe'])} chart: {htf['text']}" if htf else "Not available"),
        _check("confluence", "Golden zone lines up with another level",
               any(c["ratio"] in GOLDEN for c in confluence),
               "; ".join(f"{c['label']} ≈ {', '.join(c['with'])}" for c in confluence if c["ratio"] in GOLDEN)
               or "No other level nearby"),
    ]

    ctx = dict(symbol=symbol, timeframe=timeframe, up=up, start=start, end=end, move=move,
               start_dt=bars[s_i]["dt"], end_dt=bars[e_i]["dt"], bars_in_move=e_i - s_i,
               price=price, now_r=now_r, deepest=deepest, extreme_price=extreme_price,
               level=level, ext=ext, status=status, direction=direction, trend=trend, htf=htf,
               volume=volume, confluence=confluence, confirm=confirm, bars=bars, plan=plan,
               user=imp["source"] == "user")

    return {
        "method": METHOD,
        "methodName": METHOD_NAME,
        "version": VERSION,
        "timeframe": timeframe,
        "bars": len(bars),
        "lastClose": _r(price),
        "asOf": _iso(bars[-1]["dt"]),
        "lastBarForming": forming,
        "atr": _r(atr_now),
        "swings": [{"ts": _iso(bars[s.i]["dt"]), "price": _r(s.price), "kind": s.kind, "confirmed": s.confirmed}
                   for s in swings],
        "impulse": {
            "direction": imp_dir,
            "source": imp["source"],
            "start": {"ts": _iso(bars[s_i]["dt"]), "price": _r(start)},
            "end": {"ts": _iso(bars[e_i]["dt"]), "price": _r(end)},
            "size": _r(abs(move)),
            "sizePct": _r(abs(move) / start * 100),
            "bars": e_i - s_i,
            "developing": imp.get("developing", False),
        },
        "levels": levels,
        "extensions": extensions,
        "goldenZone": {"from": _r(min(level(0.5), level(0.618))), "to": _r(max(level(0.5), level(0.618)))},
        "retracement": {
            "now": _r(now_r, 3),
            "deepest": _r(deepest, 3),
            "deepestPrice": _r(extreme_price),
            "zone": _zone(now_r),
            "zoneText": _zone_text(now_r),
        },
        "trend": trend,
        "higherTimeframe": htf,
        "confirmation": None if confirm is None else {
            "pattern": confirm["pattern"], "ts": _iso(bars[confirm["index"]]["dt"]),
            "price": _r(C[confirm["index"]]), "barsAgo": last_closed - confirm["index"]},
        "volume": volume,
        "confluence": confluence,
        "verdict": {
            "direction": direction,
            "status": status,
            "headline": _headline(direction, status, up),
            "statusText": _status_text(status, up),
        },
        "plan": plan,
        "checklist": checklist,
        "score": {"passed": sum(1 for c in checklist if c["pass"] is True), "total": len(checklist)},
        "explanation": _explain(ctx),
        "reliabilityNote": RELIABILITY_NOTE,
    }


# --------------------------------------------------------------------------- impulse

def _auto_impulse(swings: list[sw.Swing]) -> dict | None:
    """The latest leg that broke the previous swing of the same kind (a new higher high
    after a low, or a new lower low after a high). Everything after it is the pullback."""
    if len(swings) < 2:
        return None
    for j in range(len(swings) - 1, 0, -1):
        a, b = swings[j - 1], swings[j]
        prev_same = swings[j - 2] if j >= 2 else None
        broke = prev_same is None or (b.price > prev_same.price if b.kind == "HIGH" else b.price < prev_same.price)
        if broke:
            return {"startIndex": a.i, "endIndex": b.i, "startPrice": a.price, "endPrice": b.price,
                    "source": "auto", "developing": not b.confirmed}
    a, b = swings[-2], swings[-1]
    return {"startIndex": a.i, "endIndex": b.i, "startPrice": a.price, "endPrice": b.price,
            "source": "auto", "developing": not b.confirmed}


def _user_impulse(bars: list[dict], anchors: dict) -> dict:
    try:
        s_dt, e_dt = _parse_ts(anchors["start"]["ts"]), _parse_ts(anchors["end"]["ts"])
        s_p, e_p = float(anchors["start"]["price"]), float(anchors["end"]["price"])
    except (KeyError, TypeError, ValueError):
        return {"error": "Anchors need a time and a price for both the swing start and end."}
    s_i, e_i = _nearest(bars, s_dt), _nearest(bars, e_dt)
    if s_i >= e_i:
        return {"error": "The swing start must come before the swing end."}
    return {"startIndex": s_i, "endIndex": e_i, "startPrice": s_p, "endPrice": e_p, "source": "user"}


# --------------------------------------------------------------------------- zone & status

def _find_confirmation(bars, closed_after, up, retr, level) -> dict | None:
    """Latest closed candle after the swing end that shows buyers (sellers) stepping in
    inside the zone: engulfing, hammer / shooting star, or a close back across a level."""
    entered = next((i for i in closed_after
                    if retr(bars[i]["low"] if up else bars[i]["high"]) >= ZONE_TOP), None)
    if entered is None:
        return None
    found = None
    for i in closed_after:
        if i < entered or i == 0:
            continue
        b, p = bars[i], bars[i - 1]
        touch = max(retr(b["low"] if up else b["high"]), retr(p["low"] if up else p["high"]))
        if not (ZONE_TOP - 0.02 <= touch <= ZONE_BOTTOM + 0.02) or retr(b["close"]) > ZONE_BOTTOM:
            continue
        o, h, l, c = b["open"], b["high"], b["low"], b["close"]
        po, pc = p["open"], p["close"]
        body, rng = abs(c - o), h - l
        pattern = None
        if up:
            if c > o and pc < po and c >= po and o <= pc:
                pattern = "Bullish engulfing candle"
            elif rng > 0 and (min(o, c) - l) >= 2 * body and (h - max(o, c)) <= max(body, 0.25 * rng) \
                    and (c - l) / rng >= 0.6:
                pattern = "Hammer candle"
            else:
                for r in (0.618, 0.5, 0.382):
                    if l < level(r) < c and c > o:
                        pattern = f"Closed back above the {r * 100:.1f}% level"
                        break
        else:
            if c < o and pc > po and c <= po and o >= pc:
                pattern = "Bearish engulfing candle"
            elif rng > 0 and (h - max(o, c)) >= 2 * body and (min(o, c) - l) <= max(body, 0.25 * rng) \
                    and (h - c) / rng >= 0.6:
                pattern = "Shooting-star candle"
            else:
                for r in (0.618, 0.5, 0.382):
                    if h > level(r) > c and c < o:
                        pattern = f"Closed back below the {r * 100:.1f}% level"
                        break
        if pattern:
            found = {"index": i, "pattern": pattern}
    return found


def _status(deepest, now_r, failed_i, confirm, last_closed, end, price, up) -> str:
    if failed_i is not None:
        return "FAILED"
    if deepest < ZONE_TOP:
        return "WAIT_PULLBACK"
    if confirm is not None:
        age = last_closed - confirm["index"]
        if age <= CONFIRM_FRESH_BARS and now_r >= 0.236:
            return "CONFIRMED"
        return "MOVED_AWAY" if now_r < deepest - 0.15 else "IN_ZONE"
    return "IN_ZONE" if now_r >= ZONE_TOP else "MOVED_AWAY"


def _zone(r: float) -> str:
    if r < 0:
        return "BEYOND_END"
    if r < 0.236:
        return "NO_PULLBACK"
    if r < 0.382:
        return "SHALLOW"
    if r < 0.5:
        return "MID"
    if r <= 0.618:
        return "GOLDEN"
    if r <= 0.786:
        return "DEEP"
    if r <= 1:
        return "BEYOND_786"
    return "BEYOND_START"


def _zone_text(r: float) -> str:
    return {
        "BEYOND_END": "Beyond the swing end: the move is still running",
        "NO_PULLBACK": "Barely pulled back (under 23.6%)",
        "SHALLOW": "Shallow pullback (23.6–38.2%)",
        "MID": "Normal pullback (38.2–50%)",
        "GOLDEN": "Golden zone (50–61.8%)",
        "DEEP": "Deep pullback (61.8–78.6%)",
        "BEYOND_786": "Too deep: beyond 78.6%",
        "BEYOND_START": "Beyond the swing start: the move has been fully undone",
    }[_zone(r)]


# --------------------------------------------------------------------------- plan

def _plan(status, direction, up, price, bars, last_closed, level, ext, extreme_price, end, atr_now) -> dict | None:
    if status in ("FAILED", "MOVED_AWAY"):
        return None
    side = "BUY" if up else "SELL"
    sgn = 1 if up else -1
    buf = 0.25 * atr_now
    if status == "CONFIRMED":
        entry, entry_type = price, "NOW"
        stop = extreme_price - sgn * buf
        entry_text = f"{'Buy' if up else 'Sell'} now, at about the current price ({_inr(price)})."
    elif status == "IN_ZONE":
        lc = bars[last_closed]
        entry = lc["high"] if up else lc["low"]
        entry_type = "TRIGGER"
        deeper = min(level(0.786), extreme_price) if up else max(level(0.786), extreme_price)
        stop = deeper - sgn * buf
        entry_text = (f"{'Buy' if up else 'Sell'} only if price goes {'above' if up else 'below'} {_inr(entry)}, "
                      f"the {'high' if up else 'low'} of the last closed candle. That move is your confirmation.")
    else:  # WAIT_PULLBACK
        entry = (level(0.5) + level(0.618)) / 2
        entry_type = "ZONE"
        stop = level(0.786) - sgn * buf
        entry_text = (f"Wait for a pullback into the golden zone, {_inr(min(level(0.5), level(0.618)))}–"
                      f"{_inr(max(level(0.5), level(0.618)))}, then for a confirmation candle there.")
    risk = abs(entry - stop)
    targets = []
    for label, p in (("Target 1 · swing end", end), ("Target 2 · 127.2% extension", ext(1.272)),
                     ("Target 3 · 161.8% extension", ext(1.618))):
        reward = (p - entry) * sgn
        targets.append({"label": label, "price": _r(p), "rr": _r(reward / risk, 2) if risk > 0 else None})
    notes = []
    if direction == "MIXED":
        notes.append("The bigger trend on this chart points the other way: use a smaller size, or skip.")
    rr1 = targets[0]["rr"]
    if rr1 is not None and rr1 < 1:
        notes.append("Reward to target 1 is smaller than the risk. Only worth it if you aim for target 2.")
    return {
        "side": side,
        "entryType": entry_type,
        "entry": _r(entry),
        "entryText": entry_text,
        "stop": _r(stop),
        "stopText": f"Exit if price {'falls below' if up else 'rises above'} {_inr(stop)}. That means the idea was wrong.",
        "riskPerShare": _r(risk),
        "riskPct": _r(risk / entry * 100, 2) if entry else None,
        "targets": targets,
        "notes": notes,
    }


# --------------------------------------------------------------------------- context reads

def _higher_trend(candles, timeframe) -> dict | None:
    bars = _bars(candles or [])
    if len(bars) < 30:
        return None
    H = [b["high"] for b in bars]
    L = [b["low"] for b in bars]
    C = [b["close"] for b in bars]
    struct = sw.structure(sw.zigzag(H, L, sw.atr(H, L, C)))
    e = sw.ema(C, 50)
    rising = e[-1] > e[-11] if len(e) > 11 else None
    if struct in ("UP", "DOWN"):
        trend = struct
    elif rising is not None and (C[-1] > e[-1]) == rising:
        trend = "UP" if rising else "DOWN"
    else:
        trend = "SIDEWAYS"
    text = {"UP": "uptrend", "DOWN": "downtrend", "SIDEWAYS": "no clear trend"}[trend]
    return {"timeframe": timeframe or "", "trend": trend, "structure": struct, "text": text}


def _volume_read(V, s_i, e_i, closed_after) -> dict:
    imp = [v for v in V[s_i + 1:e_i + 1] if v > 0]
    pb = [V[i] for i in closed_after if V[i] > 0]
    if not imp or not pb:
        return {"impulseAvg": None, "pullbackAvg": None, "ratio": None, "healthy": None,
                "text": "No volume data (indices have none)" if not imp else "No pullback yet"}
    a, b = sum(imp) / len(imp), sum(pb) / len(pb)
    ratio = b / a
    return {"impulseAvg": round(a), "pullbackAvg": round(b), "ratio": _r(ratio, 2), "healthy": ratio < 1,
            "text": f"Pullback volume is {ratio * 100:.0f}% of the move's volume"}


def _confluence(level, swings, s_i, e_i, bars, H, L, higher_candles, atr_now, price, timeframe) -> list[dict]:
    """Which Fibonacci levels sit close to another level traders watch."""
    tol = max(price * 0.0015, 0.25 * atr_now)
    others: list[tuple[float, str]] = []
    for s in swings:
        if s.i >= s_i or not s.confirmed:   # only swings from before this move
            continue
        others.append((s.price, f"earlier swing {'high' if s.kind == 'HIGH' else 'low'} {_inr(s.price)}"))
    step = _round_step(price)
    lo, hi = min(L) - step, max(H) + step
    k = int(lo // step)
    while k * step <= hi:
        others.append((k * step, f"round number {_inr(k * step, 0)}"))
        k += 1
    hb = _bars(higher_candles or [])
    if len(hb) >= 30:
        hH, hL, hC = [b["high"] for b in hb], [b["low"] for b in hb], [b["close"] for b in hb]
        for s in sw.zigzag(hH, hL, sw.atr(hH, hL, hC))[-8:]:
            if s.confirmed:
                others.append((s.price, f"higher-timeframe swing {_inr(s.price)}"))
    vwap = _session_vwap(bars, timeframe)
    if vwap:
        others.append((vwap, f"today's VWAP {_inr(vwap)}"))
    out = []
    for r in (0.382, 0.5, 0.618, 0.786):
        p = level(r)
        near = [label for (q, label) in others if abs(q - p) <= tol]
        if near:
            out.append({"ratio": r, "label": f"{r * 100:.1f}% ({_inr(p)})", "price": _r(p), "with": near[:3]})
    return out


def _session_vwap(bars, timeframe) -> float | None:
    if timeframe == "1d":
        return None
    day = bars[-1]["dt"].astimezone(IST).date()
    today = [b for b in bars if b["dt"].astimezone(IST).date() == day and b["volume"] > 0]
    vol = sum(b["volume"] for b in today)
    if not today or vol == 0:
        return None
    return sum((b["high"] + b["low"] + b["close"]) / 3 * b["volume"] for b in today) / vol


def _levels(level, up) -> list[dict]:
    out = [{"ratio": 0.0, "label": "Swing high" if up else "Swing low", "price": _r(level(0.0)), "role": "end"}]
    for r in RETRACEMENTS:
        role = "golden" if r in GOLDEN else ("stop" if r == 0.786 else "level")
        out.append({"ratio": r, "label": f"{r * 100:.1f}%", "price": _r(level(r)), "role": role})
    out.append({"ratio": 1.0, "label": "Swing low" if up else "Swing high", "price": _r(level(1.0)), "role": "start"})
    return out


# --------------------------------------------------------------------------- words

def _headline(direction, status, up) -> str:
    word = "Bullish" if up else "Bearish"
    if status == "FAILED":
        return f"No trade: the {'up' if up else 'down'}-move failed (pullback too deep)"
    if direction == "MIXED":
        prefix = f"Mixed: {'up' if up else 'down'}-move against the trend"
    else:
        prefix = word
    return {
        "WAIT_PULLBACK": f"{prefix}: strong move, wait for a pullback",
        "IN_ZONE": f"{prefix}: pullback in the zone, waiting for confirmation",
        "CONFIRMED": f"{prefix}: {'buy' if up else 'sell'} setup confirmed",
        "MOVED_AWAY": f"{prefix}: the bounce has already started",
    }[status]


def _status_text(status, up) -> str:
    return {
        "WAIT_PULLBACK": "Price hasn't pulled back enough yet. Chasing it now means a poor entry.",
        "IN_ZONE": "Price is in the Fibonacci zone. Wait for a candle that shows "
                   f"{'buyers' if up else 'sellers'} stepping in before acting.",
        "CONFIRMED": f"Price pulled back into the zone and a candle confirmed {'buyers' if up else 'sellers'} "
                     "are stepping in.",
        "MOVED_AWAY": "Price already moved away from the zone. The low-risk entry has passed; wait for the next pullback.",
        "FAILED": f"A candle closed beyond the 78.6% level, so this {'up' if up else 'down'}-move no longer counts.",
    }[status]


def _structure_text(s: str) -> str:
    return {"UP": "higher highs and higher lows (uptrend)", "DOWN": "lower highs and lower lows (downtrend)",
            "SIDEWAYS": "highs and lows don't agree (no clear trend)", "UNKNOWN": "not enough swings yet"}[s]


def _explain(x: dict) -> list[dict]:
    up, tf, lvl = x["up"], x["timeframe"], x["level"]
    tf_word = TF_WORDS.get(tf, tf)
    name = x["symbol"] or "The stock"
    pct = abs(x["move"]) / x["start"] * 100
    who = "your" if x["user"] else "the"
    out = []

    out.append({"title": "The move", "text": (
        f"On the {tf_word} chart, {name} {'rose' if up else 'fell'} from {_inr(x['start'])} "
        f"({_ist(x['start_dt'], tf)}) to {_inr(x['end'])} ({_ist(x['end_dt'], tf)}): "
        f"{'up' if up else 'down'} {_inr(abs(x['move']))} ({pct:.1f}%) over {x['bars_in_move']} candles. "
        f"This is {who} swing the Fibonacci lines are drawn on.")})

    nr, dp = x["now_r"], x["deepest"]
    if dp < 0.236:
        where = (f"Since then price has barely pulled back: it is at {_inr(x['price'])}, only {max(nr, 0) * 100:.0f}% "
                 "of the move given back.")
    else:
        where = (f"Since then price has pulled back to {_inr(x['price'])}, giving back {nr * 100:.0f}% of the move. "
                 f"Zone: {_zone_text(nr).lower()}. The deepest point so far was {_inr(x['extreme_price'])} "
                 f"({dp * 100:.0f}%).")
    out.append({"title": "Where price is now", "text": where})

    t, h = x["trend"], x["htf"]
    big = f"The {tf_word} chart shows {t['structureText']}"
    big += f"; price is {t['priceVsEma50']} its 50-candle average, which is {t['ema50Slope']}."
    if h:
        agree = h["trend"] == ("UP" if up else "DOWN")
        big += (f" The {TF_WORDS.get(h['timeframe'], h['timeframe'])} chart is in {'an ' if h['trend'] == 'UP' else 'a '}{h['text']}"
                f"{', which supports this trade' if agree else ''}"
                f"{', so this trade goes against the bigger picture' if h['trend'] in ('UP', 'DOWN') and not agree else ''}.")
    out.append({"title": "The bigger picture", "text": big})

    extra = []
    if x["volume"]["healthy"] is True:
        extra.append("The pullback came on lower volume than the move, so the other side isn't pushing hard.")
    elif x["volume"]["healthy"] is False:
        extra.append("The pullback came on higher volume than the move. That's a warning sign.")
    gz = [c for c in x["confluence"] if c["ratio"] in GOLDEN]
    if gz:
        extra.append("The golden zone lines up with " + "; ".join(f"{', '.join(c['with'])} (near {c['label']})" for c in gz)
                     + ". More traders watch levels like this.")
    if x["confirm"] and x["status"] == "CONFIRMED":
        extra.append(f"Confirmation: {x['confirm']['pattern'].lower()} at {_ist(x['bars'][x['confirm']['index']]['dt'], tf)}.")
    if extra:
        out.append({"title": "Supporting signs", "text": " ".join(extra)})

    p, st = x["plan"], x["status"]
    if st == "FAILED":
        todo = ("Don't use this swing. Wait for the chart to form a new clear move, then run the analysis again. "
                f"If price goes {'below' if up else 'above'} {_inr(x['start'])}, a new {'down' if up else 'up'}-move has started.")
    elif st == "MOVED_AWAY":
        todo = ("Don't chase it. The safest entry was in the zone. Wait for the next pullback, "
                "or run the analysis again after the next swing forms.")
    else:
        todo = p["entryText"] + " " + p["stopText"]
        t1 = p["targets"][0]
        todo += f" First target {_inr(t1['price'])}" + (f" (reward {t1['rr']}× the risk)." if t1["rr"] is not None else ".")
    out.append({"title": "What to do now", "text": todo})

    if st not in ("FAILED",):
        hold, fail = lvl(0.618), lvl(0.786)
        if up:
            nxt = (f"If price holds above {_inr(fail)} (78.6%), the next likely move is up, back to the swing high "
                   f"{_inr(x['end'])}, then {_inr(x['ext'](1.272))} (127.2%). A close below {_inr(fail)} means the "
                   f"up-move has failed and a fall toward {_inr(x['start'])} becomes more likely.")
        else:
            nxt = (f"If price stays below {_inr(fail)} (78.6%), the next likely move is down, back to the swing low "
                   f"{_inr(x['end'])}, then {_inr(x['ext'](1.272))} (127.2%). A close above {_inr(fail)} means the "
                   f"down-move has failed and a rise toward {_inr(x['start'])} becomes more likely.")
        if x["status"] == "IN_ZONE":
            nxt += f" The key line to watch is the 61.8% level at {_inr(hold)}."
        out.append({"title": "Where it's likely to go", "text": nxt})
    return out


# --------------------------------------------------------------------------- helpers

def _check(key, label, passed, detail) -> dict:
    return {"key": key, "label": label, "pass": passed, "detail": detail}


def _not_enough(timeframe, n, msg=None) -> dict:
    return {"method": METHOD, "methodName": METHOD_NAME, "version": VERSION, "timeframe": timeframe, "bars": n,
            "error": msg or f"Not enough candles on the {timeframe} chart ({n}). Need at least 30."}


def _bars(candles: list[dict]) -> list[dict]:
    out = []
    for c in candles:
        try:
            b = {"dt": _parse_ts(c["ts"]), "open": float(c["open"]), "high": float(c["high"]),
                 "low": float(c["low"]), "close": float(c["close"]), "volume": float(c.get("volume") or 0)}
        except (KeyError, TypeError, ValueError):
            continue
        if b["high"] >= b["low"] > 0:
            out.append(b)
    out.sort(key=lambda b: b["dt"])
    return out


def _parse_ts(ts) -> datetime:
    if isinstance(ts, (int, float)):
        return datetime.fromtimestamp(ts / 1000 if ts > 1e11 else ts, timezone.utc)
    dt = datetime.fromisoformat(str(ts).replace("Z", "+00:00"))
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _nearest(bars, dt) -> int:
    return min(range(len(bars)), key=lambda i: abs((bars[i]["dt"] - dt).total_seconds()))


def _is_forming(dt: datetime, timeframe: str, now: datetime) -> bool:
    """Is the last candle still being built (market open, its time not over yet)?"""
    if timeframe == "1d":
        local = now.astimezone(IST)
        return dt.astimezone(IST).date() == local.date() and (local.hour, local.minute) < SESSION_CLOSE
    start = dt.astimezone(IST)
    close = start.replace(hour=SESSION_CLOSE[0], minute=SESSION_CLOSE[1], second=0, microsecond=0)
    end = min(start + timedelta(minutes=TF_MINUTES.get(timeframe, 60)), close)
    return now < end


def _round_step(price: float) -> float:
    if price < 200:
        return 5
    if price < 1000:
        return 10
    if price < 5000:
        return 50
    if price < 20000:
        return 100
    return 500


def _r(x, d=2):
    return None if x is None else round(float(x), d)


def _iso(dt: datetime) -> str:
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _ist(dt: datetime, timeframe: str = "1h") -> str:
    local = dt.astimezone(IST)
    return local.strftime("%-d %b") if timeframe == "1d" else local.strftime("%-d %b %H:%M")


def _inr(x: float, decimals: int = 2) -> str:
    """₹ with Indian digit grouping: 1,23,456.78"""
    neg = x < 0
    s = f"{abs(x):.{decimals}f}"
    whole, _, frac = s.partition(".")
    if len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        whole = ",".join(groups) + "," + tail
    return ("-" if neg else "") + "₹" + whole + (("." + frac) if frac else "")
