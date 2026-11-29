package com.easetrading.api.marketdata;

import com.easetrading.api.common.ApiException;
import com.easetrading.api.instrument.InstrumentStore;
import com.easetrading.api.method.MethodCandles;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;

/**
 * Historical candles + latest quote for charts.
 *   GET /api/candles/{token}?interval=1d&days=180
 *   GET /api/candles/{token}?interval=1d&days=400&real=true   (stock page: real candles —
 *        Groww if it answers, else Yahoo; never the demo history)
 *   GET /api/quotes/{token}                      (latest cached price)
 */
@RestController
@RequestMapping("/api")
public class CandleController {

    private final CandleService candleService;
    private final QuoteCache quoteCache;
    private final InstrumentStore instruments;
    private final MethodCandles market;

    public CandleController(CandleService candleService, QuoteCache quoteCache, InstrumentStore instruments,
                            MethodCandles market) {
        this.candleService = candleService;
        this.quoteCache = quoteCache;
        this.instruments = instruments;
        this.market = market;
    }

    @GetMapping("/candles/{token}")
    public List<CandleDto> candles(
            @PathVariable String token,
            @RequestParam(defaultValue = "1d") String interval,
            @RequestParam(defaultValue = "180") int days,
            @RequestParam(defaultValue = "false") boolean real) {

        if (real) {
            var inst = instruments.get(token)
                    .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Unknown instrument: " + token));
            return market.load(inst, interval, days).bars();
        }

        Instant to = Instant.now();
        Instant from = to.minus(days, ChronoUnit.DAYS);
        return candleService.getCandles(token, interval, from, to);
    }

    /** Returns the latest live price as raw JSON ({token, ltp, ts}) or 204 if none yet. */
    @GetMapping("/quotes/{token}")
    public String quote(@PathVariable String token) {
        String latest = quoteCache.latest(token);
        return latest != null ? latest : "{}";
    }
}
