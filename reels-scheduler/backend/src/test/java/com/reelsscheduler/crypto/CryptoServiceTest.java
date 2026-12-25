package com.reelsscheduler.crypto;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.util.Base64;
import java.util.List;

import org.junit.jupiter.api.Test;

import com.reelsscheduler.config.AppProperties;

class CryptoServiceTest {

    static final String KEY = Base64.getEncoder().encodeToString(new byte[32]);

    static CryptoService service(String key) {
        return new CryptoService(new AppProperties(null, key, List.of(), null));
    }

    @Test
    void roundTripsAndUsesAFreshIvEachTime() {
        CryptoService c = service(KEY);
        byte[] a = c.encryptString("EAAB-token-value", "meta:page:1");
        byte[] b = c.encryptString("EAAB-token-value", "meta:page:1");
        assertThat(a).isNotEqualTo(b);
        assertThat(c.decryptString(a, "meta:page:1")).isEqualTo("EAAB-token-value");
    }

    @Test
    void rejectsWrongContextAndTampering() {
        CryptoService c = service(KEY);
        byte[] blob = c.encryptString("secret", "mfa:user-1");
        assertThatThrownBy(() -> c.decryptString(blob, "mfa:user-2")).isInstanceOf(IllegalStateException.class);
        blob[blob.length - 1] ^= 1;
        assertThatThrownBy(() -> c.decryptString(blob, "mfa:user-1")).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void rejectsADifferentKey() {
        byte[] blob = service(KEY).encryptString("secret", "ctx");
        byte[] other = new byte[32];
        other[0] = 1;
        CryptoService c2 = service(Base64.getEncoder().encodeToString(other));
        assertThatThrownBy(() -> c2.decryptString(blob, "ctx")).isInstanceOf(IllegalStateException.class);
    }

    @Test
    void failsFastOnMissingOrWrongSizedKeys() {
        assertThatThrownBy(() -> service("")).hasMessageContaining("APP_ENCRYPTION_KEY is not set");
        assertThatThrownBy(() -> service(Base64.getEncoder().encodeToString(new byte[16]))).hasMessageContaining("exactly 32 bytes");
        assertThatThrownBy(() -> service("not base64!!")).hasMessageContaining("base64");
    }
}
