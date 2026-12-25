package com.reelsscheduler.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;

import org.junit.jupiter.api.Test;

class LoginRateLimiterTest {

    /** A clock the test can move forward. */
    static final class MutableClock extends Clock {
        Instant now = Instant.parse("2026-11-19T10:00:00Z");
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
        void advance(Duration d) { now = now.plus(d); }
    }

    @Test
    void blocksAfterMaxFailuresPerEmailAndRecoversAfterWindow() {
        MutableClock clock = new MutableClock();
        LoginRateLimiter limiter = new LoginRateLimiter(3, Duration.ofMinutes(15), clock);

        for (int i = 0; i < 3; i++) {
            assertThat(limiter.retryAfter("1.1.1." + i, "Owner@Example.com")).isEmpty();
            limiter.recordFailure("1.1.1." + i, "owner@example.com"); // different IPs, same account
        }
        assertThat(limiter.retryAfter("9.9.9.9", "owner@example.com")).hasValueSatisfying(
                wait -> assertThat(wait).isEqualTo(Duration.ofMinutes(15)));

        clock.advance(Duration.ofMinutes(10));
        assertThat(limiter.retryAfter("9.9.9.9", "owner@example.com")).hasValue(Duration.ofMinutes(5));

        clock.advance(Duration.ofMinutes(5).plusSeconds(1));
        assertThat(limiter.retryAfter("9.9.9.9", "owner@example.com")).isEmpty();
    }

    @Test
    void blocksAnIpThatSpraysManyAccounts() {
        LoginRateLimiter limiter = new LoginRateLimiter(3, Duration.ofMinutes(15), new MutableClock());
        for (int i = 0; i < 3; i++) limiter.recordFailure("6.6.6.6", "user" + i + "@example.com");
        assertThat(limiter.retryAfter("6.6.6.6", "someone-new@example.com")).isPresent();
        assertThat(limiter.retryAfter("7.7.7.7", "someone-new@example.com")).isEmpty();
    }

    @Test
    void successClearsTheAccountCounterButNotTheIpCounter() {
        LoginRateLimiter limiter = new LoginRateLimiter(3, Duration.ofMinutes(15), new MutableClock());
        for (int i = 0; i < 3; i++) limiter.recordFailure("5.5.5.5", "owner@example.com");
        limiter.recordSuccess("owner@example.com");
        assertThat(limiter.retryAfter("8.8.8.8", "owner@example.com")).isEmpty();
        assertThat(limiter.retryAfter("5.5.5.5", "other@example.com")).isPresent();
    }
}
