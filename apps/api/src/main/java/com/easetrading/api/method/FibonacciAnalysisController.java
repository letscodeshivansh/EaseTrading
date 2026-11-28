package com.easetrading.api.method;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.web.bind.annotation.*;

import java.util.Map;

/**
 * Fibonacci Analysis — the first trading-analysis method.
 *
 *   POST /api/methods/fibonacci/{token}
 *   body: { "timeframe": "15m" | "30m" | "1h",
 *           "snapshotId": "…"   (optional: re-use the same frozen candles),
 *           "anchors": { "start": {"ts","price"}, "end": {"ts","price"} }  (optional: the user's own swing) }
 */
@RestController
@RequestMapping("/api/methods/fibonacci")
public class FibonacciAnalysisController {

    private final FibonacciAnalysisService service;

    public FibonacciAnalysisController(FibonacciAnalysisService service) {
        this.service = service;
    }

    public record FibRequest(String timeframe, String snapshotId, Map<String, Object> anchors) {}

    @PostMapping("/{token}")
    public JsonNode analyze(@PathVariable String token, @RequestBody(required = false) FibRequest body) {
        String tf = body != null && body.timeframe() != null ? body.timeframe() : "1h";
        return service.analyze(token, tf, body != null ? body.anchors() : null, body != null ? body.snapshotId() : null);
    }
}
