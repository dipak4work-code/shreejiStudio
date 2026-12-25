package com.reelsscheduler.security;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import java.util.OptionalLong;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import com.reelsscheduler.audit.AuditService;
import com.reelsscheduler.config.AppProperties;
import com.reelsscheduler.crypto.CryptoService;
import com.reelsscheduler.user.AppUser;
import com.reelsscheduler.user.AppUserRepository;
import com.reelsscheduler.user.PasswordPolicy;

/** Sign-in, MFA and password rules. Controllers handle sessions and cookies. */
@Service
public class AuthService {

    /** Generic message so callers can't tell whether an email exists. */
    static final String BAD_CREDENTIALS = "Email or password is incorrect.";

    private final AppUserRepository users;
    private final PasswordEncoder encoder;
    private final LoginRateLimiter limiter;
    private final TotpService totp;
    private final CryptoService crypto;
    private final AuditService audit;
    private final AppProperties.Login loginProps;
    private final Clock clock = Clock.systemUTC();
    /** Hash of a random string: compared when the email is unknown, so timing doesn't leak it. */
    private final String dummyHash;

    public AuthService(AppUserRepository users, PasswordEncoder encoder, LoginRateLimiter limiter, TotpService totp,
            CryptoService crypto, AuditService audit, AppProperties props) {
        this.users = users;
        this.encoder = encoder;
        this.limiter = limiter;
        this.totp = totp;
        this.crypto = crypto;
        this.audit = audit;
        this.loginProps = props.login();
        this.dummyHash = encoder.encode(UUID.randomUUID().toString());
    }

    /** Checks email + password. Returns the user; MFA (if enabled) is checked separately. */
    @Transactional(noRollbackFor = ResponseStatusException.class)
    public AppUser checkPassword(String email, String password, String ip) {
        limiter.retryAfter(ip, email).ifPresent(wait -> { throw new TooManyAttemptsException(wait); });
        Instant now = clock.instant();
        AppUser user = users.findByEmailIgnoreCase(email == null ? "" : email.trim()).orElse(null);

        if (user != null && user.isLocked(now)) {
            audit.recordAs(user.getId(), user.getEmail(), AuditService.LOGIN_LOCKED, "USER", user.getId(), null);
            throw new TooManyAttemptsException(Duration.between(now, user.getLockedUntil()));
        }
        boolean ok = user != null && user.isEnabled() && encoder.matches(password == null ? "" : password, user.getPasswordHash());
        if (user == null) encoder.matches(password == null ? "" : password, dummyHash);

        if (!ok) {
            limiter.recordFailure(ip, email);
            if (user != null) {
                user.recordFailedLogin(loginProps.lockoutAfterFailures(), loginProps.lockoutDuration(), now);
            }
            audit.recordAs(user == null ? null : user.getId(), email, AuditService.LOGIN_FAILED, "USER",
                    user == null ? null : user.getId(), null);
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, BAD_CREDENTIALS);
        }
        return user;
    }

    @Transactional
    public void recordSuccessfulLogin(UUID userId) {
        AppUser user = users.findById(userId).orElseThrow();
        user.recordSuccessfulLogin(clock.instant());
        limiter.recordSuccess(user.getEmail());
        audit.recordAs(user.getId(), user.getEmail(), AuditService.LOGIN_SUCCEEDED, "USER", user.getId(),
                Map.of("mfa", user.isMfaEnabled()));
    }

    /** Verifies a TOTP code for the user and consumes its time step (no replay). */
    @Transactional
    public boolean verifyMfaCode(UUID userId, String code) {
        AppUser user = users.findById(userId).orElseThrow();
        if (user.getMfaSecretEnc() == null) return false;
        String secret = crypto.decryptString(user.getMfaSecretEnc(), mfaContext(user.getId()));
        OptionalLong step = totp.verify(secret, code, user.getMfaLastStep());
        if (step.isEmpty()) return false;
        user.setMfaLastStep(step.getAsLong());
        return true;
    }

    /** Starts MFA setup: stores a new (not yet active) secret and returns it for the authenticator app. */
    @Transactional
    public MfaSetup beginMfaSetup(UUID userId) {
        AppUser user = users.findById(userId).orElseThrow();
        if (user.isMfaEnabled()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Two-step verification is already on.");
        }
        String secret = totp.newSecret();
        user.setMfaSecretEnc(crypto.encryptString(secret, mfaContext(user.getId())));
        user.setMfaLastStep(null);
        return new MfaSetup(secret, totp.otpauthUri("Reels Scheduler", user.getEmail(), secret));
    }

    @Transactional
    public void enableMfa(UUID userId, String code) {
        AppUser user = users.findById(userId).orElseThrow();
        if (user.isMfaEnabled()) return;
        if (!verifyMfaCode(userId, code)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "That code didn't match. Check the time on your phone and try the newest code.");
        }
        user.setMfaEnabled(true);
        audit.record(AuditService.MFA_ENABLED, "USER", user.getId(), null);
    }

    @Transactional
    public void disableMfa(UUID userId, String password, String code) {
        AppUser user = users.findById(userId).orElseThrow();
        if (!encoder.matches(password, user.getPasswordHash()) || !verifyMfaCode(userId, code)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Password or code is incorrect.");
        }
        user.setMfaEnabled(false);
        user.setMfaSecretEnc(null);
        user.setMfaLastStep(null);
        audit.record(AuditService.MFA_DISABLED, "USER", user.getId(), null);
    }

    @Transactional
    public void changePassword(UUID userId, String current, String next) {
        AppUser user = users.findById(userId).orElseThrow();
        if (!encoder.matches(current, user.getPasswordHash())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Your current password is incorrect.");
        }
        try {
            PasswordPolicy.check(next);
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage());
        }
        user.setPasswordHash(encoder.encode(next));
        audit.record(AuditService.PASSWORD_CHANGED, "USER", user.getId(), null);
    }

    static String mfaContext(UUID userId) {
        return "mfa:" + userId;
    }

    public record MfaSetup(String secret, String otpauthUri) {}

    /** 429 with a Retry-After header (see ApiExceptionHandler). */
    public static class TooManyAttemptsException extends RuntimeException {
        private final Duration retryAfter;

        public TooManyAttemptsException(Duration retryAfter) {
            super("Too many sign-in attempts.");
            this.retryAfter = retryAfter.isNegative() ? Duration.ZERO : retryAfter;
        }

        public Duration retryAfter() {
            return retryAfter;
        }
    }
}
