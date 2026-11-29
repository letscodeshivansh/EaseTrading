# EaseTrading — Project Flow Report

> **Living document.** Every code change updates this file in the same commit:
> the affected flow, the Status Board, the Issues list, and a Changelog row.
>
> | | |
> |---|---|
> | **Last updated** | 2026-11-29 (FVG Analysis — second trading-analysis method) |
> | **Code version** | uncommitted changes on top of `1f8d7f1` (main) |
> | **Reviewed by** | Full line-by-line read of `apps/analysis`, `apps/api`, `apps/web`, `infra`, `render.yaml` |
> | **Tests run?** | ✅ Java: 40/40 pass (`mvn test`). ✅ Web: `tsc` + `next build` pass. ✅ Mock mode checked end-to-end in the browser. ✅ Python: 43/43 pass (Python 3.12 venv via `uv`, `apps/analysis/.venv`). ✅ First real Groww run 2026-11-24: login, profile, funds, holdings, positions, stock list OK — **market data blocked on the free plan** (see §2). |

**Legend used everywhere below**

| Mark | Meaning |
|---|---|
| ✅ | Built and working (by reading the code) |
| 🟡 | Built, but partial or has a known issue |
| ❌ | Not built yet |
| 🐞 B# | A bug — see [§6 Issues](#6-issues-found) |

---

## Contents

