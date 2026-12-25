package com.reelsscheduler.security;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import com.reelsscheduler.config.AppProperties;

/**
 * Sliding-window limiter for failed sign-in attempts, keyed separately by client IP and by
 * email, so neither a single address nor a single account can be brute-forced.
 *
 * <p>In-memory: correct for the single-instance deployment this service targets. A
 * multi-instance deployment would move this to a shared store (e.g. a DB table).
 */
@Component
public class LoginRateLimiter {

    private final int maxFailures;
    private final Duration window;
    private final Clock clock;
    private final Map<String, Deque<Instant>> failures = new ConcurrentHashMap<>();

    @Autowired
    public LoginRateLimiter(AppProperties props) {
        this(props.login().maxFailuresPerWindow(), props.login().window(), Clock.systemUTC());
    }

    LoginRateLimiter(int maxFailures, Duration window, Clock clock) {
        this.maxFailures = maxFailures;
        this.window = window;
        this.clock = clock;
    }

    /** Empty if allowed; otherwise how long the caller must wait. */
    public Optional<Duration> retryAfter(String ip, String email) {
        Instant now = clock.instant();
        Duration ipWait = waitFor(key("ip", ip), now);
        Duration emailWait = waitFor(key("email", email), now);
        Duration wait = ipWait.compareTo(emailWait) >= 0 ? ipWait : emailWait;
        return wait.isZero() ? Optional.empty() : Optional.of(wait);
    }

    public void recordFailure(String ip, String email) {
        Instant now = clock.instant();
        add(key("ip", ip), now);
        add(key("email", email), now);
    }

    /** Successful sign-in clears the account's counter (the IP counter keeps protecting others). */
    public void recordSuccess(String email) {
        failures.remove(key("email", email));
    }

    /** Forgets all counters (tests; or an admin action after a false alarm). */
    public void clear() {
        failures.clear();
    }

    private Duration waitFor(String key, Instant now) {
        Deque<Instant> q = failures.get(key);
        if (q == null) return Duration.ZERO;
        synchronized (q) {
            prune(q, now);
            if (q.size() < maxFailures) return Duration.ZERO;
            Duration wait = Duration.between(now, q.peekFirst().plus(window));
            return wait.isNegative() ? Duration.ZERO : wait;
        }
    }

    private void add(String key, Instant now) {
        Deque<Instant> q = failures.computeIfAbsent(key, k -> new ArrayDeque<>());
        synchronized (q) {
            prune(q, now);
            q.addLast(now);
        }
    }

    private void prune(Deque<Instant> q, Instant now) {
        Instant cutoff = now.minus(window);
        while (!q.isEmpty() && q.peekFirst().isBefore(cutoff)) q.pollFirst();
    }

    private static String key(String kind, String value) {
        return kind + ":" + (value == null ? "" : value.trim().toLowerCase(Locale.ROOT));
    }
}
