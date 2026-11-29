package com.easetrading.api.dashboard;

import com.easetrading.api.account.AccountService;
import com.easetrading.api.broker.BrokerAdapter;
import com.easetrading.api.config.AppProperties;
import com.easetrading.api.common.CurrentUserService;
import com.easetrading.api.broker.BrokerModels.BrokerFunds;
import com.easetrading.api.broker.BrokerModels.BrokerStatus;
import com.easetrading.api.portfolio.BrokerPortfolioService;
import com.easetrading.api.portfolio.BrokerPortfolioService.HoldingView;
import com.easetrading.api.portfolio.BrokerPortfolioService.Summary;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Comparator;
import java.util.List;
import java.util.Objects;

/**
 * Everything the home screen needs in ONE call:
 *   GET /api/dashboard
 *
 * Each part is loaded independently — if the broker is down, you still get the mode
 * and status (with the reason), instead of an error page.
 */
@RestController
public class DashboardController {

    private final BrokerAdapter broker;
    private final BrokerPortfolioService portfolio;
    private final AccountService accounts;
    private final CurrentUserService currentUser;
    private final AppProperties props;

    public DashboardController(BrokerAdapter broker, BrokerPortfolioService portfolio,
                               AccountService accounts, CurrentUserService currentUser, AppProperties props) {
        this.broker = broker;
        this.portfolio = portfolio;
        this.accounts = accounts;
        this.currentUser = currentUser;
        this.props = props;
    }

    private Mode currentMode() {
        return new Mode(props.getBroker().isGroww() ? "GROWW" : "MOCK", broker.source());
    }

    /** provider = the account's broker (MOCK | GROWW); prices = where prices come from (YAHOO | MOCK | GROWW). */
    public record Mode(String provider, String prices) {}

    public record Dashboard(Mode mode, BrokerStatus broker, BrokerFunds funds, Summary summary,
                            List<HoldingView> topGainers, List<HoldingView> topLosers,
                            List<String> errors) {}

    /** Cheap call for the header badge on every page: the account's broker and the price source. */
    @GetMapping("/api/dashboard/mode")
    public Mode mode() {
        return currentMode();
    }

    @GetMapping("/api/dashboard")
    public Dashboard dashboard() {
        List<String> errors = new java.util.ArrayList<>();
        Mode mode = currentMode();
        var userId = currentUser.currentUserId();
        BrokerStatus status = accounts.status(userId);

        BrokerFunds funds = null;
        Summary summary = null;
        List<HoldingView> gainers = List.of(), losers = List.of();

        if (status.connected()) {
            try {
                funds = accounts.funds(userId);
            } catch (Exception e) {
                errors.add("Funds: " + e.getMessage());
            }
            try {
                var view = portfolio.build();
                summary = view.summary();
                var withDay = view.holdings().stream().filter(h -> h.dayChangePct() != null).toList();
                gainers = withDay.stream()
                        .filter(h -> h.dayChangePct() > 0)
                        .sorted(Comparator.comparing(HoldingView::dayChangePct, Comparator.reverseOrder()))
                        .limit(3).toList();
                losers = withDay.stream()
                        .filter(h -> h.dayChangePct() < 0)
                        .sorted(Comparator.comparing(HoldingView::dayChangePct))
                        .limit(3).toList();
            } catch (Exception e) {
                errors.add("Portfolio: " + e.getMessage());
            }
        }

        return new Dashboard(mode, status, funds, summary, gainers, losers,
                errors.stream().filter(Objects::nonNull).toList());
    }
}