1. [What the app is, in one minute](#1-what-the-app-is-in-one-minute)
2. [Status Board](#2-status-board)
3. [The big picture](#3-the-big-picture)
4. [What happens when the app starts](#4-what-happens-when-the-app-starts)
5. [Flow by flow](#5-flow-by-flow)
   - [5.1 Live prices](#51-live-prices)
   - [5.2 Chart history (candles)](#52-chart-history-candles)
   - [5.3 Technical indicators](#53-technical-indicators)
   - [5.4 Fundamentals](#54-fundamentals)
   - [5.5 Screener](#55-screener)
   - [5.6 AI analysis (the verdict)](#56-ai-analysis-the-verdict)
   - [5.6b Fibonacci Analysis](#56b-fibonacci-analysis)
   - [5.6c FVG Analysis](#56c-fvg-analysis)
   - [5.7 MCP server — connecting Claude](#57-mcp-server--connecting-claude)
   - [5.8 Placing an order](#58-placing-an-order)
   - [5.9 Portfolio](#59-portfolio)
   - [5.10 Alerts](#510-alerts)
   - [5.11 Login, users and broker connection](#511-login-users-and-broker-connection)
6. [Issues found](#6-issues-found)
7. [What's left to build (roadmap)](#7-whats-left-to-build-roadmap)
8. [Reference: data stores, config switches, endpoints](#8-reference)
9. [Changelog](#9-changelog)

---

## 1. What the app is, in one minute

EaseTrading helps you pick and trade Indian stocks (NSE/BSE).

- **Code does the maths.** RSI, moving averages, Fibonacci, P/E, ROE and so on are calculated by Python code, so the numbers are never made up.
- **Claude writes the explanation.** It reads those numbers and writes an analyst-style verdict (Buy/Sell, entry, stop-loss, target).
- **You stay in control of money.** The AI can only *draft* an order. A human must press **Confirm** before anything executes.
- **MCP server.** A small "tool box" Claude can plug into, so Claude can fetch live prices, indicators and fundamentals by itself.

Three programs make up the app:

| Program | Language | Job | Folder |
|---|---|---|---|
| **web** | Next.js (TypeScript) | The screens you click on | `apps/web` |
| **api** | Spring Boot (Java 21) | The "boss": users, orders, prices, database, **talks to Groww** | `apps/api` |
| **analysis** | FastAPI (Python) | The "brain": indicators, screener, verdicts, plus the MCP server | `apps/analysis` |

Everything is **safe by default**: demo broker data (`BROKER_PROVIDER=mock`), fake fundamentals (`mock`) and fake trades (`paper`).
**Broker:** Groww (Angel One was removed on 2026-11-24). See [GROWW_INTEGRATION_PLAN.md](GROWW_INTEGRATION_PLAN.md).

---

## 2. Status Board

The one table to check first. Update it whenever anything changes.

| # | Feature | Status | Notes |
|---|---|---|---|
| 1 | **Dashboard** — 3 tabs: **Overview** (greeting, market status, indices with sparklines, portfolio, funds, Nifty 50 movers, watchlist), **Live market** (pick an index → live chart, breadth, gainers/losers), **F&O** (option chain) | ✅ | `/dashboard`, `/dashboard/live`, `/dashboard/fno` (`/` redirects). ⓘ tips explain every term for new traders. **Real prices from Yahoo** (indices, day change, movers, breadth, charts, watchlist); checked in the browser |
| 1b | **Indices** NIFTY 50, BANK NIFTY, FIN NIFTY, SENSEX | ✅ | Added to the stock list as type `IDX`, so quotes, candles, live feed and `/stocks/NIFTY` all work. Streamed from startup with the Nifty 50 basket |
| 1c | **F&O option chain** — expiries, chain with OI/volume/price/IV/Delta, PCR, max pain, support/resistance, OI chart | 🟡 | Index price is **real (Yahoo)**; option prices/OI/Greeks are **modelled** (Black-Scholes) around it and the page says so (`modelled: true`). Groww: `/v1/historical/expiries` + `/v1/option-chain` wired but **untested** (needs the paid plan). No order placing from F&O |
| 2 | **My Portfolio** — each user's own Groww holdings (P2), live P&L, today's change, allocation, risk | 🟡 | **Redesigned** (summary at top, allocation bar, sortable holdings, phone cards, risk meter). Real holdings load ✅; **valued at real Yahoo prices** (the free Groww plan blocks Groww's own prices). Demo account: 4 sample holdings with buy prices near today's real prices |
| 3 | **Stocks** — search the full NSE list, stock page with quote + chart | ✅ | `/stocks`, `/stocks/[token]`. **Stock page shows real prices** (quote, key stats, main chart, indicators, strategy verdict): Groww if it answers, else Yahoo Finance, labelled on the page; Yahoo quotes refresh every minute, demo ticks are ignored there |
| 3b | **Latest news** on each stock page (below AI analysis) | ✅ | Google News RSS search for the company name (last 30 days), kept only from major outlets (ET, Moneycontrol, Mint, Business Standard, Reuters, Bloomberg, CNBC TV18, NDTV Profit, FE, BusinessLine, Business Today, Zee Business, The Hindu); newest first, max 12, cached 15 min. Only the company name is sent out. Works in mock mode too (real headlines) |
| 4 | **Watchlist** (per user, add/remove, live prices) | ✅ | Real prices (Yahoo feed); any of the ~4,300 NSE stocks can be added |
| 5 | Groww connection | ✅ | **Per user (P2):** Settings → link own API key + secret (AES-GCM encrypted in `broker_account`, only `…last4` shown). One Groww session per user; one try, then Reconnect. Market data shared via the `.env` account. Verified 9/9 with a test key |
| 6 | Stock list sync from Groww (NSE stocks, daily) | ✅ | Now also in demo mode when prices are Yahoo (Groww's instrument file is public): 4,348 NSE equities. The 10-stock starter list is loaded first so the app works during the ~20 s download |
| 7 | Live prices — **Yahoo feed** (default, `MARKET_DATA_PROVIDER=yahoo`) | ✅ | `YahooMarketFeed`: every 15 s in market hours (5 min when closed; new stocks priced at once), 20 stocks per call. Prices can be a few minutes behind |
| 7b | Live prices — mock feed | ✅ | Only with `MARKET_DATA_PROVIDER=broker` + `BROKER_PROVIDER=mock` |
| 8 | Live prices — Groww (LTP polling, 50/call, market hours) | ⛔ | Only with `MARKET_DATA_PROVIDER=broker` + `BROKER_PROVIDER=groww`. **Free plan returns 403** — Yahoo is used instead |
| 9 | Candle chart + SMA/Fib overlays | ✅ | Gap-filling cache (B9 fixed), mock history joins live price (B8 fixed), IST dates |
| 10 | Technical indicators | ✅ | Real daily candles (400 days, so SMA 200 works), source shown in the panel title. B27 fixed |
| 11 | Fundamentals (mock / Yahoo) | 🟡 | Unchanged. Groww has no fundamentals. B10, B11 open |
| 12 | Screener | ✅ | Universe now = whole synced stock list (slow in `auto` mode) |
| 13 | AI analysis (grounded verdict) | ✅ | Stock page → Analysis → **Strategy verdict** tab. Claude path still broken (B1, B2). Works again since B27 was fixed |
| 13b | **Fibonacci Analysis** (15m / 30m / 1h) | ✅ | Stock page → Analysis → **Fibonacci Analysis** tab (default). Frozen snapshot chart with swing, levels, golden-zone band, targets, entry/stop; **drag the swing handles** or move them to a candle → server re-runs on the same snapshot; verdict (direction + status), plan, 6-point checklist, plain-English explanation; Save image. Real candles from **Yahoo** while Groww is blocked. Paper trades + scorecard **not built yet** (on hold). See §5.6b |
| 13c | **FVG Analysis** (15m / 30m / 1h / daily) | ✅ | Stock page → Analysis → **FVG Analysis** tab. A **map**, no buy/sell plan: active fair value gaps, inverse FVGs, order blocks (boxes; green = bullish/support, red = bearish/resistance) and the latest CISD, each layer toggleable; side panel with where price is, nearest zone above/below, CISD, recent pressure, and the **measured reliability** for that timeframe from [FVG_RESEARCH.md](FVG_RESEARCH.md). See §5.6c |
| 14 | MCP server | 🟡 | Unchanged — B3, B4, B5 open (after basics) |
| 15 | Paper orders | ⏸ | **Removed for now** (2026-11-26) — real orders come in plan P3 ([MULTI_USER_PLAN.md](MULTI_USER_PLAN.md)). Old `orders`/`position` tables left in the DB, unused |
| 16 | Real orders through Groww | ❌ | Plan P3: review → confirm → Groww, per user |
| 17 | Paper portfolio | ⏸ | Removed with paper orders |
| 18 | Alerts | 🟡 | Stock picker uses watchlist; still no email/push; B17 |
| 19 | **Login** — email + password, Google sign-in | ✅ | `/login` page; login cookie (httpOnly, 7 days); **every endpoint needs login**; each user sees only their own watchlist/alerts; 5 wrong passwords → 15-min lock. Google button appears once `GOOGLE_CLIENT_ID` is set. Verified: 12/12 end-to-end checks |
| 20 | Header shows real data source + trading mode | ✅ | Part of B18 fixed |
| 21 | Run locally — **no Docker, no DB server** | ✅ | One SQLite file (`apps/api/easetrading.db`); Docker Compose optional (api + analysis + web only). api and web listen on **127.0.0.1 only** |
| 21b | **Open on my phone** (Tailscale Serve, private to my devices) | ✅ | `https://b2bmlblr0254.taile29b55.ts.net` (tailnet only): `/` → web `127.0.0.1:3000`, `/api` → api `127.0.0.1:8080`. Tested: pages, api, saves, live-price WebSocket. Needs the Mac on, both apps running, Tailscale connected. Stop with `tailscale serve reset` |
| 22 | Deploy: Render + Vercel | 🟡 | Keep `BROKER_PROVIDER=mock` until B6 is fixed. Free Render has no disk → SQLite data resets on each deploy |
| 23 | Automated tests | 🟡 | Java 43 pass; Python 43 pass |

---

## 3. The big picture

```mermaid
flowchart LR
    U(["👤 You"])
    CL(["🤖 Claude<br/>Desktop / Code"])

    subgraph WEB["web — Next.js :3000"]
      PAGES["Dashboard · Screener · Orders<br/>Portfolio · Alerts"]
    end

    subgraph API["api — Spring Boot :8080 (the boss)"]
      CTRL["REST controllers<br/>+ WebSocket /api/stream"]
      FEED["Market feed<br/>mock or live"]
      ORD["Orders + Risk engine"]
      ALR["Alert checker<br/>every 10s"]
    end

    subgraph PY["analysis — FastAPI :8000 (the brain)"]
      IND["Indicators engine"]
      FUN["Fundamentals"]
      SCR["Screener"]
      VER["Verdict engine<br/>+ 10 personas"]
      MCP["MCP server<br/>(separate process, stdio)"]
    end

    PG[("SQLite file<br/>watchlist · alerts · paper trades · history")]
    MEM["In memory<br/>stock list · live prices · candle & fundamentals cache"]
    AO[["Groww Trade API"]]
    YF[["Yahoo Finance"]]

    U --> PAGES
    PAGES -- "HTTP + WebSocket" --> CTRL
    CTRL --> ORD
    CTRL -- "HTTP" --> IND & FUN & SCR & VER
    FEED --> MEM
    MEM -- "ticks" --> CTRL
    CTRL --> PG
    ORD --> PG
    FEED -. "BROKER_PROVIDER=groww<br/>LTP polling" .-> AO
    CTRL -. "holdings, funds,<br/>quotes, candles" .-> AO
    FUN -. "auto mode" .-> YF
    VER -. "tries Claude via Agent SDK<br/>(never succeeds today, B1/B2)" .-> CL
    CL -- "stdio (not set up yet, B5)" --> MCP
    MCP -- "HTTP, no auth" --> CTRL
    MCP --> IND & FUN & SCR
```

**In plain words**

- The **browser only talks to the api**, never to Python or the broker directly.
- The **api asks Python** to do any maths. It **saves only what the app owns** (watchlist, alerts, paper trades, history) in one **SQLite file**; everything the broker owns is fetched live and cached briefly **in memory**.
- **Prices** go: feed → in-memory price map → WebSocket → browser (no Redis).
- **Claude** can connect in two ways. Neither works end-to-end yet (see §5.6 and §5.7):
  1. The analysis service calls Claude itself through the Agent SDK.
  2. Claude (Desktop/Code) calls our **MCP server** tools.

---

## 4. What happens when the app starts

```mermaid
flowchart TD
    S["mvn spring-boot:run (or docker compose)"] --> A["api starts"]
    A --> A1["SQLite file opened/created<br/>tables created/updated (ddl-auto: update)"]
    A1 --> B{"BROKER_PROVIDER"}
    B -- "mock" --> BM["MockBrokerAdapter + MockMarketFeed (250 ms ticks)"]
    B -- "groww" --> BG["GrowwAdapter + GrowwMarketFeed (LTP every 2 s in market hours)"]
    A1 --> I1["① InstrumentSync (@Order 1)"]
    I1 --> I2{"provider?"}
    I2 -- "groww" --> I3["Download Groww instrument CSV<br/>load ≈4,300 NSE equities into memory"]
    I2 -- "mock" --> I4["10 well-known stocks in memory"]
    I3 -- "download fails" --> I4
    I3 --> SB["② SubscriptionBootstrap (@Order 2)<br/>stream: 3 defaults + every watchlist stock + my holdings"]
    I4 --> SB
    A1 --> T{"TRADING_MODE"}
    T -- "paper" --> P["PaperTradeExecutor"]
    T -- "live" --> LV["LiveTradeExecutor — rejects every order until G5"]
    A1 --> AL["AlertService loop every 10 s"]
    S --> PY["analysis starts (uvicorn)"]
    S --> W["web starts (Next.js)"]
```

| Step | Code |
|---|---|
| Spring Boot entry, scheduling on | [ApiApplication.java:18](../apps/api/src/main/java/com/easetrading/api/ApiApplication.java#L18) |
| ① Stock list sync (Groww CSV or 10-stock seed) | [InstrumentSync.java:56](../apps/api/src/main/java/com/easetrading/api/instrument/InstrumentSync.java#L56) |
| ② Decide what streams (runs after ①, fixes B7) | [SubscriptionBootstrap.java:40](../apps/api/src/main/java/com/easetrading/api/marketdata/SubscriptionBootstrap.java#L40) |
| Broker chosen by `easetrading.broker.provider` | [MockBrokerAdapter.java:26](../apps/api/src/main/java/com/easetrading/api/broker/mock/MockBrokerAdapter.java#L26), [GrowwAdapter.java:26](../apps/api/src/main/java/com/easetrading/api/broker/groww/GrowwAdapter.java#L26) |
| Executor chosen by `easetrading.trading.mode` (live = blocked) | [PaperTradeExecutor.java:18](../apps/api/src/main/java/com/easetrading/api/order/PaperTradeExecutor.java#L18), [LiveTradeExecutor.java:17](../apps/api/src/main/java/com/easetrading/api/order/LiveTradeExecutor.java#L18) |
| Stock list held in memory (search, lookups) | [InstrumentStore.java](../apps/api/src/main/java/com/easetrading/api/instrument/InstrumentStore.java) |
| Database = one SQLite file (`DB_PATH`, default `apps/api/easetrading.db`) | [application.yml](../apps/api/src/main/resources/application.yml) |

---

## 5. Flow by flow

Each flow has a diagram, a step table with exact code locations, and its known gaps.

### 5.1 Live prices

```mermaid
flowchart LR
    F{"BROKER_PROVIDER"}
    F -- mock --> MK["MockMarketFeed<br/>random walk ±0.15% every 250 ms<br/>starts at MockPrices.base"]
    F -- groww --> GW["GrowwMarketFeed<br/>GET /v1/live-data/ltp (≤50 stocks/call)<br/>every 2 s in market hours, 60 s otherwise"]
    MK --> QC["QuoteCache.publish(tick)"]
    GW --> QC
    QC --> K["In-memory map<br/>latest price per stock"]
    QC --> WS["MarketStreamHandler → every browser<br/>(direct push, no Redis)"]
    WS --> HK["useLiveQuotes(tokens)<br/>subscribes this page's stocks"]
    HK --> UI["Watchlist · stock page · portfolio rows"]
```

| Step | What happens | Code |
|---|---|---|
| 1 | **Default:** Yahoo feed, real prices for every streamed stock (20 per call, every 15 s in market hours) | [YahooMarketFeed.java](../apps/api/src/main/java/com/easetrading/api/marketdata/YahooMarketFeed.java), [YahooCandles.prices()](../apps/api/src/main/java/com/easetrading/api/marketdata/YahooCandles.java) |
| 1″ | Mock feed (only `MARKET_DATA_PROVIDER=broker` + mock): fake price per streamed stock | [MockMarketFeed.java:37](../apps/api/src/main/java/com/easetrading/api/marketdata/MockMarketFeed.java#L37) |
| 1′ | Groww feed: batched LTP, paced by the rate limiter, only in market hours | [GrowwMarketFeed.java:43](../apps/api/src/main/java/com/easetrading/api/marketdata/GrowwMarketFeed.java#L43), [MarketHours.java](../apps/api/src/main/java/com/easetrading/api/marketdata/MarketHours.java) |
| 2 | Kept in memory + pushed to listeners (Java-time-aware JSON — B22) | [QuoteCache.java:34](../apps/api/src/main/java/com/easetrading/api/marketdata/QuoteCache.java#L34) |
| 3 | WebSocket forwards to all browsers (thread-safe session wrappers) | [MarketStreamHandler.java](../apps/api/src/main/java/com/easetrading/api/stream/MarketStreamHandler.java) |
| 4 | Each page subscribes the stocks it shows; re-subscribes after reconnect | [useLiveQuotes.ts:17](../apps/web/hooks/useLiveQuotes.ts#L17) |

**What streams:** 3 defaults, plus every watchlist stock, plus your holdings, plus any stock page you open.

**Gaps**
- Groww's true real-time stream only works through its Python SDK. We poll instead, which is fine for a personal dashboard. A streaming bridge is phase G6.
- Exchange holidays aren't modelled; on a holiday the feed just polls unchanged prices.
- Every browser still receives every tick.

### 5.2 Chart history (candles)

```mermaid
flowchart TD
    B["Chart: getCandles(token, 1d, 250 days)"] --> C["GET /api/candles/{token}"]
    C --> S{"In memory and fresh?<br/>daily 15 min · intraday 1 min<br/>covers the asked range?"}
    S -- "yes" --> R["Return the requested range"]
    S -- "no" --> BR{"Broker"}
    BR -- mock --> SY["Deterministic history<br/>ending at the live mock price"]
    BR -- groww --> GW["GET /v1/historical/candles<br/>in ≤180-day chunks (daily)"]
    SY --> SV["Keep in memory (max 300 series, LRU)"]
    GW --> SV
    SV --> R
    R --> CH["CandleChart (dates shown in IST)<br/>+ SMA 50/200 + Fib lines + live last bar"]
```

| Step | Code |
|---|---|
| In-memory candle cache (no DB table; the broker already stores history) | [CandleService.java](../apps/api/src/main/java/com/easetrading/api/marketdata/CandleService.java) |
| Groww candles, chunking, interval mapping | [GrowwAdapter.java:126](../apps/api/src/main/java/com/easetrading/api/broker/groww/GrowwAdapter.java#L126) |
| Mock history (fixes B8) | [MockBrokerAdapter.java:107](../apps/api/src/main/java/com/easetrading/api/broker/mock/MockBrokerAdapter.java#L107) |
| Chart, IST date fix | [CandleChart.tsx](../apps/web/components/CandleChart.tsx) |

### 5.3 Technical indicators

```mermaid
flowchart LR
    W["Dashboard picks a stock"] --> A["GET /api/indicators/{token}"]
    A --> C["CandleService<br/>(250 days)"]
    C --> P["POST analysis /indicators"]
    P --> E["engine.compute_all()"]
    E --> MA["Moving averages<br/>SMA 50/100/200, EMA 12/26<br/>golden/death cross"]
    E --> OS["RSI(14), MACD"]
    E --> BB["Bollinger %B, bandwidth"]
    E --> FB["Fibonacci<br/>swing high/low, levels, extensions"]
    E --> SR["Support / resistance<br/>(pivot clusters) + volume"]
    MA & OS & BB & FB & SR --> OUT["One JSON bundle"] --> IP["IndicatorPanel + chart Fib lines"]
```

| Piece | Code |
|---|---|
| Java endpoint | [IndicatorController.java:34](../apps/api/src/main/java/com/easetrading/api/indicator/IndicatorController.java#L34) |
| Python entry | [main.py:29](../apps/analysis/main.py#L29) → [engine.py:36](../apps/analysis/indicators/engine.py#L36) |
| Each formula | [moving_averages.py](../apps/analysis/indicators/moving_averages.py), [oscillators.py](../apps/analysis/indicators/oscillators.py), [bands.py](../apps/analysis/indicators/bands.py), [fibonacci.py](../apps/analysis/indicators/fibonacci.py), [support_resistance.py](../apps/analysis/indicators/support_resistance.py) |

**Real candles (2026-11-29).** The indicators no longer use the broker's demo history: they use `MethodCandles` (Groww if it answers, else Yahoo) for **400 calendar days** (~280 trading days, enough for SMA 200). The answer carries `source`, shown in the panel title. The stock page's main chart does the same via `GET /api/candles/{token}?real=true`; the dashboard's live chart still uses the broker (demo) candles, to match the demo live feed.

### 5.4 Fundamentals

```mermaid
flowchart TD
    A["GET /api/fundamentals/{token}"] --> T{"Fetched today already?<br/>(in-memory cache)"}
    T -- Yes --> R["Return today's copy"]
    T -- No --> P["GET analysis /fundamentals/{symbol}"]
    P --> M{"FUNDAMENTALS_MODE"}
    M -- mock --> MK["MockProvider<br/>numbers from a hash of the symbol<br/>🐞 B10"]
    M -- auto --> Y["YahooProvider (yfinance)<br/>P/E, EPS, ROE, growth, D/E<br/>🐞 B11 D/E unit"]
    Y --> N["NseBseProvider<br/>❌ stub, returns nothing"]
    N --> BF["Fill any blanks from MockProvider"]
    MK --> SV["Remember as today's copy"]
    BF --> SV
    SV --> R
```

| Step | Code |
|---|---|
| Cache-per-day logic (in memory) | [FundamentalService.java](../apps/api/src/main/java/com/easetrading/api/fundamental/FundamentalService.java) |
| Mode switch | [fundamentals/service.py:22](../apps/analysis/fundamentals/service.py#L22) |
| Providers | [providers.py](../apps/analysis/fundamentals/providers.py) |

⚠ In `auto` mode, any missing real value is **quietly replaced with a fake mock value**, and the response's `source` still says `YAHOO`. A screener result can therefore rest on invented FII/DII numbers. Until the NSE/BSE fetch exists, this applies to FII/DII on every stock.

### 5.5 Screener

```mermaid
flowchart LR
    UI["Screener page<br/>edit thresholds"] --> A["POST /api/screener/run {rules}"]
    A --> U["Universe = all instruments in DB<br/>(10 today)"]
    U --> P["POST analysis /screen"]
    P --> L["For each stock:<br/>get fundamentals → check each rule"]
    L --> RK["Keep stocks passing all mandatory rules<br/>rank by score, then ROE"]
    RK --> UI
```

Default rules: P/E < 30 · ROE > 25% · EPS > 0 · FII > 5% · DII > 5% · profit growth > 0 · (optional) D/E < 1.

| Piece | Code |
|---|---|
| Java endpoint | [ScreenerController.java:34](../apps/api/src/main/java/com/easetrading/api/screener/ScreenerController.java#L34) |
| Rules | [rules.py:22](../apps/analysis/screener/rules.py#L22) |
| Loop + ranking | [screener/service.py:13](../apps/analysis/screener/service.py#L13) |

**Gap.** Stocks are screened one at a time, each with a live Yahoo call in `auto` mode. Once the full symbol master (thousands of stocks) is loaded, this will be very slow.

### 5.6 AI analysis (the verdict)

```mermaid
flowchart TD
    UI["Dashboard: pick strategy → Analyze"] --> A["POST /api/analysis/{token} {strategy}"]
    A --> G["Gather 250 days of candles<br/>+ today's fundamentals"]
    G --> P["POST analysis /analyze"]
    P --> I["compute_all(candles)"]
    I --> E{"Enough data?"}
    E -- No --> ND["NEUTRAL, 'not enough history'"]
    E -- Yes --> SC["4 sub-scores 0..1<br/>technical · valuation · quality · momentum"]
    SC --> W["Weighted by persona<br/>e.g. Citadel = technical-heavy"]
    W --> RT["Composite → rating<br/>0.75+ STRONG_BUY … below 0.25 STRONG_SELL"]
    RT --> LV["Entry = last close<br/>Stop = nearest support/Fib below<br/>Target = nearest resistance/Fib above, min 1.5× reward"]
    LV --> CL{"Try Claude<br/>(Agent SDK)"}
    CL -- "fails — always today<br/>🐞 B1, B2" --> GM["Grounded memo<br/>(template text from the numbers)"]
    CL -- "valid JSON" --> CM["Claude's rating, levels and memo<br/>numbers in 'signals' stay ours"]
    GM --> SV["api saves analysis_report row"]
    CM --> SV
    SV --> CARD["AnalysisCard shows rating,<br/>plan, score bars, memo"]
```

| Step | Code |
|---|---|
| Java orchestration + save | [AnalysisService.java:47](../apps/api/src/main/java/com/easetrading/api/analysis/AnalysisService.java#L47) |
| Python orchestration | [strategies/service.py:22](../apps/analysis/strategies/service.py#L22) |
| Scores, rating, trade levels | [verdict.py:179](../apps/analysis/strategies/verdict.py#L179), [verdict.py:116](../apps/analysis/strategies/verdict.py#L116) |
| 10 personas + weights | [personas.py:19](../apps/analysis/strategies/personas.py#L19) |
| Prompt sent to Claude | [prompt_builder.py](../apps/analysis/strategies/prompt_builder.py) |
| Claude call | [claude_runner.py:32](../apps/analysis/strategies/claude_runner.py#L32) |
| Fallback memo | [memo.py:14](../apps/analysis/strategies/memo.py#L14) |

**Gaps**

- 🐞 B1/B2: the Claude path never succeeds, so every verdict today is the grounded template.
- The Docker image installs only `requirements.txt` ([Dockerfile:4](../apps/analysis/Dockerfile#L4)), never the AI extras. The Agent SDK also needs a logged-in Claude on the same machine, which a cloud container doesn't have.
- When Claude *does* answer, its entry/stop/target are accepted as long as they're present. Nothing checks they're sensible, for example that the stop is below entry on a BUY ([verdict.py:214](../apps/analysis/strategies/verdict.py#L214)).
- Verdicts are saved with no `userId` and aren't cached, so each click recomputes from scratch.

### 5.6b Fibonacci Analysis

The first **trading-analysis method**. Plan and rules: [FIBONACCI_ANALYSIS_PLAN.md](FIBONACCI_ANALYSIS_PLAN.md).

```mermaid
flowchart TD
    UI["Stock page → Analysis → Fibonacci Analysis<br/>pick 15m / 30m / 1h → Run"] --> A["POST /api/methods/fibonacci/{token}<br/>{timeframe, snapshotId?, anchors?}"]
    A --> S{"snapshotId given<br/>and still kept?"}
    S -- "yes (user moved the lines)" --> SN["Same frozen candles"]
    S -- "no" --> L{"Broker = Groww<br/>and it returns candles?"}
    L -- yes --> GW["Groww candles"]
    L -- "no (free plan 403 / mock)" --> YH["YahooCandles<br/>15m/30m ≤ 60 days, 1h ≤ 2 years<br/>cached 1 min"]
    GW --> KEEP["Keep as snapshot (memory, 3 h, max 200)<br/>+ higher timeframe: 15m→1h, 30m/1h→daily"]
    YH --> KEEP
    KEEP --> PY["POST analysis /methods/fibonacci"]
    SN --> PY
    PY --> Z["ATR zigzag swings (reversal ≥ 3×ATR)"]
    Z --> IMP["Impulse = last leg that broke the previous swing<br/>(or the user's anchors)"]
    IMP --> LV["Levels 23.6…78.6%, extensions 127.2 / 161.8%"]
    LV --> ST["Zone + confirmation candle + failure (close beyond 78.6%)<br/>→ WAIT_PULLBACK · IN_ZONE · CONFIRMED · MOVED_AWAY · FAILED"]
    ST --> CTX["Trend (structure + EMA50), higher timeframe,<br/>pullback volume, confluence"]
    CTX --> OUT["Verdict + plan (entry/stop/targets/R:R)<br/>+ 6-point checklist + plain-English text"]
    OUT --> RES["api adds snapshotId, source, candles"]
    RES --> CH["FibSnapshotChart: levels, golden band,<br/>drag handles, move-to-candle, Save image"]
    RES --> VD["FibVerdict + 'What this means' cards"]
```

| Step | Code |
|---|---|
| Endpoint | [FibonacciAnalysisController.java](../apps/api/src/main/java/com/easetrading/api/method/FibonacciAnalysisController.java) |
| Candle source, snapshot, higher timeframe | [FibonacciAnalysisService.java](../apps/api/src/main/java/com/easetrading/api/method/FibonacciAnalysisService.java) |
| Yahoo intraday candles (ticker mapping, limits) | [YahooCandles.java](../apps/api/src/main/java/com/easetrading/api/marketdata/YahooCandles.java) |
| Python call | [AnalysisClient.java](../apps/api/src/main/java/com/easetrading/api/analysis/AnalysisClient.java) `fibonacci()` |
| Swings (ATR zigzag, structure, EMA) | [methods/swings.py](../apps/analysis/methods/swings.py) |
| All rules, verdict, plan, text | [methods/fibonacci_analysis.py](../apps/analysis/methods/fibonacci_analysis.py) |
| Panel (timeframe, run, layout) | [FibonacciAnalysis.tsx](../apps/web/components/fibonacci/FibonacciAnalysis.tsx) |
| Chart with draggable lines | [FibSnapshotChart.tsx](../apps/web/components/fibonacci/FibSnapshotChart.tsx) |
| Verdict, plan, checklist, ⓘ tips | [FibVerdict.tsx](../apps/web/components/fibonacci/FibVerdict.tsx) |
| Tests | [test_fibonacci_analysis.py](../apps/analysis/tests/test_fibonacci_analysis.py) (12), [YahooCandlesTest.java](../apps/api/src/test/java/com/easetrading/api/marketdata/YahooCandlesTest.java) (3) |

**Gaps**
- **Paper trades and the Fibonacci scorecard aren't built** (on hold by choice). Signals aren't logged yet, so there's no track record.
- **Yahoo is an unofficial source** (B29): it can change or rate-limit without notice. Answers always say "from Yahoo Finance".
- The 1-hour chart's last bar of the day is only 15 minutes long (09:15–15:30 has 6¼ hours); this is how NSE hourly bars are built.
- Harmonic patterns (phase F5) are not started.

### 5.6c FVG Analysis

The second **trading-analysis method**. Research and the numbers it shows: [FVG_RESEARCH.md](FVG_RESEARCH.md). It is a map, not a signal: our test found no edge over random zones, so it shows no buy/sell plan.

```mermaid
flowchart TD
    UI["Stock page → Analysis → FVG Analysis<br/>15m / 30m / 1h / Daily → Run"] --> A["POST /api/methods/fvg/{token} {timeframe}"]
    A --> MC["MethodCandles: Groww if it answers, else Yahoo<br/>15m 28 d · 30m 56 d · 1h 120 d · 1d 365 d"]
    MC --> PY["POST analysis /methods/fvg"]
    PY --> G["FVGs (3-candle gap ≥ 0.1 ATR, same session intraday)"]
    G --> LIFE["Life of each gap: tested → filled (gone)<br/>or a close through it → inverse FVG"]
    PY --> OB["Order blocks: last opposite candle before a<br/>≥1.5 ATR move that breaks the 10-candle high/low"]
    PY --> CI["CISD: close past the open of the last run (≥2 candles)<br/>+ the level to watch now"]
    LIFE --> SEL["Active zones → nearest 4 above / 4 below + any containing price,<br/>skip zones overlapping >50%"]
    OB --> SEL
    SEL --> OUT["Headline, nearest support/resistance, CISD,<br/>recent pressure, measured reliability, plain-English text"]
    CI --> OUT
    OUT --> CH["FvgChart: boxes from where each zone formed,<br/>layer toggles, CISD arrow + line"]
    OUT --> SM["FvgSummary: ladder, CISD, pressure, reliability table"]
```

| Step | Code |
|---|---|
| Endpoint | [FvgAnalysisController.java](../apps/api/src/main/java/com/easetrading/api/method/FvgAnalysisController.java) |
| Service (timeframes, history, answer) | [FvgAnalysisService.java](../apps/api/src/main/java/com/easetrading/api/method/FvgAnalysisService.java) |
| Shared candle loader (also used by Fibonacci) | [MethodCandles.java](../apps/api/src/main/java/com/easetrading/api/method/MethodCandles.java) |
| Zones, CISD, summary, text, measured numbers | [methods/fvg_analysis.py](../apps/analysis/methods/fvg_analysis.py) |
| Panel (timeframe, run, layers, zone list, text) | [FvgAnalysis.tsx](../apps/web/components/fvg/FvgAnalysis.tsx) |
| Chart with zone boxes | [FvgChart.tsx](../apps/web/components/fvg/FvgChart.tsx) |
| Side panel | [FvgSummary.tsx](../apps/web/components/fvg/FvgSummary.tsx) |
| Tests | [test_fvg_analysis.py](../apps/analysis/tests/test_fvg_analysis.py) (9) |

**Gaps**
- No buy/sell plan and no signal log yet; both wait for paper trading (F4).
- The reliability numbers are fixed from the 2026-11-29 study; they don't update by themselves.
- Breaker blocks (broken order blocks) aren't drawn; a broken order block simply disappears.
- Combining with Fibonacci ("FVG inside the golden zone") is not built; it needs its own test first.

### 5.7 MCP server — connecting Claude

This is the core goal of the project. The intent is:

```mermaid
sequenceDiagram
    actor You
    participant C as Claude (Desktop / Code)
    participant M as mcp_server.py (stdio)
    participant A as api :8080
    participant P as Python engines (in-process)

    You->>C: "Analyse RELIANCE for me"
    C->>M: ❌ search_instruments("RELIANCE")  — tool does not exist (B4)
    C->>M: get_candles(token)
    M->>A: GET /api/candles/{token}
    A-->>M: OHLCV
    C->>M: get_indicators(token)
    M->>A: GET /api/candles/{token}
    M->>P: engine.compute_all()
    C->>M: get_fundamentals("RELIANCE")
    M->>P: get_fundamentals() (runs locally)
    C->>M: run_screener()
    M->>A: GET /api/instruments/search?q=  → [] empty (B3)
    C-->>You: Verdict + memo
    C->>M: prepare_order(...) — DRAFT only
    M->>A: POST /api/orders
    Note over You,A: You confirm in the web app.<br/>No MCP tool can confirm.
```

**Tools that exist today** ([mcp_server.py](../apps/analysis/mcp_server.py))

| Tool | Input | Calls | Works? |
|---|---|---|---|
| `get_quote` | token | `GET /api/quotes/{token}` | ✅ |
| `get_candles` | token, interval, days | `GET /api/candles/{token}` | ✅ |
| `get_fundamentals` | **symbol** | local Python | ✅ but runs its *own* mode (`FUNDAMENTALS_MODE` of the MCP process) and skips the api's daily cache |
| `get_indicators` | token | candles from api, maths locally | ✅ |
| `run_screener` | rules | `GET /api/instruments/search?q=` | ❌ B3: always scans 0 stocks |
| `get_portfolio` | — | `GET /api/portfolio` | ✅ (dev user) |
| `prepare_order` | token, side, type, qty, price | `POST /api/orders` | ✅ draft only. Not in the Agent SDK allow-list, but Desktop/Code would offer it. |

**What's missing for "connect via Claude easily"**

1. 🐞 B5: the server isn't registered in Claude Desktop (`claude_desktop_config.json`) or Claude Code (`.mcp.json`), and there's no setup guide.
2. 🐞 B4: there's no way to turn "RELIANCE" into its token `2885`. Most tools need the token, so Claude gets stuck at step one.
3. There's no `analyze(token, strategy)` tool, so Claude can't ask for the platform's own grounded verdict or persona view.
4. The MCP server calls the api **without any auth**. That works only because every endpoint is open (🐞 B6). Once auth is added, the MCP server needs a service token.
5. The LLD plans a separate `apps/mcp-server`. Today it lives inside `apps/analysis` and imports its modules directly.

### 5.8 Placing an order

The two-step safety flow:

```mermaid
flowchart TD
    T["OrderTicket: side, type, qty, price"] --> R["Review → POST /api/orders"]
    MCPD["MCP prepare_order"] --> R
    R --> D1["Look up instrument"]
    D1 --> D2["Latest price (in memory)<br/>🐞 B14: 0 if none → order value ₹0"]
    D2 --> RK["RiskEngine checks"]
    RK --> C1["1. Qty > 0"]
    RK --> C2["2. Value ≤ ₹1,00,000"]
    RK --> C3["3. LIMIT within ±10% of LTP"]
    RK --> C4["4. BUY: stock ≤ 25% of book"]
    RK --> C5["5. BUY: today's loss > −₹25,000"]
    RK -.-> C6["❌ SELL: do I own it? (B15)"]
    C1 & C2 & C3 & C4 & C5 --> SV["Save order as DRAFT<br/>+ risk report + audit log"]
    SV --> SH["Show ✓/✗ per check"]
    SH --> Q{"You press Confirm?"}
    Q -- No --> X["Cancel → CANCELLED"]
    Q -- Yes --> CF["POST /api/orders/{id}/confirm"]
    CF --> G1{"Status is DRAFT<br/>and risk passed?"}
    G1 -- No --> ERR["409 / 422 error"]
    G1 -- Yes --> EX{"TRADING_MODE"}
    EX -- paper --> PF["Instant fill at LTP or limit price<br/>→ FILLED → update position"]
    EX -- live --> LF["Angel One placeOrder<br/>→ SUBMITTED<br/>🐞 B12: stays SUBMITTED forever"]
    PF --> AU["Audit log ORDER_CONFIRMED"]
    LF --> AU
```

| Step | Code |
|---|---|
| Endpoints (no one-shot "place" endpoint, by design) | [OrderController.java:41](../apps/api/src/main/java/com/easetrading/api/order/OrderController.java#L41) |
| Create draft | [OrderService.java:62](../apps/api/src/main/java/com/easetrading/api/order/OrderService.java#L62) |
| Risk checks | [RiskEngine.java:37](../apps/api/src/main/java/com/easetrading/api/order/RiskEngine.java#L37) |
| Confirm + guards | [OrderService.java:84](../apps/api/src/main/java/com/easetrading/api/order/OrderService.java#L84) |
| Paper fill | [PaperTradeExecutor.java:26](../apps/api/src/main/java/com/easetrading/api/order/PaperTradeExecutor.java#L26) |
| Live send | [LiveTradeExecutor.java:36](../apps/api/src/main/java/com/easetrading/api/order/LiveTradeExecutor.java#L36), [AngelOneClient.java:131](../apps/api/src/main/java/com/easetrading/api/broker/AngelOneClient.java#L131) |
| Position maths | [Position.java:41](../apps/api/src/main/java/com/easetrading/api/position/Position.java#L41) |
| UI ticket | [OrderTicket.tsx:26](../apps/web/components/OrderTicket.tsx#L26) |

**Note.** The "only a human can confirm" rule is enforced **only by the UI and by the MCP server not having a confirm tool**. The api itself can't tell a human from a script. Anything that can reach `/api/orders/{id}/confirm` can confirm (🐞 B6).

### 5.9 Portfolio

```mermaid
flowchart LR
    P["GET /api/portfolio"] --> H["broker.holdings()<br/>Groww: GET /v1/holdings/user (cached 5 s)"]
    H --> M["Match each holding to our stock list<br/>(trading symbol, then ISIN)"]
    M --> L["Prices in 2 batched calls:<br/>LTP + OHLC (previous close)"]
    L --> V["Invested · value · P&L · today's change · allocation"]
    V --> R["Risk view: largest holding, HHI"]
    P2["GET /api/portfolio/paper"] --> PP["Paper positions from app orders"]
```

| Piece | Code |
|---|---|
| Real portfolio | [BrokerPortfolioService.java:56](../apps/api/src/main/java/com/easetrading/api/portfolio/BrokerPortfolioService.java#L56) |
| Holding → stock matching | [InstrumentResolver.java](../apps/api/src/main/java/com/easetrading/api/instrument/InstrumentResolver.java) |
| Endpoints (`/api/portfolio`, `/positions`, `/paper`) | [PortfolioController.java](../apps/api/src/main/java/com/easetrading/api/position/PortfolioController.java) |
| Page with "My Portfolio" / "Paper trades" tabs | [portfolio/page.tsx](../apps/web/app/portfolio/page.tsx) |

**No price = no fake P&L (B24 fix).** A holding with no live price comes back with `priceAvailable: false`: its LTP and P&L are null, its value is shown *at cost* (so allocation still adds up), and totals count only priced holdings (`pricedHoldings`). The UI says "Price unavailable" and shows "—" for returns.

**UI (2026-11-24 redesign):** current-value summary at the top with invested, total and today's returns · allocation as a segmented bar (top 5 + "Other", validated colour-blind-safe dark palette) · holdings as a sortable table on desktop and cards on phones · concentration meter with a 25% line · "Paper trades" tab. Components: [AllocationBar.tsx](../apps/web/components/portfolio/AllocationBar.tsx), [HoldingsList.tsx](../apps/web/components/portfolio/HoldingsList.tsx).

⏳ **To verify once market data is available:** is Groww's OHLC `close` the *previous* day's close (needed for "today's P&L")? If not, switch to the quote's `day_change`.

### 5.9b Dashboard, Stocks and Watchlist

The dashboard is one folder with three tabs (shared layout: header + tab bar):

```mermaid
flowchart TD
    R["/"] -->|redirect| D["/dashboard · Overview"]
    D --> DA["GET /api/dashboard<br/>mode · broker status · funds · portfolio summary<br/>(each part fails independently)"]
    D --> MO["GET /api/market/overview (cached 5 s)<br/>indices + 30-day sparkline · Nifty 50 top 5 gainers/losers · breadth"]
    D --> WL["Watchlist panel: GET/POST/DELETE /api/watchlist"]
    L["/dashboard/live · Live market"] --> MO
    L --> CC["Candle chart for the chosen index<br/>GET /api/candles/NIFTY… + live ticks"]
    F["/dashboard/fno · F&O"] --> FU["GET /api/fno/underlyings"]
    F --> FE["GET /api/fno/expiries?underlying= (cached 1 h)"]
    F --> FC["GET /api/fno/chain?underlying=&expiry= (cached 10 s, page refreshes every 10 s)<br/>spot · strikes · PCR · max pain · support · resistance · reading"]
    FC --> B{"BrokerAdapter"}
    B -->|mock| MK["MockOptions: Black-Scholes + OI bell curve"]
    B -->|groww| GW["/v1/historical/expiries · /v1/option-chain"]
    ST["/stocks"] --> SE["GET /api/instruments/search?q="]
    SE --> SP["/stocks/[token]"]
    SP --> Q["GET /api/instruments/{token}<br/>stock + live quote (day change, 52W, volume, mkt cap)"]
    SP --> CH["Chart + indicators + AI analysis"]
    SP --> NW["Latest news: GET /api/news/{token}<br/>Google News RSS → trusted outlets only, cached 15 min"]
    SP --> TR["Trade (paper) → /orders?token=…"]
```

| Piece | Code |
|---|---|
| Dashboard endpoint | [DashboardController.java](../apps/api/src/main/java/com/easetrading/api/dashboard/DashboardController.java) |
| Stock news | [NewsService.java](../apps/api/src/main/java/com/easetrading/api/news/NewsService.java), [StockNews.tsx](../apps/web/components/StockNews.tsx) |
| Watchlist (new user gets RELIANCE, TCS, HDFCBANK) | [WatchlistService.java](../apps/api/src/main/java/com/easetrading/api/watchlist/WatchlistService.java) |
| Stock detail + search | [InstrumentController.java](../apps/api/src/main/java/com/easetrading/api/instrument/InstrumentController.java) |
| Market overview | [MarketService.java](../apps/api/src/main/java/com/easetrading/api/market/MarketService.java), [Indices.java](../apps/api/src/main/java/com/easetrading/api/instrument/Indices.java) |
| F&O | [FnoService.java](../apps/api/src/main/java/com/easetrading/api/fno/FnoService.java) (PCR, max pain, reading), [MockOptions.java](../apps/api/src/main/java/com/easetrading/api/broker/mock/MockOptions.java) |
| Dashboard pages | [layout.tsx](../apps/web/app/dashboard/layout.tsx), [Overview](../apps/web/app/dashboard/page.tsx), [Live](../apps/web/app/dashboard/live/page.tsx), [F&O](../apps/web/app/dashboard/fno/page.tsx); components in `components/market`, `components/fno`, `components/dashboard` |
| Other pages | [stocks/page.tsx](../apps/web/app/stocks/page.tsx), [stocks/[token]/page.tsx](../apps/web/app/stocks/[token]/page.tsx) |

### 5.10 Alerts

```mermaid
flowchart TD
    UI["Alerts page: stock, PRICE/RSI, above/below, value"] --> C["POST /api/alerts → ACTIVE"]
    LOOP["Every 10 s: AlertService.evaluateAll()"] --> EA["For each ACTIVE alert"]
    EA --> TY{"Type"}
    TY -- PRICE --> RP["Latest price (in memory)"]
    TY -- RSI --> RR["250 days of candles → Python /indicators → rsi14"]
    RP --> CK{"Condition met?"}
    RR --> CK
    CK -- No --> SV["Save lastValue"]
    CK -- Yes --> TR["TRIGGERED + audit log<br/>+ NotificationService<br/>(prints to console only)"]
```

Code: [AlertService.java:70](../apps/api/src/main/java/com/easetrading/api/alert/AlertService.java#L70), [NotificationService.java:15](../apps/api/src/main/java/com/easetrading/api/alert/NotificationService.java#L15).

**Gaps**

- No email or push notifications.
- Alerts fire once and never re-arm.
- Each RSI alert makes an HTTP call to Python every 10 seconds; with many alerts, cache the indicators instead.
- 🐞 B17.

### 5.11 Login, users and broker connection

```mermaid
flowchart TD
    subgraph Login["App login (P1 + P4)"]
      LP["/login page"] --> EP["Email + password<br/>POST /api/auth/login or /register"]
      LP --> GB["Continue with Google<br/>(Google's button, needs GOOGLE_CLIENT_ID)"]
      GB --> GV["POST /api/auth/google<br/>api checks Google's signature, issuer,<br/>audience = our client ID, verified email"]
      EP --> CK["Login cookie et_session<br/>(httpOnly, SameSite=Lax, 7 days)"]
      GV --> CK
      CK --> F["JwtAuthFilter on every request"]
      F --> U["CurrentUserService → user id<br/>watchlist/alerts scoped to it"]
      F -. "no cookie" .-> X["401 → web app opens /login"]
    end
    subgraph Groww["Groww session (one account from .env for now; per user in P2)"]
      ENV[".env: GROWW_AUTH_MODE + key/secret/token"] --> TP["GrowwTokenProvider"]
      TP --> C["Log in once → token until 6:00 AM IST<br/>failed? keep the error, no retries"]
      C --> RC["Dashboard: Reconnect button<br/>POST /api/broker/reconnect"]
    end
```

| Piece | Code |
|---|---|
| Login endpoints + cookie | [AuthController.java](../apps/api/src/main/java/com/easetrading/api/user/AuthController.java) |
| Sign up / log in / lock after 5 wrong passwords / Google accounts | [AuthService.java](../apps/api/src/main/java/com/easetrading/api/user/AuthService.java) |
| Google token check | [GoogleTokenVerifier.java](../apps/api/src/main/java/com/easetrading/api/user/GoogleTokenVerifier.java) |
| Cookie → user on every request | [JwtAuthFilter.java](../apps/api/src/main/java/com/easetrading/api/security/JwtAuthFilter.java), [CurrentUserService.java](../apps/api/src/main/java/com/easetrading/api/common/CurrentUserService.java) |
| Only `/api/auth/**` and `/api/health` are open | [SecurityConfig.java](../apps/api/src/main/java/com/easetrading/api/config/SecurityConfig.java) |
| Login page | [login/page.tsx](../apps/web/app/login/page.tsx) |
| Groww login: once, then Reconnect | [GrowwTokenProvider.java](../apps/api/src/main/java/com/easetrading/api/broker/groww/GrowwTokenProvider.java) |

**Each user's Groww account (P2):**

```mermaid
flowchart LR
    S["Settings page<br/>API key + secret"] --> L["PUT /api/broker/account"]
    L --> E["CredentialCipher<br/>AES-256-GCM (CREDENTIAL_AES_KEY)"]
    E --> T[("broker_account<br/>user_id · encrypted key · encrypted secret · …last4")]
    T --> AS["AccountService<br/>one GrowwSession per user (in memory)"]
    AS --> H["holdings · funds · positions<br/>with THAT user's login"]
    M[".env GROWW_* account"] --> MD["GrowwAdapter: prices, quotes, candles<br/>(shared by everyone)"]
```

| Piece | Code |
|---|---|
| Link / unlink / status / reconnect per user | [AccountService.java](../apps/api/src/main/java/com/easetrading/api/account/AccountService.java), [BrokerController.java](../apps/api/src/main/java/com/easetrading/api/broker/BrokerController.java) |
| Encryption of saved keys | [CredentialCipher.java](../apps/api/src/main/java/com/easetrading/api/account/CredentialCipher.java) |
| Table | [BrokerAccount.java](../apps/api/src/main/java/com/easetrading/api/account/BrokerAccount.java) |
| One Groww login per credentials | [GrowwSession.java](../apps/api/src/main/java/com/easetrading/api/broker/groww/GrowwSession.java), account calls in [GrowwAccountClient.java](../apps/api/src/main/java/com/easetrading/api/broker/groww/GrowwAccountClient.java) |
| Settings page | [settings/page.tsx](../apps/web/app/settings/page.tsx) |

⚠ The MCP server calls the api without logging in, so its tools now get 401. It needs its own access token (later).

## 6. Issues found

Severity: 🔴 must fix before using live money or a public URL · 🟠 breaks a feature · 🟡 wrong or odd result · ⚪ minor.
When fixed, change the Status to ✅ and add the commit.

| ID | Sev | Area | Problem (plain words) | Where | Status |
|---|---|---|---|---|---|
| B1 | 🟠 | AI | The Agent SDK call never attaches the MCP server (no `mcp_servers` option). The allowed tool names are also in the wrong format: the SDK expects `mcp__<server>__<tool>`. Claude gets no tools. | [claude_runner.py:50](../apps/analysis/strategies/claude_runner.py#L50) | Open |
| B2 | 🟠 | AI | The reply-reading loop looks for a plain-text `text`/`content` field. The SDK sends content as a list of blocks, and the final text lives in `ResultMessage.result`. So the collected text is always empty and it always falls back. *(Based on the SDK's message types; confirm with one live run.)* | [claude_runner.py:60](../apps/analysis/strategies/claude_runner.py#L60) | Open |
| B3 | 🟠 | MCP | `run_screener` builds its stock list from `/api/instruments/search?q=`. The api returns an **empty list** for a blank search, so the screen covers 0 stocks. Use `POST /api/screener/run` instead. | [mcp_server.py:75](../apps/analysis/mcp_server.py#L75), [InstrumentController.java:26](../apps/api/src/main/java/com/easetrading/api/instrument/InstrumentController.java#L26) | Open |
| B4 | 🟠 | MCP | No tool turns a stock name into its token, yet most tools need the token. | [mcp_server.py](../apps/analysis/mcp_server.py) | Open |
| B5 | 🟠 | MCP | The MCP server isn't registered in Claude Desktop or Claude Code, has no run guide, and its packages (`mcp`, `httpx`) aren't in the Docker image. | — | Open |
| B6 | 🔴 | Security | `/api/orders/**`, `/api/portfolio/**` and `/api/alerts/**` are open to everyone (`permitAll`) and fall back to the dev user. On the public Render URL, anyone could create **and confirm** orders, which means real money if `TRADING_MODE=live`. CORS also trusts every `*.vercel.app` site with credentials, and the WebSocket accepts any origin. | [SecurityConfig.java:52](../apps/api/src/main/java/com/easetrading/api/config/SecurityConfig.java#L52), [SecurityConfig.java:37](../apps/api/src/main/java/com/easetrading/api/config/SecurityConfig.java#L37), [WebSocketConfig.java:26](../apps/api/src/main/java/com/easetrading/api/config/WebSocketConfig.java#L26) | ✅ Fixed (P1) — every endpoint needs login; CORS kept strict |
| B7 | 🟠 | Prices | On a brand-new DB the default 3 stocks are subscribed *before* the stocks are seeded, so nothing streams until a restart. This hits the first Render deploy. | [MarketSubscription.java:31](../apps/api/src/main/java/com/easetrading/api/marketdata/MarketSubscription.java#L31), [SymbolMasterSeeder.java:29](../apps/api/src/main/java/com/easetrading/api/instrument/SymbolMasterSeeder.java#L29) | ✅ Fixed (G1–G3, uncommitted) |
| B8 | ⚪ | Chart (mock) | Fake history starts at a random ₹1000–3500 but live ticks start at fixed prices (e.g. RELIANCE ₹1420), so the last candle jumps with a huge wick. | [CandleService.java:82](../apps/api/src/main/java/com/easetrading/api/marketdata/CandleService.java#L82), [MockMarketFeed.java:53](../apps/api/src/main/java/com/easetrading/api/marketdata/MockMarketFeed.java#L53) | ✅ Fixed (G1–G3, uncommitted) |
| B9 | 🟠 | Candles | Once any candles exist for a stock, no newer candles are ever fetched. In live mode the chart and every indicator freeze on the first day's data. Asking for more days than the first fetch also returns less. | [CandleService.java:49](../apps/api/src/main/java/com/easetrading/api/marketdata/CandleService.java#L49) | ✅ Fixed (G1–G3, uncommitted) |
| B10 | 🟡 | Fundamentals (mock) | The fake-number seed is shifted only once, so every field sits at the same % of its range. A stock is "good at everything" or "bad at everything", which skews screener and verdict tests. | [providers.py:84](../apps/analysis/fundamentals/providers.py#L84) | Open |
| B11 | 🟡 | Fundamentals (auto) | Yahoo's `debtToEquity` is a **percentage** (45 means 0.45×). The rules treat it as a ratio (`< 1`, `> 2`), so almost every real stock fails D/E and loses quality points. | [providers.py:55](../apps/analysis/fundamentals/providers.py#L55), [rules.py:32](../apps/analysis/screener/rules.py#L32), [verdict.py:87](../apps/analysis/strategies/verdict.py#L87) | Open |
| B12 | 🔴 | Live orders | Live orders stop at `SUBMITTED`; nothing checks Angel One for the fill. Positions and P&L never update, and the daily-loss check sees no losses. | [LiveTradeExecutor.java:42](../apps/api/src/main/java/com/easetrading/api/order/LiveTradeExecutor.java#L42) | Open — live orders blocked until G5 |
| B13 | 🟠 | Orders | Risk is checked only when the draft is made. A draft can be confirmed hours later at a very different price, and drafts never expire. | [OrderService.java:84](../apps/api/src/main/java/com/easetrading/api/order/OrderService.java#L84) | Open |
| B14 | 🟠 | Orders | A MARKET order with no live price gets price 0. The order value is then ₹0 and passes the max-value check, and a paper fill happens at ₹0. | [OrderService.java:68](../apps/api/src/main/java/com/easetrading/api/order/OrderService.java#L68), [PaperTradeExecutor.java:27](../apps/api/src/main/java/com/easetrading/api/order/PaperTradeExecutor.java#L27) | Open |
| B15 | 🟡 | Orders | SELL orders skip the concentration and daily-loss checks, and nothing checks you own the shares. | [RiskEngine.java:62](../apps/api/src/main/java/com/easetrading/api/order/RiskEngine.java#L62) | Open |
| B16 | 🟡 | Broker | Re-connecting keeps the *old* credentials (the `orElse` returns the existing row unchanged). Saved credentials are never used anyway, because login always reads `.env`. | [BrokerController.java:42](../apps/api/src/main/java/com/easetrading/api/broker/BrokerController.java#L42), [AngelOneClient.java:47](../apps/api/src/main/java/com/easetrading/api/broker/AngelOneClient.java#L47) | ✅ Obsolete — Angel One connect endpoint removed |
| B17 | ⚪ | Alerts | Deleting an alert doesn't check that it's yours. | [AlertService.java:63](../apps/api/src/main/java/com/easetrading/api/alert/AlertService.java#L63) | Open |
| B18 | 🟡 | Web | There's no login screen and no token is sent. The header always says "Paper trading", even in live mode. | [api.ts:15](../apps/web/lib/api.ts#L15), [Header.tsx:22](../apps/web/components/Header.tsx#L22) | 🟡 Header fixed; login screen still open |
| B19 | ⚪ | Web | Watchlist and order/alert stock pickers are hard-coded to 3 stocks. The search API exists but no screen uses it. | [page.tsx:17](../apps/web/app/page.tsx#L17), [orders/page.tsx:10](../apps/web/app/orders/page.tsx#L10), [alerts/page.tsx:8](../apps/web/app/alerts/page.tsx#L8) | ✅ Fixed (G1–G3, uncommitted) |
| B20 | ⚪ | DB | Candles are meant to live in a TimescaleDB hypertable, but nothing ever runs `create_hypertable`, so it's a plain table. Schema is managed by `ddl-auto: update` with no Flyway migrations. | [application.yml:21](../apps/api/src/main/resources/application.yml#L21) | ✅ Obsolete — candles are no longer stored (SQLite, in-memory cache) |
| B22 | 🟠 | Prices | `QuoteCache` used a plain Jackson mapper that can't write `Instant`, so every tick publish failed ("Failed to publish tick") — live prices likely never reached the browser, and market orders drafted with ₹0 (see B14). | [QuoteCache.java:25](../apps/api/src/main/java/com/easetrading/api/marketdata/QuoteCache.java#L25) | ✅ Fixed (G1–G3, uncommitted) |
| B23 | 🟡 | Prices | Redis `quote:{token}` isn't separated by data source, so demo prices (kept 24 h) showed as real after switching `BROKER_PROVIDER` from mock to groww. Cache was cleared by hand; needs a source-specific key. | [QuoteCache.java:34](../apps/api/src/main/java/com/easetrading/api/marketdata/QuoteCache.java#L34) | ✅ Fixed — prices live in memory and reset on restart; Redis removed |
| B24 | 🟠 | Portfolio | When no price is available (e.g. Groww 403 on the free plan), LTP falls back to the average cost, so P&L shows ₹0.00 — looks real but isn't. Should say "price unavailable". | [BrokerPortfolioService.java](../apps/api/src/main/java/com/easetrading/api/portfolio/BrokerPortfolioService.java) | ✅ Fixed — `priceAvailable` / `pricedHoldings`; UI shows "Price unavailable" and "—" |
| B25 | 🔴 | Groww login | After a failed login the api retried **every 30 s forever**. Overnight the token expired (6 AM) and the key wasn't approved, so it made ~120 attempts/hour and used up Groww's **150 logins/day** → `429 Rate limit has breached` for the whole account (new keys too). | [GrowwTokenProvider.java](../apps/api/src/main/java/com/easetrading/api/broker/groww/GrowwTokenProvider.java) | ✅ Fixed — backoff 30 s → 1 → 2 → 4 … max 30 min; ≥ 30 min after a 429 (≤ ~48 tries/day) |
| B26 | 🔴 | Database | With SQLite's single connection, one request held the connection while waiting for the dev-user lock and another held the lock while waiting for the connection → api froze (`HikariPool … Connection is not available`). | [CurrentUserService.java](../apps/api/src/main/java/com/easetrading/api/common/CurrentUserService.java), [application.yml](../apps/api/src/main/resources/application.yml) | ✅ Fixed — dev user created once at startup (no DB on each request); SQLite WAL + 5 s busy timeout + pool of 4. Verified 50 parallel requests → all 200 in ~1 s |
| B27 | 🔴 | api → Python | **Every call from the api to the Python service failed with 422**, so technical indicators never loaded and the verdict always errored. Two causes: Java's HTTP client asked to upgrade plain http to HTTP/2 (uvicorn refuses, the body was lost), and the client wrote timestamps as numbers, not ISO text. | [AnalysisClient.java](../apps/api/src/main/java/com/easetrading/api/analysis/AnalysisClient.java) | ✅ Fixed (uncommitted) — HTTP/1.1 + Spring Boot's JSON settings |
| B28 | 🟡 | Web (phone) | Closed ⓘ tooltips were only *invisible*, so they still took width and made pages wider than a phone screen (sideways scroll). | [InfoTip.tsx](../apps/web/components/InfoTip.tsx) | ✅ Fixed (uncommitted) — closed tips are `hidden` |
| B29 | 🟡 | Data | **All prices** (feed, quotes, dashboard, watchlist, portfolio values, charts, analysis) come from Yahoo's unofficial chart data by default. It may change or rate-limit without warning; 15m/30m only cover 60 days. | [YahooCandles.java](../apps/api/src/main/java/com/easetrading/api/marketdata/YahooCandles.java) | Open — goes away once the Groww paid plan gives candles |
| B21 | ⚪ | Config | Config smells: (fixed) `DB_URL` pointed at the docker host `postgres` — gone with SQLite; docker compose read `.env` from `infra/` (it lives at the repo root — now pass `--env-file ../.env`); and the Maven/npm Dockerfiles turn off TLS checks ([api Dockerfile:12](../apps/api/Dockerfile#L12), [web Dockerfile:9](../apps/web/Dockerfile#L9)). | — | Open |

---

## 7. What's left to build (roadmap)

> **Direction change (2026-11-24):** Angel One is being replaced by **Groww**, and the work order is now **basics first** (stock list, real portfolio, personal dashboard). Analysis, AI and MCP come after. The active plan is [GROWW_INTEGRATION_PLAN.md](GROWW_INTEGRATION_PLAN.md) (phases G0–G6). Phases A–D below still apply, but come after G3.

Ordered by what unlocks the main goal (Claude + MCP) first, then safety, then features from the HLD/LLD.

```mermaid
flowchart LR
    A["Phase A<br/>Claude ↔ MCP working"] --> B["Phase B<br/>Fix data bugs"]
    B --> C["Phase C<br/>Safety before live money"]
    C --> D["Phase D<br/>HLD/LLD features"]
```

### Phase A — Claude ↔ MCP working (the core goal)

| # | Task | Fixes |
|---|---|---|
| A1 | Add a `search_instruments(query)` tool | B4 |
| A2 | Point `run_screener` at `POST /api/screener/run` | B3 |
| A3 | Add an `analyze(token, strategy)` tool that returns the platform verdict | — |
| A4 | Make `get_fundamentals` go through the api (`/api/fundamentals/{token}`) so it uses the same mode and cache | — |
| A5 | Write the setup guide and register the server in Claude Desktop / Claude Code (`.mcp.json`), with a local venv holding `requirements-ai.txt` | B5 |
| A6 | **Decide:** keep the backend calling Claude (Agent SDK, fix B1/B2), **or** make Claude Desktop/Code the place where analysis happens (MCP only, simpler). | B1, B2 |

### Phase B — Fix data bugs

B7 (startup order), B9 (refresh candles), B14 (₹0 market orders), B10, B11, B8.

### Phase C — Safety before live money or a public URL

| # | Task | Fixes |
|---|---|---|
| C1 | Require a login on orders/portfolio/alerts; remove the dev-user fallback outside local dev | B6 |
| C2 | Login screen; send the JWT from the web app; show the real trading mode in the header | B18 |
| C3 | Give the MCP server a service token with a "can draft, can't confirm" role | B6 |
| C4 | Re-run risk at confirm time; expire drafts (e.g. after 2 minutes); add an idempotency key | B13 |
| C5 | Holdings check on SELL | B15 |
| C6 | Poll Angel One order status → FILLED/REJECTED → update positions | B12 |
| C7 | Tighten CORS and WebSocket origins | B6 |

### Trading-analysis methods (one at a time — [FIBONACCI_ANALYSIS_PLAN.md](FIBONACCI_ANALYSIS_PLAN.md))

- [x] F0 Python env (`uv`, 3.12) + real intraday candles (Yahoo) — 2026-11-29
- [x] F1 Fibonacci engine (swings, levels, zones, confirmation, verdict, plan, text) + tests
- [ ] F2 Backtest the rules on 41 stocks × 15m/30m/1h
- [x] F3 Fibonacci Analysis UI (snapshot chart, draggable lines, verdict, phone layout)
- [ ] F4 Paper trades + signal log + Fibonacci scorecard (on hold)
- [ ] F5 Harmonic patterns (ABCD, Gartley, Bat, Butterfly, Crab)
- [x] FVG research on NSE data ([FVG_RESEARCH.md](FVG_RESEARCH.md)) — no edge over random zones
- [x] FVG Analysis tab: map of FVG / inverse FVG / order block / CISD, 15m–daily, measured numbers shown
- [ ] FVG + Fibonacci combination (test first)

### Phase D — Features from the HLD/LLD not built yet

- [x] User watchlists (`watchlist_item` table, UI, search box) — B19 (G2)
- [x] Daily symbol-master sync from Groww (NSE equities) (G2)
- [ ] Real tick-by-tick prices (Groww Python-SDK streaming bridge, G6)
- [ ] NSE/BSE shareholding fetch (real FII/DII/promoter %), plus promoter pledge %
- [ ] Email / push notifications; more alert types (MACD cross, signal)
- [ ] SL / SL-M order types, INTRADAY product, modify order
- [x] Real holdings/positions from Groww (G3, read-only)
- [ ] In-memory caches for indicators and verdicts (no Redis needed)
- [ ] Multi-timeframe trend (daily/weekly/monthly) in the verdict
- [ ] Per-user broker credentials (today: one account from `.env`)
- [ ] Flyway migrations for the SQLite schema (when the schema settles)
- [ ] Separate `apps/mcp-server` and shared types package (per LLD)
- [ ] Run and add to the test suites (MCP tools, OrderService, CandleService)

---

## 8. Reference

### 8.1 Where data lives

**SQLite file** (`DB_PATH`, default `apps/api/easetrading.db`, git-ignored) — only what the app itself owns:

| Table | Holds | Entity |
|---|---|---|
| `users` | email, BCrypt hash, role | [User.java](../apps/api/src/main/java/com/easetrading/api/user/User.java) |
| `watchlist_item` | my watchlist (user, token, order) | [WatchlistItem.java](../apps/api/src/main/java/com/easetrading/api/watchlist/WatchlistItem.java) |
| `alert` | price/RSI alerts | [Alert.java](../apps/api/src/main/java/com/easetrading/api/alert/Alert.java) |
| `orders` | paper orders + risk report | [Order.java](../apps/api/src/main/java/com/easetrading/api/order/Order.java) |
| `position` | paper holdings (qty, avg price) | [Position.java](../apps/api/src/main/java/com/easetrading/api/position/Position.java) |
| `analysis_report` | every verdict shown | [AnalysisReport.java](../apps/api/src/main/java/com/easetrading/api/analysis/AnalysisReport.java) |
| `audit_log` | ORDER_DRAFTED / CONFIRMED / CANCELLED, ALERT_TRIGGERED | [AuditLog.java](../apps/api/src/main/java/com/easetrading/api/audit/AuditLog.java) |

**In memory** (rebuilt automatically, nothing to back up):

| What | Refreshed | Code |
|---|---|---|
| Stock list (≈4,300 NSE equities) | startup + weekdays 8:30 AM IST | [InstrumentStore.java](../apps/api/src/main/java/com/easetrading/api/instrument/InstrumentStore.java) |
| Latest price per stock | every tick | [QuoteCache.java](../apps/api/src/main/java/com/easetrading/api/marketdata/QuoteCache.java) |
| Candles | 15 min (daily) / 1 min (intraday), max 300 series | [CandleService.java](../apps/api/src/main/java/com/easetrading/api/marketdata/CandleService.java) |
| Fundamentals | once per stock per day | [FundamentalService.java](../apps/api/src/main/java/com/easetrading/api/fundamental/FundamentalService.java) |

**At the broker (Groww), fetched live:** holdings, positions, funds, profile, prices, history.

### 8.2 Config switches (all default to safe)

| Env var | Default | Effect |
|---|---|---|
| `BROKER_PROVIDER` | `mock` | `groww` = your real Groww account (read-only) |
| `MARKET_DATA_PROVIDER` | `yahoo` | Where **prices** come from: `yahoo` = real NSE prices from Yahoo Finance for the whole app (`YahooMarketAdapter` + `YahooMarketFeed`); `broker` = the broker's own (mock = made up, groww = paid plan) |
| `GROWW_AUTH_MODE` | `approval` | `approval` (key + secret) · `totp` · `token` |
| `GROWW_API_KEY` / `GROWW_API_SECRET` / `GROWW_TOTP_SECRET` / `GROWW_ACCESS_TOKEN` | empty | Only in `.env`; single-quote values |
| `DB_PATH` | `easetrading.db` | Where the SQLite file lives (Docker: `/app/data/easetrading.db`) |
| `FUNDAMENTALS_MODE` | `mock` | `auto` = Yahoo + mock backfill |
| `TRADING_MODE` | `paper` | `live` = **blocked** until G5 |
| `RISK_MAX_ORDER_VALUE` / `_POSITION_PCT` / `_DAILY_LOSS_LIMIT` / `_PRICE_BAND_PCT` | 100000 / 25 / 25000 / 10 | Risk engine limits |
| `JWT_SECRET`, `CREDENTIAL_AES_KEY` | dev values / blank | Blank AES key → a new random key on every start |
| `ANALYSIS_SERVICE_URL` | `http://localhost:8000` | Where the api finds Python |
| `API_BASE_URL` (MCP) | `http://api:8080` | Where the MCP server finds the api. Use `http://localhost:8080` when Claude runs it on your Mac. |
| `ANTHROPIC_API_KEY` | unset | Keep unset (otherwise billing moves to the paid API) |

### 8.3 All endpoints

**api (`:8080`)** — 🔓 = no login needed today

| Method | Path | 🔓 | Purpose |
|---|---|---|---|
| GET | `/api/health` | 🔓 | Liveness |
| POST | `/api/auth/register`, `/api/auth/login` | 🔓 | Get a JWT |
| GET | `/api/instruments/search?q=` | 🔓 | Stock search (blank `q` → empty) |
| GET | `/api/quotes/{token}` | 🔓 | Latest price |
| GET | `/api/candles/{token}?interval&days&real` | 🔓 | History (`real=true`: Groww if it answers, else Yahoo) |
| GET | `/api/indicators/{token}` | 🔓 | Indicator bundle |
| GET | `/api/fundamentals/{token}` | 🔓 | Fundamentals |
| POST | `/api/screener/run` | 🔓 | Screen |
| POST | `/api/analysis/{token}` | 🔓 | Verdict |
| POST | `/api/methods/fibonacci/{token}` | | Fibonacci Analysis `{timeframe, snapshotId?, anchors?}` |
| POST | `/api/methods/fvg/{token}` | | FVG Analysis `{timeframe: 15m/30m/1h/1d}` |
| GET/POST | `/api/orders` | 🔓 | List / create draft |
| POST | `/api/orders/{id}/confirm`, `/cancel` | 🔓 | Confirm / cancel |
| GET | `/api/portfolio` | 🔓 | **Real** holdings (Groww) + live P&L + risk |
| GET/POST/DELETE | `/api/alerts[/{id}]` | 🔓 | Alerts |
| GET | `/api/broker/status`, `/profile`, `/funds` | 🔓 | Broker account (read-only) |
| GET | `/api/dashboard`, `/api/dashboard/mode` | 🔓 | Home screen / header badge |
| GET | `/api/market/overview` | | Indices, Nifty 50 movers, breadth |
| GET | `/api/news/{token}` | | Latest headlines for a stock (major outlets) |
| GET | `/api/fno/underlyings`, `/api/fno/expiries?underlying=`, `/api/fno/chain?underlying=&expiry=` | | Option chain + summary |
| GET | `/api/instruments/{token}` | 🔓 | Stock + live quote |
| GET/POST/DELETE | `/api/watchlist[/{token}]` | 🔓 | My watchlist |
| GET | `/api/portfolio/positions`, `/api/portfolio/paper` | 🔓 | Broker positions / paper holdings |
| WS | `/api/stream` | 🔓 | Live ticks |

**analysis (`:8000`):** `GET /health` · `POST /indicators` · `GET /fundamentals/{symbol}` · `POST /screen` · `GET /strategies` · `POST /analyze` · `POST /methods/fibonacci` · `POST /methods/fvg`

---

## 9. Changelog

Add one row per change, newest first.

| Date | Commit | Change | Sections touched |
|---|---|---|---|
| 2026-11-29 | uncommitted | **Real Yahoo prices everywhere.** New setting `MARKET_DATA_PROVIDER` (default `yahoo`) separates prices from the broker account. `YahooMarketAdapter` (@Primary `BrokerAdapter`) serves ltp / day OHLC / quote / candles from Yahoo (batch "spark" calls, 20 stocks each, 10-s reuse), and `YahooMarketFeed` pushes real ticks every 15 s in market hours (5 min when closed; newly added stocks priced at once). Mock and Groww feeds now run only with `MARKET_DATA_PROVIDER=broker`. Full NSE list (4,348) loads in demo mode too (starter list first). Header badge: "Real prices · Yahoo · demo account"; dashboard banner explains prices are real and the account is a sample. Stock page uses live ticks when they share the quote's source (`liveTicks`). F&O: real index price, option chain modelled around it and labelled (`modelled`). Demo holdings' buy prices moved near real prices (old demo-era prices would show fake 30–45% losses). Fixed on the way: the overview kept an empty day-OHLC answer for 60 s after start-up (no day change, no movers). Checked in the browser: dashboard, live market, F&O, watchlist, portfolio, stock search (Tata Steel). Tests: api 45. | §2, §5.1, §6, §8.2 |
| 2026-11-29 | uncommitted | **Real prices on the stock page** (no more demo numbers there). Quote + key stats (open/high/low/prev close/volume/52-week) from `MethodCandles.quote()` = Groww if it answers, else Yahoo (new `YahooCandles.quote`, 1-min cache; falls back to demo only if Yahoo is unreachable, labelled "Demo"). Main chart (`?real=true`, 400 days, so the SMA-200 line now draws), Technical indicators (400 days, `source` in the title) and the Strategy verdict now use real daily candles. With Yahoo prices the page ignores demo live ticks and refreshes the quote every minute; a line under the price names the source. Dashboard, watchlist and portfolio prices are unchanged (still the demo feed). Checked SBIN: ₹1,123.90, SMA 50 1,007.0, SMA 200 1,042.9 match a hand calculation. Tests: api 44. | §2, §5.3, §6, §8.3 |
| 2026-11-29 | uncommitted | **Fibonacci chart full width**, same as FVG: chart uses the full width (420 / 520 / 600 px tall on phone / tablet / desktop); results below it: verdict + where price is in one row, plan + checks side by side underneath. Dragging the swing still re-runs the analysis. | §5.6b |
| 2026-11-29 | uncommitted | **FVG chart full width.** The FVG Analysis chart now uses the full width (420 px tall on phones, 520 on tablets, 600 on desktop); the results moved under it: headline + nearest zones in one row, CISD · pressure · reliability side by side below. Zone labels that would overlap are hidden (the highlighted zone's label always shows; every zone is still listed below). | §5.6c |
| 2026-11-29 | uncommitted | **FVG Analysis.** New tab next to Fibonacci Analysis. Pick 15m / 30m / 1h / **Daily** → chart with the active **fair value gaps** (filled box), **inverse FVGs** (dashed box), **order blocks** (bar on the left) and the latest **CISD** (arrow + dotted line); green = bullish / possible support, red = bearish / possible resistance; each layer can be switched off. Side panel: where price is, a ladder with the nearest zone above / inside / below, latest CISD and the level to watch, recent pressure (bullish vs bearish gaps), and the **measured reliability** for that timeframe. "Show all zones" table, plain-English cards, honest note. No buy/sell plan (decision 1). Python `methods/fvg_analysis.py` + `POST /methods/fvg`; api `POST /api/methods/fvg/{token}`, new `MethodCandles` shared with Fibonacci. Also fixed: overlay drawings (FVG boxes, Fibonacci golden band) were hidden behind the chart canvas. Tests: Python 43, api 43; web `tsc` + build pass; checked bullish (SBIN 1h) and bearish (HDFCBANK 15m) cases and phone width in the browser. | §2, §5.6b, §5.6c, §7, §8.3 |
| 2026-11-29 | uncommitted | **FVG research** → [FVG_RESEARCH.md](FVG_RESEARCH.md): bullish/bearish FVG, inverse FVG, order block and CISD in plain words, plus our own test on NSE data (25 large caps + Nifty + Bank Nifty; 15m/30m/1h/daily; ~70,000 setups vs size-matched random zones, split-half check). Result: no edge over random zones on any timeframe; fill rates ~85% for both real and fake zones; costs eat ~0.45R per trade on 15m; daily is least bad. Scripts in `docs/research/fvg_study/`. No app code change. | §7 |
| 2026-11-29 | uncommitted | **Fibonacci chart fills its column.** On wide screens the chart now stretches to the height of the verdict column beside it (no empty block under the chart); minimum 380 px (460 px from tablet width) as before. | §5.6b |
| 2026-11-29 | uncommitted | **Fibonacci chart toolbar cleaned up.** One quiet line: "Lines found automatically · drag the handles to adjust" (or "Your lines · reset to auto"), an **Adjust lines** menu (move start / end to a candle, reset) and **Save image**. Legend cut to Swing · Golden zone · Targets · Stop. On the chart: no duplicate "Swing high/low" titles (the handles say Start / End with the price), 23.6% / 38.2% lines no longer add price-axis tags, targets labelled T2 / T3. | §5.6b |
| 2026-11-29 | uncommitted | **Fibonacci verdict panel made calmer.** One headline (direction as a small coloured dot, title from the status), a 3-dot progress line, a thin meter that marks only the golden zone, the plan as a plain list (entry, stop, targets with ×), checks as a short list with the reasons behind **Show why**. Thin dividers instead of boxes; failed checks shown grey, not red. | §5.6b |
| 2026-11-29 | uncommitted | **Fibonacci Analysis (F0, F1, F3).** New tab on the stock page (method tabs: *Fibonacci Analysis* / *Strategy verdict*). Pick 15m / 30m / 1h → frozen snapshot chart with the swing, Fibonacci levels, golden-zone band, extension targets, entry and stop; drag the swing handles or move them to a candle and the server re-runs on the same snapshot; Reset to auto; Save image. Verdict (Bullish/Bearish/Mixed/No trade + status), plan with R:R, 6-point checklist, plain-English explanation, reliability note. Python: `methods/swings.py` (ATR zigzag) + `methods/fibonacci_analysis.py` + `POST /methods/fibonacci`. api: `POST /api/methods/fibonacci/{token}`, `YahooCandles` (real intraday bars while Groww is blocked), in-memory snapshots. **Fixed B27** (every api→Python call 422'd: HTTP/2 upgrade + numeric timestamps — indicators now load) and **B28** (hidden tooltips widened phone pages). New B29 (Yahoo unofficial). Python env set up with `uv` (3.12). Tests: Python 34, api 43; web `tsc` + `next build` pass; checked in the browser on desktop and phone width. Paper trades on hold. | §2, §5.6b, §6, §7, §8.3 |
| 2026-11-28 | uncommitted | Removed `EaseTrading_HLD_v1.docx` and `EaseTrading_LLD_v1.docx` from the repo (kept locally, now in `.gitignore`). References to "the HLD/LLD" in §7 now point to those local documents. | §7 |
| 2026-11-28 | uncommitted | **Beginner book (PDF)** → [book/Reading_the_Market.pdf](book/Reading_the_Market.pdf) (106 pages): every method from TRADING_ANALYSIS_METHODS explained simply, with real NSE charts, "trust vs evidence" meters, and our own tests on 2007–2026 data (41 large caps + Nifty, NSE F&O files). Generator in `docs/book/src/` (stdlib Python + headless Chrome). Key findings: FVG, liquidity sweeps, Fibonacci, max pain, candle patterns, CPR showed no edge; trend rules halved drawdowns; volume spikes and momentum showed small real effects. No app code change. | §7 |
| 2026-11-28 | uncommitted | **Trading methods list** → [TRADING_ANALYSIS_METHODS.md](TRADING_ANALYSIS_METHODS.md): every common analysis method (price action, trend, momentum, volatility, volume/VWAP, Fibonacci, SMC/ICT incl. liquidity sweep and FVG, classic theories, F&O data, breadth, fundamentals, quant, risk) in plain words, tagged objective/subjective, evidence, and what the app already has. No code change. | §7 |
| 2026-11-28 | uncommitted | **Reference study** of the open-source Day Trader skill (MIT) → [REFERENCE_DAY_TRADER_SKILL.md](REFERENCE_DAY_TRADER_SKILL.md): its setups, Time Machine odds, exit-before-entry, sizing, 16-check risk gate, file-based skill design, and what to reuse for India. Repo read only, not installed. No code change. | §7 |
| 2026-11-28 | uncommitted | **Analysis research + system design** → [ANALYSIS_DESIGN.md](ANALYSIS_DESIGN.md). Positioning: evidence not opinions, public scorecard, portfolio-aware, guardrails, "why is it moving". Target architecture (api = system of record, Python = stateless engine, nightly jobs, signal log), data model, build order A0–A9, SEBI constraints. No code change. | §7 |
| 2026-11-28 | uncommitted | **Latest news on the stock page.** New `GET /api/news/{token}`: Google News RSS search for the cleaned company name (`"Reliance Industries" when:30d`), XML parsed with XXE off, kept only from 13 major business outlets, de-duplicated, newest first, max 12, cached 15 min per stock. New `StockNews` panel below AI analysis (source, "2 days ago", opens the article in a new tab, short caution note). Tests: api 40. Checked live on RELIANCE. | §2, §5.9b, §8.3 |
| 2026-11-28 | uncommitted | **Black theme.** Page pure black, neutral grey panels (no blue tint, no glow); accent is now white (white buttons, black text) instead of indigo; gains/losses `#22C55E` green / `#EF4444` red everywhere incl. candles and sparklines; logo is a white square with a black "E"; chart moving averages amber (50-day) + white (200-day), Fib lines grey. F&O keeps blue calls / orange puts (data colours, not gain/loss). **Mock feed fix:** demo prices drifted ~±10% an hour (SENSEX showed +11.8%); now small nudges with a pull back to base, so a demo day stays within ~±1–2%. | §2 |
| 2026-11-28 | uncommitted | **Dashboard redesign — 3 tabs in `app/dashboard/`.** Overview (greeting, market status, index cards with sparklines, portfolio hero, funds, Nifty 50 movers, explore links, watchlist), Live market (selectable index → live candle chart, breadth bar, gainers/losers), F&O (index + expiry pickers, PCR/max pain/support/resistance/ATM/days cards, OI-by-strike chart, option chain with ITM shading, live ATM, Greeks toggle, beginner explainer, SEBI risk note). ⓘ tips on every term. api: indices as `IDX` instruments, `/api/market/overview`, `/api/fno/*`, `BrokerAdapter.expiries/optionChain` (mock Black-Scholes; Groww wired, untested). `/` → `/dashboard`. Tests: api 37. Web `tsc` + `next build` pass; checked in the browser on mock. | §2, §5.9b, §8.3 |
| 2026-11-26 | uncommitted | **P2 — each user links their own Groww account.** New `broker_account` table (AES-GCM encrypted key + secret, `CREDENTIAL_AES_KEY`), Settings page (link / replace / remove / reconnect), per-user Groww session for holdings/funds/positions; market data stays shared via `.env`. Fixes: Groww 401 replies now readable (Java HttpClient instead of HttpURLConnection — wrong keys used to show "I/O error"); SQLite `transaction_mode=IMMEDIATE` (a concurrent write failed with SQLITE_BUSY_SNAPSHOT). Spring's unused generated-password user switched off. Tests: api 30, P2 end-to-end 9/9, 168/168 parallel writes. | §2, §5.11 |
| 2026-11-26 | uncommitted | **Simplified + login (P1 + P4).** Groww login: one try, then a **Reconnect** button (no automatic retries). Users table and tables restored as they were. **Paper trading removed** for now (orders, risk checks, paper portfolio, Orders page, MCP `prepare_order`). **Login added:** email + password and Google sign-in (`GOOGLE_CLIENT_ID`), httpOnly cookie, every endpoint needs login (B6 fixed), per-user data, 5-strike lock. Dev user removed. Tests: api 25, end-to-end 12/12. | §2, §5.11, §6 |
| 2026-11-25 | uncommitted | **Fixed B25 + B26.** Groww login now backs off (it had exhausted the 150/day login limit → 429). SQLite deadlock fixed (dev user cached at startup; WAL, busy timeout, pool 4). New Groww key/secret in `.env`; login still blocked by Groww's 429 until its limit resets. | §2, §6 |
| 2026-11-25 | uncommitted | **Phone access live via Tailscale Serve.** Mac + phone on one tailnet, MagicDNS + HTTPS on, `tailscale serve` routes `/` and `/api`. Fixed a 403 on saves/live prices through Tailscale by adding the Mac's exact ts.net origin to `CORS_ALLOWED_ORIGINS` in `.env` (other sites still get 403). | §2 |
| 2026-11-24 | uncommitted | **Phone access prep.** api binds to `127.0.0.1` (`SERVER_ADDRESS`; Docker uses `0.0.0.0`), web `npm start` binds to `127.0.0.1`. Web app picks the api address at runtime (`NEXT_PUBLIC_API_BASE_URL` → `:3000`→`:8080` → same origin), so one build works locally, through Tailscale Serve and on Vercel. Verified: not reachable from the Wi-Fi address; localhost works. | §2 |
| 2026-11-24 | uncommitted | **Simplified storage → SQLite.** Removed Postgres, Redis and Timescale. One SQLite file holds only app-owned data (users, watchlist, alerts, paper orders/positions, analysis history, audit log). Stock list, live prices, candles and fundamentals moved to in-memory caches; broker-credential table and AES service removed. No Docker needed to run. Verified: writes + restart persistence on SQLite, Groww mode works. B20 obsolete, B23 fixed. | §2, §3, §4, §5.1, §5.2, §5.4, §5.8, §5.10, §6, §7, §8 |
| 2026-11-24 | uncommitted | **UI pass.** New look across the app via theme tokens (navy surfaces, indigo accent, emerald/rose only for gains/losses, Inter font, sticky glass header with phone-scrollable nav). Portfolio page redesigned (summary, allocation bar, sortable holdings + phone cards, risk meter). Fixed B24 (no fake ₹0 P&L when prices are missing) on the api, Portfolio and Dashboard. | §2, §5.9, §6 |
| 2026-11-24 | uncommitted | **First real Groww run.** Working: login (approval mode), profile, funds, holdings, positions, 4,334-stock sync. Free plan blocks all market data (LTP, OHLC, quote, candles → 403). Logged B23, B24. No code change. | §2, §6 |
| 2026-11-24 | uncommitted | **Groww G1–G3.** Angel One removed. New broker layer (`BrokerAdapter`, Groww + mock), Groww auth/HTTP/rate-limit/mapper, instrument sync from Groww CSV, watchlists, real portfolio, dashboard/stocks/stock pages, live orders blocked. Fixed B7, B8, B9, B19, B22 (new), part of B18. Next.js → 14.2.35 (security patch). Ports bound to localhost. | §1, §2, §3, §4, §5.1, §5.2, §5.9, §5.9b, §5.11, §6, §7, §8 |
| 2026-11-24 | `1f8d7f1` | Decided to replace Angel One with Groww and build basics first. Added [GROWW_INTEGRATION_PLAN.md](GROWW_INTEGRATION_PLAN.md). No code changed yet. | §7 |
| 2026-11-24 | `1f8d7f1` | First full review; report created. 21 issues logged (B1–B21). | All |
