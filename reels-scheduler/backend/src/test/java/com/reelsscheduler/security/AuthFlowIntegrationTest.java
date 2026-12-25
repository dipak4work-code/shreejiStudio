package com.reelsscheduler.security;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;

import com.reelsscheduler.audit.AuditLogRepository;
import com.reelsscheduler.audit.AuditService;
import com.reelsscheduler.support.HttpTestClient;
import com.reelsscheduler.support.HttpTestClient.Response;
import com.reelsscheduler.support.IntegrationTest;
import com.reelsscheduler.user.AppUserRepository;

class AuthFlowIntegrationTest extends IntegrationTest {

    @Autowired LoginRateLimiter limiter;
    @Autowired AppUserRepository users;
    @Autowired AuditLogRepository auditLog;

    @BeforeEach
    void resetLimiter() {
        limiter.clear();
    }

    @Test
    void healthIsPublicAndReportsDatabase() {
        Response r = client().get("/actuator/health");
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.json().get("status").asString()).isEqualTo("UP");
        assertThat(client().get("/actuator/health/readiness").status()).isEqualTo(200);
    }

    @Test
    void apiRequiresSignInAndAnswersWithJsonNotARedirect() {
        Response r = client().get("/api/auth/me");
        assertThat(r.status()).isEqualTo(401);
        assertThat(r.header("Content-Type")).contains("application/problem+json");
        assertThat(r.json().get("detail").asString()).isEqualTo("Please sign in.");
    }

    @Test
    void ownerIsBootstrappedFromEnvironment() {
        assertThat(users.findByEmailIgnoreCase(OWNER_EMAIL)).hasValueSatisfying(u -> {
            assertThat(u.getRole().name()).isEqualTo("OWNER");
            assertThat(u.getPasswordHash()).startsWith("$argon2id$");
        });
    }

    @Test
    void postsWithoutCsrfTokenAreRejected() {
        HttpTestClient c = client().primeCsrf();
        Response r = c.post("/api/auth/login", Map.of("email", OWNER_EMAIL, "password", OWNER_PASSWORD), false);
        assertThat(r.status()).isEqualTo(403);
    }

    @Test
    void signInSessionAndSignOut() {
        HttpTestClient c = client();
        Response bad = c.login(OWNER_EMAIL, "wrong password here");
        assertThat(bad.status()).isEqualTo(401);
        assertThat(bad.json().get("detail").asString()).isEqualTo("Email or password is incorrect.");

        Response ok = c.login(OWNER_EMAIL, OWNER_PASSWORD);
        assertThat(ok.status()).isEqualTo(200);
        assertThat(ok.json().get("mfaRequired").asBoolean()).isFalse();
        assertThat(ok.json().get("user").get("role").asString()).isEqualTo("OWNER");
        String setCookie = String.join(" | ", ok.raw().headers().allValues("Set-Cookie"));
        assertThat(setCookie).contains("RS_SESSION=").containsIgnoringCase("HttpOnly").containsIgnoringCase("SameSite=Lax");

        assertThat(c.get("/api/auth/me").json().get("email").asString()).isEqualTo(OWNER_EMAIL);

        assertThat(c.post("/api/auth/logout", null).status()).isEqualTo(204);
        assertThat(c.get("/api/auth/me").status()).isEqualTo(401);
    }

    @Test
    void unknownEmailGetsTheSameAnswerAsAWrongPassword() {
        Response r = client().login("nobody@example.test", "whatever password");
        assertThat(r.status()).isEqualTo(401);
        assertThat(r.json().get("detail").asString()).isEqualTo("Email or password is incorrect.");
    }

    @Test
    void repeatedFailuresAreRateLimitedWithRetryAfter() {
        HttpTestClient c = client();
        for (int i = 0; i < 5; i++) {
            assertThat(c.login("victim@example.test", "guess number " + i).status()).isEqualTo(401);
        }
        Response limited = c.login("victim@example.test", "guess number 6");
        assertThat(limited.status()).isEqualTo(429);
        assertThat(Long.parseLong(limited.header("Retry-After"))).isPositive();
        assertThat(limited.json().get("detail").asString()).startsWith("Too many sign-in attempts.");
    }

    @Test
    void twoStepVerificationFlow() {
        HttpTestClient c = client();
        c.login(OWNER_EMAIL, OWNER_PASSWORD);

        Response setup = c.post("/api/auth/mfa/setup", null);
        assertThat(setup.status()).isEqualTo(200);
        String secret = setup.json().get("secret").asString();
        assertThat(setup.json().get("otpauthUri").asString()).startsWith("otpauth://totp/");
        byte[] key = TotpService.Base32.decode(secret);
        long step = Instant.now().getEpochSecond() / 30;

        assertThat(c.post("/api/auth/mfa/enable", Map.of("code", "000000")).status()).isEqualTo(400);
        assertThat(c.post("/api/auth/mfa/enable", Map.of("code", TotpService.generate(key, step - 1))).status()).isEqualTo(200);
        c.post("/api/auth/logout", null);

        // Password alone is no longer enough.
        Response first = c.login(OWNER_EMAIL, OWNER_PASSWORD);
        assertThat(first.json().get("mfaRequired").asBoolean()).isTrue();
        assertThat(c.get("/api/auth/me").status()).isEqualTo(401);

        assertThat(c.post("/api/auth/mfa/verify", Map.of("code", "123456")).status()).isEqualTo(401);
        // The code used to enable MFA cannot be replayed.
        assertThat(c.post("/api/auth/mfa/verify", Map.of("code", TotpService.generate(key, step - 1))).status()).isEqualTo(401);
        Response verified = c.post("/api/auth/mfa/verify", Map.of("code", TotpService.generate(key, step)));
        assertThat(verified.status()).isEqualTo(200);
        assertThat(verified.json().get("user").get("mfaEnabled").asBoolean()).isTrue();

        // Turn it off again so other tests can sign in with a password only.
        Response off = c.post("/api/auth/mfa/disable", Map.of("password", OWNER_PASSWORD, "code", TotpService.generate(key, step + 1)));
        assertThat(off.status()).isEqualTo(200);
        assertThat(off.json().get("mfaEnabled").asBoolean()).isFalse();
    }

    @Test
    void editorsCannotManageUsers() {
        HttpTestClient owner = client();
        owner.login(OWNER_EMAIL, OWNER_PASSWORD);
        String editorEmail = "editor-" + System.nanoTime() + "@example.test";
        Response created = owner.post("/api/users",
                Map.of("email", editorEmail, "password", "editor passphrase 123", "role", "EDITOR"));
        assertThat(created.status()).isEqualTo(201);
        assertThat(owner.post("/api/users", Map.of("email", editorEmail, "password", "short", "role", "EDITOR")).status())
                .isEqualTo(409);

        HttpTestClient editor = client();
        assertThat(editor.login(editorEmail, "editor passphrase 123").status()).isEqualTo(200);
        assertThat(editor.get("/api/auth/me").json().get("role").asString()).isEqualTo("EDITOR");
        Response denied = editor.get("/api/users");
        assertThat(denied.status()).isEqualTo(403);
        assertThat(denied.json().get("detail").asString()).isEqualTo("You don't have permission to do that.");
    }

    @Test
    void changingPasswordSignsOutOtherSessions() {
        String email = "pw-" + System.nanoTime() + "@example.test";
        HttpTestClient owner = client();
        owner.login(OWNER_EMAIL, OWNER_PASSWORD);
        owner.post("/api/users", Map.of("email", email, "password", "first passphrase 1", "role", "EDITOR"));

        HttpTestClient laptop = client();
        HttpTestClient phone = client();
        laptop.login(email, "first passphrase 1");
        phone.login(email, "first passphrase 1");
        assertThat(phone.get("/api/auth/me").status()).isEqualTo(200);

        assertThat(laptop.post("/api/auth/password", Map.of("currentPassword", "first passphrase 1", "newPassword", "too short")).status())
                .isEqualTo(400);
        assertThat(laptop.post("/api/auth/password", Map.of("currentPassword", "first passphrase 1", "newPassword", "second passphrase 2")).status())
                .isEqualTo(204);
        assertThat(laptop.get("/api/auth/me").status()).isEqualTo(200);
        assertThat(phone.get("/api/auth/me").status()).isEqualTo(401);
        assertThat(client().login(email, "second passphrase 2").status()).isEqualTo(200);
    }

    @Test
    void securityHeadersArePresent() {
        Response r = client().get("/api/auth/me");
        assertThat(r.header("Content-Security-Policy")).contains("default-src 'none'").contains("frame-ancestors 'none'");
        assertThat(r.header("X-Content-Type-Options")).isEqualTo("nosniff");
        assertThat(r.header("X-Frame-Options")).isEqualTo("DENY");
        assertThat(r.header("Referrer-Policy")).isEqualTo("no-referrer");
        assertThat(r.header("Permissions-Policy")).contains("camera=()");
    }

    @Test
    void corsAllowsOnlyTheDashboardOrigin() {
        Map<String, String> preflight = Map.of("Origin", DASHBOARD_ORIGIN, "Access-Control-Request-Method", "POST",
                "Access-Control-Request-Headers", "content-type,x-xsrf-token");
        Response allowed = client().request("OPTIONS", "/api/auth/login", preflight);
        assertThat(allowed.status()).isEqualTo(200);
        assertThat(allowed.header("Access-Control-Allow-Origin")).isEqualTo(DASHBOARD_ORIGIN);
        assertThat(allowed.header("Access-Control-Allow-Credentials")).isEqualTo("true");

        Response blocked = client().request("OPTIONS", "/api/auth/login",
                Map.of("Origin", "https://evil.example", "Access-Control-Request-Method", "POST"));
        assertThat(blocked.status()).isEqualTo(403);
        assertThat(blocked.header("Access-Control-Allow-Origin")).isNull();
    }

    @Test
    void signInEventsAreAudited() {
        long before = auditLog.count();
        client().login(OWNER_EMAIL, "definitely wrong pw");
        client().login(OWNER_EMAIL, OWNER_PASSWORD);
        assertThat(auditLog.count()).isGreaterThanOrEqualTo(before + 2);
        assertThat(auditLog.findByActionOrderByOccurredAtDesc(AuditService.LOGIN_FAILED)).isNotEmpty();
        assertThat(auditLog.findByActionOrderByOccurredAtDesc(AuditService.LOGIN_SUCCEEDED)).isNotEmpty();
    }

    @Test
    void openApiSpecIsGenerated() {
        Response r = client().get("/v3/api-docs");
        assertThat(r.status()).isEqualTo(200);
        assertThat(r.json().get("paths").has("/api/auth/login")).isTrue();
    }
}
