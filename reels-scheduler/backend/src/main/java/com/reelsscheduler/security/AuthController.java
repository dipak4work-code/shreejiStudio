package com.reelsscheduler.security;

import java.io.Serial;
import java.io.Serializable;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.session.FindByIndexNameSessionRepository;
import org.springframework.session.Session;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import com.reelsscheduler.audit.AuditService;
import com.reelsscheduler.user.AppUser;
import com.reelsscheduler.user.AppUserRepository;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * Session-based sign-in for the dashboard.
 *
 * <pre>
 * GET  /api/auth/csrf          sets the XSRF-TOKEN cookie (call once before the first POST)
 * POST /api/auth/login         {email, password} → 200 {user} or 200 {mfaRequired: true}
 * POST /api/auth/mfa/verify    {code} → 200 {user}
 * GET  /api/auth/me            current user
 * POST /api/auth/logout        ends the session
 * POST /api/auth/mfa/setup     → {secret, otpauthUri}; then
 * POST /api/auth/mfa/enable    {code}
 * POST /api/auth/mfa/disable   {password, code}
 * POST /api/auth/password      {currentPassword, newPassword} — signs out other sessions
 * </pre>
 */
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    static final String PENDING_MFA = "auth.pendingMfa";
    static final Duration MFA_STEP_TTL = Duration.ofMinutes(5);
    static final int MFA_MAX_ATTEMPTS = 5;

    private final AuthService auth;
    private final AppUserRepository users;
    private final SecurityContextRepository contextRepo;
    private final CookieCsrfTokenRepository csrfRepo;
    private final AuditService audit;
    private final FindByIndexNameSessionRepository<? extends Session> sessions;

    public AuthController(AuthService auth, AppUserRepository users, SecurityContextRepository contextRepo,
            CookieCsrfTokenRepository csrfRepo, AuditService audit,
            FindByIndexNameSessionRepository<? extends Session> sessions) {
        this.auth = auth;
        this.users = users;
        this.contextRepo = contextRepo;
        this.csrfRepo = csrfRepo;
        this.audit = audit;
        this.sessions = sessions;
    }

    public record LoginRequest(@NotBlank @Email @Size(max = 254) String email, @NotBlank @Size(max = 128) String password) {}
    public record MfaCodeRequest(@NotBlank @Pattern(regexp = "\\d{6}", message = "Enter the 6-digit code.") String code) {}
    public record MfaDisableRequest(@NotBlank String password, @NotBlank @Pattern(regexp = "\\d{6}") String code) {}
    public record PasswordChangeRequest(@NotBlank String currentPassword, @NotBlank @Size(max = 128) String newPassword) {}
    public record UserView(UUID id, String email, String displayName, String role, boolean mfaEnabled) {
        public static UserView of(AppUser u) {
            return new UserView(u.getId(), u.getEmail(), u.getDisplayName(), u.getRole().name(), u.isMfaEnabled());
        }
    }
    public record LoginResponse(boolean mfaRequired, UserView user) {}
    public record CsrfResponse(String headerName, String token) {}

    record PendingMfa(UUID userId, Instant startedAt, int attempts) implements Serializable {
        @Serial private static final long serialVersionUID = 1L;
    }

    @GetMapping("/csrf")
    public CsrfResponse csrf(CsrfToken token) {
        return new CsrfResponse(token.getHeaderName(), token.getToken()); // reading it sets the cookie
    }

    @PostMapping("/login")
    public LoginResponse login(@Valid @RequestBody LoginRequest body, HttpServletRequest req, HttpServletResponse res) {
        AppUser user = auth.checkPassword(body.email(), body.password(), req.getRemoteAddr());
        if (user.isMfaEnabled()) {
            HttpSession session = req.getSession(true);
            req.changeSessionId();
            session.setAttribute(PENDING_MFA, new PendingMfa(user.getId(), Instant.now(), 0));
            return new LoginResponse(true, null);
        }
        completeSignIn(user, req, res);
        return new LoginResponse(false, UserView.of(user));
    }

    @PostMapping("/mfa/verify")
    public LoginResponse verifyMfa(@Valid @RequestBody MfaCodeRequest body, HttpServletRequest req, HttpServletResponse res) {
        HttpSession session = req.getSession(false);
        PendingMfa pending = session == null ? null : (PendingMfa) session.getAttribute(PENDING_MFA);
        if (pending == null || pending.startedAt().plus(MFA_STEP_TTL).isBefore(Instant.now())) {
            if (session != null) session.removeAttribute(PENDING_MFA);
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Your sign-in timed out. Please enter your email and password again.");
        }
        if (pending.attempts() >= MFA_MAX_ATTEMPTS) {
            session.removeAttribute(PENDING_MFA);
            throw new AuthService.TooManyAttemptsException(Duration.ofMinutes(1));
        }
        if (!auth.verifyMfaCode(pending.userId(), body.code())) {
            session.setAttribute(PENDING_MFA, new PendingMfa(pending.userId(), pending.startedAt(), pending.attempts() + 1));
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "That code didn't match. Try the newest code from your app.");
        }
        session.removeAttribute(PENDING_MFA);
        AppUser user = users.findById(pending.userId()).orElseThrow();
        completeSignIn(user, req, res);
        return new LoginResponse(false, UserView.of(user));
    }

    @GetMapping("/me")
    public UserView me(@AuthenticationPrincipal AppUserPrincipal principal) {
        return UserView.of(users.findById(principal.id()).orElseThrow());
    }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(@AuthenticationPrincipal AppUserPrincipal principal, HttpServletRequest req, HttpServletResponse res) {
        audit.record(AuditService.LOGOUT, "USER", principal.id(), null);
        HttpSession session = req.getSession(false);
        if (session != null) session.invalidate();
        SecurityContextHolder.clearContext();
        csrfRepo.saveToken(null, req, res);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/mfa/setup")
    public AuthService.MfaSetup mfaSetup(@AuthenticationPrincipal AppUserPrincipal principal) {
        return auth.beginMfaSetup(principal.id());
    }

    @PostMapping("/mfa/enable")
    public UserView mfaEnable(@AuthenticationPrincipal AppUserPrincipal principal, @Valid @RequestBody MfaCodeRequest body) {
        auth.enableMfa(principal.id(), body.code());
        return me(principal);
    }

    @PostMapping("/mfa/disable")
    public UserView mfaDisable(@AuthenticationPrincipal AppUserPrincipal principal, @Valid @RequestBody MfaDisableRequest body) {
        auth.disableMfa(principal.id(), body.password(), body.code());
        return me(principal);
    }

    @PostMapping("/password")
    public ResponseEntity<Void> changePassword(@AuthenticationPrincipal AppUserPrincipal principal,
            @Valid @RequestBody PasswordChangeRequest body, HttpServletRequest req) {
        auth.changePassword(principal.id(), body.currentPassword(), body.newPassword());
        // Sign out every other session for this user.
        String current = req.getSession(false) == null ? null : req.getSession(false).getId();
        sessions.findByPrincipalName(principal.email()).keySet().stream()
                .filter(id -> !id.equals(current))
                .forEach(sessions::deleteById);
        return ResponseEntity.noContent().build();
    }

    /** Puts the user into a fresh session (new id: no session fixation) and rotates the CSRF token. */
    private void completeSignIn(AppUser user, HttpServletRequest req, HttpServletResponse res) {
        AppUserPrincipal principal = AppUserPrincipal.of(user);
        var authentication = UsernamePasswordAuthenticationToken.authenticated(principal, null, principal.authorities());
        HttpSession session = req.getSession(true);
        req.changeSessionId();
        session.setAttribute(FindByIndexNameSessionRepository.PRINCIPAL_NAME_INDEX_NAME, user.getEmail());
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(authentication);
        SecurityContextHolder.setContext(context);
        contextRepo.saveContext(context, req, res);
        CsrfToken fresh = csrfRepo.generateToken(req);
        csrfRepo.saveToken(fresh, req, res);
        auth.recordSuccessfulLogin(user.getId());
    }
}
