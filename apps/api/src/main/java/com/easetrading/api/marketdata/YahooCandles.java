package com.easetrading.api.marketdata;

import com.easetrading.api.broker.BrokerModels.BrokerQuote;
import com.easetrading.api.common.TtlCache;
import com.easetrading.api.instrument.Instrument;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.stereotype.Component;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Real intraday candles from Yahoo Finance's public chart data, used by the analysis
 * methods while the broker can't give us candles (the free Groww plan returns 403,
 * and mock mode only makes up daily bars).
 *
 *   15m / 30m : at most the last 60 days    1h : last 2 years    1d : any range
 *
 * Unofficial source: answers are labelled "Yahoo" wherever they are shown. Only the
 * stock's ticker is sent, never anything about the user. Each series is cached 1 minute.
 */
@Component
public class YahooCandles {

    public static final String SOURCE = "Yahoo Finance";

    private static final String URL = "https://query1.finance.yahoo.com/v8/finance/chart/";
    private static final Map<String, String> INDEX_TICKERS = Map.of(
            "NIFTY", "^NSEI", "BANKNIFTY", "^NSEBANK", "FINNIFTY", "NIFTY_FIN_SERVICE.NS", "SENSEX", "^BSESN");

    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    private final ObjectMapper json = new ObjectMapper();
    private final Map<String, TtlCache<List<CandleDto>>> cache = new ConcurrentHashMap<>();
    private final Map<String, TtlCache<BrokerQuote>> quotes = new ConcurrentHashMap<>();

    /** Latest price snapshot from the batch ("spark") call. prevClose = yesterday's close. */
    public record Snap(double price, Double prevClose, Double high, Double low, Long volume, Instant time) {}

    private record Held(Snap snap, Instant at) {}

    private static final String SPARK = "https://query1.finance.yahoo.com/v7/finance/spark";
    private static final int BATCH = 20;                       // Yahoo's limit per call
    private static final Duration SNAP_TTL = Duration.ofSeconds(10);
    private final Map<String, Held> snaps = new ConcurrentHashMap<>();

    /**
     * Prices for many stocks at once (20 per call), keyed by token. Each price is reused
     * for 10 seconds, so several screens asking at once don't multiply the calls.
     * Stocks Yahoo doesn't know are simply missing from the answer.
     */
    public Map<String, Snap> prices(List<Instrument> instruments) {
        Map<String, Snap> out = new java.util.HashMap<>();
        List<Instrument> stale = new ArrayList<>();
        Instant now = Instant.now();
        for (Instrument i : instruments) {
            Held h = snaps.get(i.getToken());
            if (h != null && h.at().plus(SNAP_TTL).isAfter(now)) out.put(i.getToken(), h.snap());
            else stale.add(i);
        }
        for (int k = 0; k < stale.size(); k += BATCH) {
            List<Instrument> batch = stale.subList(k, Math.min(stale.size(), k + BATCH));
            Map<String, String> bySymbol = new java.util.HashMap<>();
            for (Instrument i : batch) bySymbol.put(ticker(i), i.getToken());
            String symbols = String.join(",", bySymbol.keySet().stream()
                    .map(t -> URLEncoder.encode(t, StandardCharsets.UTF_8)).toList());
            try {
                parseSpark(get(SPARK + "?symbols=" + symbols + "&range=1d&interval=1d")).forEach((sym, snap) -> {
                    String token = bySymbol.get(sym);
                    if (token == null) return;
                    out.put(token, snap);
                    snaps.put(token, new Held(snap, now));
                });
            } catch (RuntimeException e) {
                System.err.println("[Yahoo] price batch failed (" + batch.size() + " stocks): " + e.getMessage());
                // One failed batch shouldn't blank every price: keep the last known values.
                for (Instrument i : batch) {
                    Held h = snaps.get(i.getToken());
                    if (h != null) out.put(i.getToken(), h.snap());
                }
                if (out.isEmpty() && k + BATCH >= stale.size()) throw e;
            }
        }
        if (snaps.size() > 6000) snaps.clear();
        return out;
    }

    static Map<String, Snap> parseSpark(JsonNode root) {
        Map<String, Snap> out = new java.util.HashMap<>();
        for (JsonNode r : root.path("spark").path("result")) {
            JsonNode meta = r.path("response").path(0).path("meta");
            if (!meta.path("regularMarketPrice").isNumber()) continue;
            out.put(r.path("symbol").asText(), new Snap(
                    round(meta.path("regularMarketPrice").asDouble()),
                    num(meta.path("chartPreviousClose")),
                    num(meta.path("regularMarketDayHigh")),
                    num(meta.path("regularMarketDayLow")),
                    meta.path("regularMarketVolume").isNumber() ? meta.path("regularMarketVolume").asLong() : null,
                    meta.path("regularMarketTime").isNumber() ? Instant.ofEpochSecond(meta.path("regularMarketTime").asLong()) : null));
        }
        return out;
    }

