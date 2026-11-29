package com.easetrading.api.analysis;

import com.easetrading.api.config.AppProperties;
import com.easetrading.api.marketdata.CandleDto;
import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.net.http.HttpClient;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * HTTP client to the Python analysis service. This is the ONLY class in the backend
 * that knows the analysis service's URL and request shapes — everything else calls
 * these typed methods. If the Python contract changes, we update it here only.
 */
@Component
public class AnalysisClient {

    private final RestClient http;

    /**
     * Uses Spring Boot's RestClient.Builder, so JSON is written with the app's settings
     * (timestamps as ISO text such as "2026-11-27T09:45:00Z", which Python expects).
     * HTTP/1.1 only: Java's default client asks to upgrade plain-http calls to HTTP/2,
     * which uvicorn refuses, and the request body is lost (422 "body missing").
     */
    public AnalysisClient(AppProperties props, RestClient.Builder builder) {
        HttpClient jdk = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1).build();
        this.http = builder
                .baseUrl(props.getAnalysis().getServiceUrl())
                .requestFactory(new JdkClientHttpRequestFactory(jdk))
                .build();
    }

    /** Compute technical indicators for one instrument from its candles. */
    public JsonNode indicators(String token, String interval, List<CandleDto> candles) {
        return http.post()
                .uri("/indicators")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("token", token, "interval", interval, "candles", candles))
                .retrieve()
                .body(JsonNode.class);
    }

    /** Fetch fundamentals for one symbol. */
    public JsonNode fundamentals(String symbol, String exchange) {
        return http.get()
                .uri(uri -> uri.path("/fundamentals/{symbol}").queryParam("exchange", exchange).build(symbol))
                .retrieve()
                .body(JsonNode.class);
    }

    /** Ask the analysis service for a grounded verdict (Claude or fallback). */
    public JsonNode analyze(String symbol, String strategy,
                            List<CandleDto> candles, Map<String, Object> fundamentals) {
        return http.post()
                .uri("/analyze")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "symbol", symbol,
                        "strategy", strategy,
                        "candles", candles,
                        "fundamentals", fundamentals))
                .retrieve()
                .body(JsonNode.class);
    }

    /** Fibonacci Analysis on one timeframe (anchors = the user's own swing, or null for auto). */
    public JsonNode fibonacci(String symbol, String timeframe, List<CandleDto> candles,
                              String higherTimeframe, List<CandleDto> higherCandles, Map<String, Object> anchors) {
        Map<String, Object> body = new HashMap<>();
        body.put("symbol", symbol);
        body.put("timeframe", timeframe);
        body.put("candles", candles);
        body.put("higherTimeframe", higherTimeframe);
        body.put("higherCandles", higherCandles);
        body.put("anchors", anchors);
        return http.post()
                .uri("/methods/fibonacci")
                .contentType(MediaType.APPLICATION_JSON)
                .body(body)
                .retrieve()
                .body(JsonNode.class);
    }

    /** FVG Analysis on one timeframe: a map of FVGs, inverse FVGs, order blocks and CISD. */
    public JsonNode fvg(String symbol, String timeframe, List<CandleDto> candles) {
        return http.post()
                .uri("/methods/fvg")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("symbol", symbol, "timeframe", timeframe, "candles", candles))
                .retrieve()
                .body(JsonNode.class);
    }

    /** Run the fundamental screen over a universe of instruments. */
    public JsonNode screen(List<Map<String, String>> universe, Object rules) {
        return http.post()
                .uri("/screen")
                .contentType(MediaType.APPLICATION_JSON)
                .body(rules == null
                        ? Map.of("universe", universe)
                        : Map.of("universe", universe, "rules", rules))
                .retrieve()
                .body(JsonNode.class);
    }
}
