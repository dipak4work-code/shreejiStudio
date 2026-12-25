package com.reelsscheduler.config;

import java.time.Duration;
import java.util.List;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

/** Application settings bound from environment variables (see application.yml). */
@ConfigurationProperties(prefix = "app")
public record AppProperties(
        Owner owner,
        String encryptionKey,
        List<String> corsAllowedOrigins,
        Login login) {

    public record Owner(String email, String password) {}

    public record Login(
            @DefaultValue("5") int maxFailuresPerWindow,
            @DefaultValue("15m") Duration window,
            @DefaultValue("10") int lockoutAfterFailures,
            @DefaultValue("30m") Duration lockoutDuration) {}
}