    /**
     * Today's quote (price, day change, open/high/low, volume, 52-week range) from the
     * last 5 daily bars. Cached 1 minute. Yahoo's NSE prices can be a few minutes behind.
     */
    public BrokerQuote quote(Instrument inst) {
        if (quotes.size() > 500) quotes.clear();
        return quotes.computeIfAbsent(inst.getToken(), k -> new TtlCache<>(Duration.ofMinutes(1)))
                .get(() -> parseQuote(get(URL + URLEncoder.encode(ticker(inst), StandardCharsets.UTF_8)
                        + "?interval=1d&range=5d")));
    }

    static BrokerQuote parseQuote(JsonNode root) {
        JsonNode r = root.path("chart").path("result").path(0);
        JsonNode meta = r.path("meta");
        JsonNode q = r.path("indicators").path("quote").path(0);
        int n = r.path("timestamp").size();
        if (n == 0 || !meta.path("regularMarketPrice").isNumber()) {
            throw new IllegalStateException("Yahoo returned no price");
        }
        double price = meta.path("regularMarketPrice").asDouble();
        Double open = num(q.path("open").path(n - 1));
        Double prevClose = n >= 2 ? num(q.path("close").path(n - 2)) : num(meta.path("chartPreviousClose"));
        Double change = prevClose != null ? round(price - prevClose) : null;
        Double changePct = prevClose != null && prevClose != 0 ? round((price - prevClose) / prevClose * 100) : null;
        return new BrokerQuote(round(price), change, changePct, open,
                num(meta.path("regularMarketDayHigh")), num(meta.path("regularMarketDayLow")), prevClose,
                meta.path("regularMarketVolume").isNumber() ? meta.path("regularMarketVolume").asLong() : null,
                num(meta.path("fiftyTwoWeekHigh")), num(meta.path("fiftyTwoWeekLow")), null, null, null,
                meta.path("regularMarketTime").isNumber() ? Instant.ofEpochSecond(meta.path("regularMarketTime").asLong()) : null);
    }

    private static Double num(JsonNode n) {
        return n.isNumber() ? round(n.asDouble()) : null;
    }

    public List<CandleDto> candles(Instrument inst, String interval, int days) {
        String key = inst.getToken() + "|" + interval + "|" + days;
        if (cache.size() > 300) cache.clear();
        return cache.computeIfAbsent(key, k -> new TtlCache<>(Duration.ofMinutes(1)))
                .get(() -> fetch(inst, interval, days));
    }

    /** "RELIANCE" on NSE -> RELIANCE.NS; BSE -> .BO; indices have their own tickers. */
    public static String ticker(Instrument inst) {
        String idx = INDEX_TICKERS.get(inst.getToken().toUpperCase());
        if (idx != null) return idx;
        return inst.getTradingSymbol() + ("BSE".equalsIgnoreCase(inst.getExchange()) ? ".BO" : ".NS");
    }

    static String yahooInterval(String interval) {
        return switch (interval) {
            case "1m", "5m", "15m", "30m" -> interval;
            case "1h" -> "60m";
            case "1d" -> "1d";
            case "1w" -> "1wk";
            default -> throw new IllegalArgumentException("Unsupported interval for Yahoo: " + interval);
        };
    }

    /** Yahoo's limits: 1m covers 7 days, 5m/15m/30m 60 days, 1h 730 days. */
    static int cappedDays(String interval, int days) {
        return switch (interval) {
            case "1m" -> Math.min(days, 7);
            case "5m", "15m", "30m" -> Math.min(days, 59);
            case "1h" -> Math.min(days, 729);
            default -> days;
        };
    }

    private List<CandleDto> fetch(Instrument inst, String interval, int days) {
        String url = URL + URLEncoder.encode(ticker(inst), StandardCharsets.UTF_8)
                + "?interval=" + yahooInterval(interval) + "&range=" + cappedDays(interval, days) + "d";
        return parse(get(url), inst.getToken(), interval);
    }

    private JsonNode get(String url) {
        HttpRequest req = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(15))
                .header("User-Agent", "Mozilla/5.0 (EaseTrading chart reader)").GET().build();
        try {
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() != 200) throw new IllegalStateException("Yahoo returned HTTP " + res.statusCode());
            return json.readTree(res.body());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted while loading candles");
        } catch (java.io.IOException e) {
            throw new IllegalStateException("Couldn't reach Yahoo Finance: " + e.getMessage());
        }
    }

    static List<CandleDto> parse(JsonNode root, String token, String interval) {
        JsonNode r = root.path("chart").path("result").path(0);
        JsonNode ts = r.path("timestamp");
        JsonNode q = r.path("indicators").path("quote").path(0);
        List<CandleDto> out = new ArrayList<>();
        for (int i = 0; i < ts.size(); i++) {
            JsonNode o = q.path("open").path(i), h = q.path("high").path(i), l = q.path("low").path(i),
                    c = q.path("close").path(i), v = q.path("volume").path(i);
            if (!o.isNumber() || !h.isNumber() || !l.isNumber() || !c.isNumber()) continue; // gaps
            out.add(new CandleDto(token, interval, Instant.ofEpochSecond(ts.get(i).asLong()),
                    round(o.asDouble()), round(h.asDouble()), round(l.asDouble()), round(c.asDouble()),
                    v.isNumber() ? v.asLong() : 0));
        }
        return out;
    }

    private static double round(double v) { return Math.round(v * 100.0) / 100.0; }
}
