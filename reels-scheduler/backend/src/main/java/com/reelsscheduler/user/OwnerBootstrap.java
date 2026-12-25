package com.reelsscheduler.user;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import com.reelsscheduler.audit.AuditService;
import com.reelsscheduler.config.AppProperties;

/**
 * Creates the OWNER account on first start from APP_OWNER_EMAIL / APP_OWNER_PASSWORD, if the
 * user table is empty. After that the variables are ignored (change the password in the app).
 */
@Component
public class OwnerBootstrap implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(OwnerBootstrap.class);

    private final AppUserRepository users;
    private final PasswordEncoder encoder;
    private final AppProperties props;
    private final AuditService audit;

    public OwnerBootstrap(AppUserRepository users, PasswordEncoder encoder, AppProperties props, AuditService audit) {
        this.users = users;
        this.encoder = encoder;
        this.props = props;
        this.audit = audit;
    }

    @Override
    // Not transactional on purpose: the owner row must be committed before the audit entry
    // (written in its own transaction) can reference it.
    public void run(ApplicationArguments args) {
        if (users.count() > 0) return;
        String email = props.owner() == null ? null : props.owner().email();
        String password = props.owner() == null ? null : props.owner().password();
        if (email == null || email.isBlank() || password == null || password.isBlank()) {
            log.warn("No users exist yet. Set APP_OWNER_EMAIL and APP_OWNER_PASSWORD and restart to create the owner account.");
            return;
        }
        PasswordPolicy.check(password);
        AppUser owner = users.save(new AppUser(email, null, encoder.encode(password), Role.OWNER));
        audit.recordAs(owner.getId(), owner.getEmail(), AuditService.OWNER_BOOTSTRAPPED, "USER", owner.getId(), null);
        log.info("Created owner account {}", owner.getEmail());
    }
}
