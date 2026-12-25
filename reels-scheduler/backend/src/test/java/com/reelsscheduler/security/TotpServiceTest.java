package com.reelsscheduler.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;

import org.junit.jupiter.api.Test;

class TotpServiceTest {

    /** RFC 6238 Appendix B, SHA-1 seed "12345678901234567890" (8-digit codes; we use the last 6). */
    private static final byte[] RFC_SEED = "12345678901234567890".getBytes(StandardCharsets.US_ASCII);

    @Test
    void matchesRfc6238TestVectors() {
        assertThat(TotpService.generate(RFC_SEED, 59 / 30)).isEqualTo("287082");          // 94287082
        assertThat(TotpService.generate(RFC_SEED, 1111111109L / 30)).isEqualTo("081804"); // 07081804
        assertThat(TotpService.generate(RFC_SEED, 1234567890L / 30)).isEqualTo("005924"); // 89005924
        assertThat(TotpService.generate(RFC_SEED, 2000000000L / 30)).isEqualTo("279037"); // 69279037
    }

    @Test
    void base32RoundTrip() {
        String encoded = TotpService.Base32.encode(RFC_SEED);
        assertThat(encoded).isEqualTo("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
        assertThat(TotpService.Base32.decode(encoded)).isEqualTo(RFC_SEED);
    }

    @Test
    void acceptsCurrentAndAdjacentStepsOnly() {
        Instant now = Instant.ofEpochSecond(1_700_000_000L);
        TotpService totp = new TotpService(Clock.fixed(now, ZoneOffset.UTC));
        String secret = totp.newSecret();
        byte[] key = TotpService.Base32.decode(secret);
        long step = now.getEpochSecond() / 30;

        assertThat(totp.verify(secret, TotpService.generate(key, step), null)).hasValue(step);
        assertThat(totp.verify(secret, TotpService.generate(key, step - 1), null)).hasValue(step - 1);
        assertThat(totp.verify(secret, TotpService.generate(key, step + 1), null)).hasValue(step + 1);
        assertThat(totp.verify(secret, TotpService.generate(key, step + 3), null)).isEmpty();
        assertThat(totp.verify(secret, "12345", null)).isEmpty();
        assertThat(totp.verify(secret, "abcdef", null)).isEmpty();
    }

    @Test
    void rejectsReplayOfAnAlreadyUsedStep() {
        Instant now = Instant.ofEpochSecond(1_700_000_000L);
        TotpService totp = new TotpService(Clock.fixed(now, ZoneOffset.UTC));
        String secret = totp.newSecret();
        long step = now.getEpochSecond() / 30;
        String code = TotpService.generate(TotpService.Base32.decode(secret), step);

        assertThat(totp.verify(secret, code, step)).isEmpty();      // same step again
        assertThat(totp.verify(secret, code, step - 1)).hasValue(step);
    }

    @Test
    void otpauthUriIsWellFormed() {
        String uri = new TotpService().otpauthUri("Reels Scheduler", "owner@example.com", "ABC234");
        assertThat(uri).startsWith("otpauth://totp/Reels%20Scheduler:owner%40example.com?secret=ABC234")
                .contains("issuer=Reels%20Scheduler").contains("digits=6").contains("period=30");
    }
}
