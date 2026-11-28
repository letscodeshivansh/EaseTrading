package com.easetrading.api.method;

import com.easetrading.api.analysis.AnalysisClient;
import com.easetrading.api.common.ApiException;
import com.easetrading.api.config.AppProperties;
import com.easetrading.api.instrument.Instrument;
import com.easetrading.api.instrument.InstrumentStore;
import com.easetrading.api.marketdata.CandleDto;
import com.easetrading.api.marketdata.CandleService;
import com.easetrading.api.marketdata.YahooCandles;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Fibonacci Analysis for one stock on one timeframe (15m / 30m / 1h).
 *
 *  1. Load that timeframe's candles + a higher timeframe for the trend check
 *     (15m -> 1h, 30m and 1h -> daily). Broker first when it is Groww; Yahoo when the
 *     broker can't give candles (free plan / mock mode).
 *  2. Send them to the Python service (POST /methods/fibonacci), which does all the maths.
 *  3. Keep the candles as a SNAPSHOT (in memory, 3 hours). When the user drags the swing
 *     lines, the re-analysis uses exactly the same candles, so the chart stays frozen
 *     at the moment "Run Fibonacci Analysis" was pressed.
 *
 * The answer = the Python analysis + snapshotId + source + the snapshot candles.
 */
@Service
public class FibonacciAnalysisService {

    public static final Set<String> TIMEFRAMES = Set.of("15m", "30m", "1h");

    private static final int MAX_SNAPSHOTS = 200;
    private static final Duration SNAPSHOT_TTL = Duration.ofHours(3);

    record Series(String interval, int days) {}
    record Snapshot(String token, String timeframe, List<CandleDto> candles, String higherTimeframe,
                    List<CandleDto> higher, String source, Instant createdAt) {}

    private final InstrumentStore instruments;
    private final CandleService candleService;
    private final YahooCandles yahoo;
    private final AnalysisClient analysis;
    private final AppProperties props;
    private final ObjectMapper json = new ObjectMapper().findAndRegisterModules()
            .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);

    private final Map<String, Snapshot> snapshots = new LinkedHashMap<>(64, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Snapshot> eldest) {
            return size() > MAX_SNAPSHOTS;
        }
    };

    public FibonacciAnalysisService(InstrumentStore instruments, CandleService candleService, YahooCandles yahoo,
                                    AnalysisClient analysis, AppProperties props) {
        this.instruments = instruments;
        this.candleService = candleService;
        this.yahoo = yahoo;
        this.analysis = analysis;
        this.props = props;
    }

    /** How much history each timeframe needs, and which higher timeframe confirms the trend. */
    static Series main(String tf) {
        return switch (tf) {
            case "15m" -> new Series("15m", 28);   // ~20 trading days
            case "30m" -> new Series("30m", 56);   // ~40 trading days
            default -> new Series("1h", 120);      // ~85 trading days
        };
    }

    static Series higher(String tf) {
        return "15m".equals(tf) ? new Series("1h", 120) : new Series("1d", 365);
    }

    public JsonNode analyze(String token, String timeframe, Map<String, Object> anchors, String snapshotId) {
        if (!TIMEFRAMES.contains(timeframe)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Timeframe must be 15m, 30m or 1h");
        }
        Instrument inst = instruments.get(token)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Unknown stock: " + token));

        Snapshot snap = snapshotId == null ? null : find(snapshotId, token, timeframe);
        if (snap == null) {
            snap = load(inst, timeframe);
            snapshotId = UUID.randomUUID().toString();
            synchronized (snapshots) {
                snapshots.put(snapshotId, snap);
            }
        }

        JsonNode result = analysis.fibonacci(inst.getSymbol(), timeframe, snap.candles(),
                snap.higherTimeframe(), snap.higher(), anchors);
        ObjectNode out = result.isObject() ? (ObjectNode) result.deepCopy() : json.createObjectNode();
        out.put("snapshotId", snapshotId);
        out.put("symbol", inst.getSymbol());
        out.put("source", snap.source());
        out.put("snapshotAt", snap.createdAt().toString());
        out.set("candles", json.valueToTree(snap.candles()));
        return out;
    }

    private Snapshot find(String id, String token, String timeframe) {
        synchronized (snapshots) {
            Snapshot s = snapshots.get(id);
            if (s == null || !s.token().equals(token) || !s.timeframe().equals(timeframe)
                    || s.createdAt().plus(SNAPSHOT_TTL).isBefore(Instant.now())) return null;
            return s;
        }
    }

    private Snapshot load(Instrument inst, String timeframe) {
        Series m = main(timeframe), h = higher(timeframe);
        Loaded main = candles(inst, m);
        if (main.bars().isEmpty()) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "No " + timeframe + " candles available for "
                    + inst.getSymbol() + " right now.");
        }
        List<CandleDto> higherBars;
        try {
            higherBars = candles(inst, h).bars();
        } catch (ApiException e) {
            higherBars = List.of();   // the trend check is optional; the analysis still runs
        }
        return new Snapshot(inst.getToken(), timeframe, main.bars(), h.interval(), higherBars,
                main.source(), Instant.now());
    }

    record Loaded(List<CandleDto> bars, String source) {}

    /** Broker candles when the broker is Groww and answers; otherwise Yahoo. */
    private Loaded candles(Instrument inst, Series s) {
        if (props.getBroker().isGroww()) {
            Instant to = Instant.now();
            List<CandleDto> bars = candleService.getCandles(inst.getToken(), s.interval(),
                    to.minus(s.days(), ChronoUnit.DAYS), to);
            if (!bars.isEmpty()) return new Loaded(bars, "Groww");
        }
        try {
            return new Loaded(yahoo.candles(inst, s.interval(), s.days()), YahooCandles.SOURCE);
        } catch (RuntimeException e) {
            throw new ApiException(HttpStatus.BAD_GATEWAY,
                    "Couldn't load " + s.interval() + " candles for " + inst.getSymbol() + ": " + e.getMessage());
        }
    }
}
