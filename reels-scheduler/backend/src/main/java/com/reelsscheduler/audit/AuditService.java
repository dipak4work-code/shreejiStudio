package com.reelsscheduler.audit;

import java.util.Map;
import java.util.UUID;

import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import com.reelsscheduler.security.AppUserPrincipal;

/**
 * Records security- and content-relevant actions. Never put secrets (tokens, passwords,
 * codes) in {@code details}.
 */
@Service
public class AuditService {

    /** Action names — keep stable, they are queried and shown in the dashboard. */
    public static final String LOGIN_SUCCEEDED = "LOGIN_SUCCEEDED";
    public static final String LOGIN_FAILED = "LOGIN_FAILED";
    public static final String LOGIN_LOCKED = "LOGIN_LOCKED";
    public static final String LOGOUT = "LOGOUT";
    public static final String MFA_ENABLED = "MFA_ENABLED";
    public static final String MFA_DISABLED = "MFA_DISABLED";
    public static final String PASSWORD_CHANGED = "PASSWORD_CHANGED";
    public static final String USER_CREATED = "USER_CREATED";
    public static final String OWNER_BOOTSTRAPPED = "OWNER_BOOTSTRAPPED";

    private final AuditLogRepository repo;

    public AuditService(AuditLogRepository repo) {
        this.repo = repo;
    }

    /** Records an action by the currently signed-in user. */
    public void record(String action, String targetType, Object targetId, Map<String, Object> details) {
        Authentication auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth != null && auth.getPrincipal() instanceof AppUserPrincipal p) {
            recordAs(p.id(), p.email(), action, targetType, targetId, details);
        } else {
            recordAs(null, null, action, targetType, targetId, details);
        }
    }

    /** Records an action for an explicit actor (e.g. during sign-in, before a session exists). */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public void recordAs(UUID actorId, String actorEmail, String action, String targetType, Object targetId,
            Map<String, Object> details) {
        repo.save(new AuditLog(actorId, actorEmail, action, targetType,
                targetId == null ? null : targetId.toString(), details, currentIp()));
    }

    private static String currentIp() {
        if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs) {
            return attrs.getRequest().getRemoteAddr();
        }
        return null;
    }
}
