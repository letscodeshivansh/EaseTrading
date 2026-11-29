package com.easetrading.api.method;

import com.easetrading.api.broker.BrokerAdapter;
import com.easetrading.api.broker.BrokerModels.BrokerQuote;
import com.easetrading.api.common.ApiException;
import com.easetrading.api.config.AppProperties;
import com.easetrading.api.instrument.Instrument;
import com.easetrading.api.marketdata.CandleDto;
import com.easetrading.api.marketdata.CandleService;
import com.easetrading.api.marketdata.YahooCandles;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;

/**
 * Candles for the trading-analysis methods (Fibonacci, FVG, …): the broker's when the
 * broker is Groww and it answers; otherwise Yahoo (free Groww plan = 403, mock = made-up
 * daily bars). The answer says which source was used, so the UI can label it.
 */
@Component
public class MethodCandles {

    public record Loaded(List<CandleDto> bars, String source) {}
    public record Quote(BrokerQuote quote, String source) {}

    private final CandleService candleService;
    private final YahooCandles yahoo;
    private final AppProperties props;
    private final BrokerAdapter broker;

    public MethodCandles(CandleService candleService, YahooCandles yahoo, AppProperties props, BrokerAdapter broker) {
        this.candleService = candleService;
        this.yahoo = yahoo;
        this.props = props;
        this.broker = broker;
    }

    /**
     * A real quote: the broker's when it is Groww and it answers, otherwise Yahoo.
     * In demo mode, if Yahoo can't be reached, the demo quote is returned and labelled "Demo".
     */
    public Quote quote(Instrument inst) {
        if (props.getBroker().isGroww()) {
            try {
                return new Quote(broker.quote(inst), "Groww");
            } catch (RuntimeException ignored) {
                // free plan 403 etc. -> Yahoo below
            }
        }
        try {
            return new Quote(yahoo.quote(inst), YahooCandles.SOURCE);
        } catch (RuntimeException e) {
            if (props.getBroker().isGroww()) throw e;
            return new Quote(broker.quote(inst), "Demo");
        }
    }

    public Loaded load(Instrument inst, String interval, int days) {
        if (props.getBroker().isGroww()) {
            Instant to = Instant.now();
            List<CandleDto> bars = candleService.getCandles(inst.getToken(), interval, to.minus(days, ChronoUnit.DAYS), to);
            if (!bars.isEmpty()) return new Loaded(bars, "Groww");
        }
        try {
            return new Loaded(yahoo.candles(inst, interval, days), YahooCandles.SOURCE);
        } catch (RuntimeException e) {
            throw new ApiException(HttpStatus.BAD_GATEWAY,
                    "Couldn't load " + interval + " candles for " + inst.getSymbol() + ": " + e.getMessage());
        }
    }
}
