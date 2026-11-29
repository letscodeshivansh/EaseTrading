package com.easetrading.api.marketdata;

import com.easetrading.api.instrument.Instrument;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class YahooCandlesTest {

    @Test
    void tickersForStocksAndIndices() {
        assertEquals("RELIANCE.NS", YahooCandles.ticker(new Instrument("2885", "RELIANCE", "Reliance", "NSE", "CASH")));
        assertEquals("RELIANCE.BO", YahooCandles.ticker(new Instrument("500325", "RELIANCE", "Reliance", "BSE", "CASH")));
        assertEquals("^NSEI", YahooCandles.ticker(new Instrument("NIFTY", "NIFTY", "Nifty 50", "NSE", "CASH")));
        assertEquals("^NSEBANK", YahooCandles.ticker(new Instrument("BANKNIFTY", "BANKNIFTY", "Nifty Bank", "NSE", "CASH")));
    }

    @Test
    void intervalsAndRangeLimits() {
        assertEquals("60m", YahooCandles.yahooInterval("1h"));
        assertEquals(59, YahooCandles.cappedDays("15m", 120));
        assertEquals(120, YahooCandles.cappedDays("1h", 120));
        assertThrows(IllegalArgumentException.class, () -> YahooCandles.yahooInterval("5m"));
    }

    @Test
    void quoteUsesTheLastTwoDailyBars() throws Exception {
        String body = """
                {"chart":{"result":[{"meta":{"regularMarketPrice":1123.9,"regularMarketDayHigh":1147.5,
                 "regularMarketDayLow":1123.05,"regularMarketVolume":7996060,"fiftyTwoWeekHigh":1234.7,
                 "fiftyTwoWeekLow":933.9,"regularMarketTime":1795773550},
                 "timestamp":[1795664700,1795751100],
                 "indicators":{"quote":[{"open":[1139.8,1133.0],"high":[1141,1147.5],"low":[1130,1123.05],
                 "close":[1136.65,1123.9],"volume":[1,2]}]}}]}}""";
        var q = YahooCandles.parseQuote(new ObjectMapper().readTree(body));
        assertEquals(1123.9, q.lastPrice());
        assertEquals(1136.65, q.close());          // previous close = the bar before today
        assertEquals(-12.75, q.dayChange());
        assertEquals(-1.12, q.dayChangePct());
        assertEquals(1133.0, q.open());
        assertEquals(1234.7, q.week52High());
        assertEquals(7996060L, q.volume());
    }

    @Test
    void parsesBarsAndSkipsGaps() throws Exception {
        String body = """
                {"chart":{"result":[{"timestamp":[1795750200,1795751100,1795752000],
                 "indicators":{"quote":[{"open":[100.0,null,102.0],"high":[101.5,null,103.0],
                 "low":[99.5,null,101.0],"close":[101.0,null,102.5],"volume":[1000,null,null]}]}}]}}""";
        List<CandleDto> bars = YahooCandles.parse(new ObjectMapper().readTree(body), "2885", "15m");
        assertEquals(2, bars.size());
        assertEquals(Instant.ofEpochSecond(1795750200L), bars.get(0).ts());
        assertEquals(101.0, bars.get(0).close());
        assertEquals(0, bars.get(1).volume());
    }
}
