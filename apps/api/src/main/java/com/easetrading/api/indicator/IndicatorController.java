package com.easetrading.api.indicator;

import com.easetrading.api.analysis.AnalysisClient;
import com.easetrading.api.common.ApiException;
import com.easetrading.api.instrument.Instrument;
import com.easetrading.api.instrument.InstrumentStore;
import com.easetrading.api.method.MethodCandles;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;


/**
 * Technical indicators for one instrument, used to draw overlays (moving averages,
 * Bollinger, Fibonacci) on the chart and to feed the strategy layer later.
 *
 *   GET /api/indicators/{token}?interval=1d&days=250
 *
 * The backend gathers REAL candles (Groww if it answers, else Yahoo — never the demo
 * history) and delegates the math to the Python analysis service, so the formulas live
 * in exactly one place. The answer carries "source" so the page can label it.
 */
@RestController
@RequestMapping("/api/indicators")
public class IndicatorController {

    private final InstrumentStore instruments;
    private final MethodCandles candles;
    private final AnalysisClient analysis;

    public IndicatorController(InstrumentStore instruments, MethodCandles candles, AnalysisClient analysis) {
        this.instruments = instruments;
        this.candles = candles;
        this.analysis = analysis;
    }

    @GetMapping("/{token}")
    public JsonNode indicators(
            @PathVariable String token,
            @RequestParam(defaultValue = "1d") String interval,
            @RequestParam(defaultValue = "250") int days) {

        Instrument inst = instruments.get(token)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Unknown stock: " + token));
        MethodCandles.Loaded loaded = candles.load(inst, interval, days);
        JsonNode out = analysis.indicators(token, interval, loaded.bars());
        if (out instanceof ObjectNode o) o.put("source", loaded.source());
        return out;
    }
}
