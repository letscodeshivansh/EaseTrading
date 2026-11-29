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
 * Real candles and quotes for the stock page and the analysis methods (Fibonacci, FVG, …):
 * Groww's when prices come from Groww (MARKET_DATA_PROVIDER=broker + Groww) and it answers;
 * otherwise Yahoo. Never the demo history. The answer says which source was used.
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

    /** Prices come from Groww only when MARKET_DATA_PROVIDER=broker and the broker is Groww. */
    private boolean growwPrices() {
        return !props.getMarketData().isYahoo() && props.getBroker().isGroww();
    }

    /** Demo prices are possible only when MARKET_DATA_PROVIDER=broker and the broker is mock. */
    private boolean demoPrices() {
        return !props.getMarketData().isYahoo() && !props.getBroker().isGroww();
    }

    /**
     * Do the live ticks on the WebSocket come from the same source as this quote?
     * (If not, a page must not mix them: e.g. demo ticks next to a Yahoo quote.)
     */
    public boolean ticksMatch(String source) {
        if (props.getMarketData().isYahoo()) return YahooCandles.SOURCE.equals(source);
        return props.getBroker().isGroww() ? "Groww".equals(source) : "Demo".equals(source);
    }

    /**
     * A real quote: Groww's when prices come from Groww and it answers, otherwise Yahoo.
     * Only in demo-price mode, if Yahoo can't be reached, the demo quote is returned ("Demo").
     */
    public Quote quote(Instrument inst) {
        if (growwPrices()) {
            try {
                return new Quote(broker.quote(inst), "Groww");
            } catch (RuntimeException ignored) {
                // free plan 403 etc. -> Yahoo below
            }
        }
        try {
            return new Quote(yahoo.quote(inst), YahooCandles.SOURCE);
        } catch (RuntimeException e) {
            if (!demoPrices()) throw e;
            return new Quote(broker.quote(inst), "Demo");
        }
    }

    public Loaded load(Instrument inst, String interval, int days) {
        if (growwPrices()) {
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
