package com.easetrading.api.method;

import com.easetrading.api.analysis.AnalysisClient;
import com.easetrading.api.common.ApiException;
import com.easetrading.api.instrument.Instrument;
import com.easetrading.api.instrument.InstrumentStore;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.Set;

/**
 * FVG Analysis for one stock on one timeframe (15m / 30m / 1h / 1d): a map of active
 * fair value gaps, inverse FVGs, order blocks and the latest CISD, with the reliability
 * numbers we measured. No buy/sell plan (see docs/FVG_RESEARCH.md).
 *
 * Candles come from MethodCandles (Groww, else Yahoo); the maths is in Python
 * (POST /methods/fvg). The answer = the Python map + symbol, source and the candles drawn.
 */
@Service
public class FvgAnalysisService {

    public static final Set<String> TIMEFRAMES = Set.of("15m", "30m", "1h", "1d");

    private final InstrumentStore instruments;
    private final MethodCandles candles;
    private final AnalysisClient analysis;
    private final ObjectMapper json = new ObjectMapper().findAndRegisterModules()
            .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);

    public FvgAnalysisService(InstrumentStore instruments, MethodCandles candles, AnalysisClient analysis) {
        this.instruments = instruments;
        this.candles = candles;
        this.analysis = analysis;
    }

    /** History per timeframe: enough for zones to form and age, small enough to stay fast. */
    static int days(String tf) {
        return switch (tf) {
            case "15m" -> 28;    // ~20 trading days
            case "30m" -> 56;    // ~40 trading days
            case "1h" -> 120;    // ~85 trading days
            default -> 365;      // 1d: about a year
        };
    }

    public JsonNode analyze(String token, String timeframe) {
        if (!TIMEFRAMES.contains(timeframe)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Timeframe must be 15m, 30m, 1h or 1d");
        }
        Instrument inst = instruments.get(token)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Unknown stock: " + token));
        MethodCandles.Loaded loaded = candles.load(inst, timeframe, days(timeframe));
        if (loaded.bars().isEmpty()) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "No " + timeframe + " candles available for "
                    + inst.getSymbol() + " right now.");
        }
        JsonNode result = analysis.fvg(inst.getSymbol(), timeframe, loaded.bars());
        ObjectNode out = result.isObject() ? (ObjectNode) result.deepCopy() : json.createObjectNode();
        out.put("symbol", inst.getSymbol());
        out.put("source", loaded.source());
        out.put("snapshotAt", Instant.now().toString());
        out.set("candles", json.valueToTree(loaded.bars()));
        return out;
    }
}
