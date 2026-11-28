package com.easetrading.api.marketdata;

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

    public List<CandleDto> candles(Instrument inst, String interval, int days) {
        String key = inst.getToken() + "|" + interval + "|" + days;
        if (cache.size() > 300) cache.clear();
        return cache.computeIfAbsent(key, k -> new TtlCache<>(Duration.ofMinutes(1)))
                .get(() -> fetch(inst, interval, days));
    }

    /** "RELIANCE" on NSE -> RELIANCE.NS; BSE -> .BO; indices have their own tickers. */
    static String ticker(Instrument inst) {
        String idx = INDEX_TICKERS.get(inst.getToken().toUpperCase());
        if (idx != null) return idx;
        return inst.getTradingSymbol() + ("BSE".equalsIgnoreCase(inst.getExchange()) ? ".BO" : ".NS");
    }

    static String yahooInterval(String interval) {
        return switch (interval) {
            case "15m", "30m" -> interval;
            case "1h" -> "60m";
            case "1d" -> "1d";
            default -> throw new IllegalArgumentException("Unsupported interval for Yahoo: " + interval);
        };
    }

    /** Yahoo's limits: 15m/30m only cover the last 60 days, 1h the last 730. */
    static int cappedDays(String interval, int days) {
        return switch (interval) {
            case "15m", "30m" -> Math.min(days, 59);
            case "1h" -> Math.min(days, 729);
            default -> days;
        };
    }

    private List<CandleDto> fetch(Instrument inst, String interval, int days) {
        String url = URL + URLEncoder.encode(ticker(inst), StandardCharsets.UTF_8)
                + "?interval=" + yahooInterval(interval) + "&range=" + cappedDays(interval, days) + "d";
        HttpRequest req = HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(15))
                .header("User-Agent", "Mozilla/5.0 (EaseTrading chart reader)").GET().build();
        try {
            HttpResponse<String> res = http.send(req, HttpResponse.BodyHandlers.ofString());
            if (res.statusCode() != 200) throw new IllegalStateException("Yahoo returned HTTP " + res.statusCode());
            return parse(json.readTree(res.body()), inst.getToken(), interval);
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
