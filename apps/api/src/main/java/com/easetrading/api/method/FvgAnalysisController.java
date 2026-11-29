package com.easetrading.api.method;

import com.fasterxml.jackson.databind.JsonNode;
import org.springframework.web.bind.annotation.*;

/**
 * FVG Analysis — a map of fair value gaps, inverse FVGs, order blocks and CISD.
 *
 *   POST /api/methods/fvg/{token}   body: { "timeframe": "15m" | "30m" | "1h" | "1d" }
 */
@RestController
@RequestMapping("/api/methods/fvg")
public class FvgAnalysisController {

    private final FvgAnalysisService service;

    public FvgAnalysisController(FvgAnalysisService service) {
        this.service = service;
    }

    public record FvgRequest(String timeframe) {}

    @PostMapping("/{token}")
    public JsonNode analyze(@PathVariable String token, @RequestBody(required = false) FvgRequest body) {
        return service.analyze(token, body != null && body.timeframe() != null ? body.timeframe() : "1h");
    }
}
