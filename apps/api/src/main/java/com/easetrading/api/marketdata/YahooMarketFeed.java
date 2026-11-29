package com.easetrading.api.marketdata;

import com.easetrading.api.instrument.Instrument;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * Live prices from Yahoo Finance (MARKET_DATA_PROVIDER=yahoo, the default).
 * Every 15 s in market hours (every 5 min otherwise; newly added stocks right away) it
 * fetches the latest price of every streamed stock — 20 per call — and pushes them as
 * ticks to the browsers, exactly like
 * the Groww and demo feeds do. Prices can be a few minutes behind the exchange.
 */
@Component
@ConditionalOnProperty(name = "easetrading.market-data.provider", havingValue = "yahoo", matchIfMissing = true)
public class YahooMarketFeed {

    private static final Duration OFF_HOURS_EVERY = Duration.ofMinutes(5);

    private final MarketSubscription subscription;
    private final QuoteCache quoteCache;
    private final YahooCandles yahoo;
    private Instant lastPollAt = Instant.EPOCH;
    private String lastError;

    public YahooMarketFeed(MarketSubscription subscription, QuoteCache quoteCache, YahooCandles yahoo) {
        this.subscription = subscription;
        this.quoteCache = quoteCache;
        this.yahoo = yahoo;
    }

    @Scheduled(fixedDelay = 15000, initialDelay = 3000)
    public void poll() {
        Instant now = Instant.now();
        List<Instrument> instruments = new ArrayList<>(subscription.all().values());
        boolean slow = !MarketHours.isOpen(now)
                && Duration.between(lastPollAt, now).compareTo(OFF_HOURS_EVERY) < 0;
        if (slow) {
            // Market closed and polled recently: only fetch stocks that have no price yet
            // (just added to a watchlist or opened), so they never wait 5 minutes for one.
            instruments.removeIf(i -> quoteCache.latestPrice(i.getToken()) > 0);
        }
        if (instruments.isEmpty()) return;
        if (!slow) lastPollAt = now;
        try {
            yahoo.prices(instruments).forEach((token, s) ->
                    quoteCache.publish(new Tick(token, s.price(), now)));
            lastError = null;
        } catch (Exception e) {
            if (!java.util.Objects.equals(e.getMessage(), lastError)) {
                System.err.println("[MarketFeed] Yahoo price poll failed: " + e.getMessage());
                lastError = e.getMessage();
            }
        }
    }
}
