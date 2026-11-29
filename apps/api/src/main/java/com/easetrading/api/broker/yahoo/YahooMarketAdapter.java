package com.easetrading.api.broker.yahoo;

import com.easetrading.api.broker.BrokerAdapter;
import com.easetrading.api.broker.BrokerModels.BrokerQuote;
import com.easetrading.api.broker.BrokerModels.DayOhlc;
import com.easetrading.api.broker.BrokerModels.OptionChainData;
import com.easetrading.api.broker.mock.MockOptions;
import com.easetrading.api.instrument.Indices;
import com.easetrading.api.instrument.Instrument;
import com.easetrading.api.marketdata.CandleDto;
import com.easetrading.api.marketdata.YahooCandles;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Primary;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * REAL market prices for the whole app from Yahoo Finance (MARKET_DATA_PROVIDER=yahoo,
 * the default): live ticks, quotes, dashboard, watchlist, portfolio values, charts.
 *
 * It replaces the broker only for PRICES. Your account (holdings, funds, positions)
 * still comes from the broker (demo, or your own Groww login) — see AccountService.
 *
 * Option chains: Yahoo has no NSE options, so the F&O screen shows a MODELLED chain
 * (Black-Scholes, see MockOptions) around the REAL index price. The UI labels it.
 */
@Component
@Primary
@ConditionalOnProperty(name = "easetrading.market-data.provider", havingValue = "yahoo", matchIfMissing = true)
public class YahooMarketAdapter implements BrokerAdapter {

    private static final ZoneId IST = ZoneId.of("Asia/Kolkata");

    private final YahooCandles yahoo;

    public YahooMarketAdapter(YahooCandles yahoo) {
        this.yahoo = yahoo;
        System.out.println("[Prices] Yahoo Finance — real NSE prices (can be a few minutes behind).");
    }

    @Override
    public String source() {
        return "YAHOO";
    }

    @Override
    public void reconnect() {
        // Nothing to log in to.
    }

    @Override
    public Map<String, Double> ltp(List<Instrument> instruments) {
        Map<String, Double> out = new HashMap<>();
        yahoo.prices(instruments).forEach((token, s) -> out.put(token, s.price()));
        return out;
    }

    @Override
    public Map<String, DayOhlc> ohlc(List<Instrument> instruments) {
        Map<String, DayOhlc> out = new HashMap<>();
        yahoo.prices(instruments).forEach((token, s) -> {
            double prev = s.prevClose() != null ? s.prevClose() : s.price();
            // The batch call has no day open; nothing in the app reads it (close = previous close).
            out.put(token, new DayOhlc(prev, s.high() != null ? s.high() : s.price(),
                    s.low() != null ? s.low() : s.price(), prev));
        });
        return out;
    }

    @Override
    public BrokerQuote quote(Instrument instrument) {
        return yahoo.quote(instrument);
    }

    @Override
    public List<CandleDto> candles(Instrument instrument, String interval, Instant from, Instant to) {
        int days = (int) Math.max(1, Duration.between(from, Instant.now()).toDays() + 1);
        return yahoo.candles(instrument, interval, days).stream()
                .filter(c -> !c.ts().isBefore(from) && !c.ts().isAfter(to))
                .toList();
    }

    @Override
    public List<LocalDate> expiries(Instrument underlying) {
        return Indices.get(underlying.getToken())
                .map(i -> MockOptions.expiries(i, LocalDate.now(IST)))
                .orElse(List.of());
    }

    @Override
    public OptionChainData optionChain(Instrument underlying, LocalDate expiry) {
        var idx = Indices.get(underlying.getToken())
                .orElseThrow(() -> new IllegalArgumentException("Options are available for indices only"));
        Double spot = ltp(List.of(underlying)).get(underlying.getToken());
        if (spot == null) throw new IllegalStateException("No price for " + underlying.getSymbol() + " right now");
        return MockOptions.chain(idx, spot, expiry, LocalDate.now(IST));
    }
}
