package com.reelsscheduler.security;

import java.io.Serial;
import java.io.Serializable;
import java.util.List;
import java.util.UUID;

import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;

import com.reelsscheduler.user.AppUser;
import com.reelsscheduler.user.Role;

/** The signed-in user as stored in the (JDBC-backed) session. Holds no secrets. */
public record AppUserPrincipal(UUID id, String email, Role role) implements Serializable {

    @Serial
    private static final long serialVersionUID = 1L;

    public static AppUserPrincipal of(AppUser u) {
        return new AppUserPrincipal(u.getId(), u.getEmail(), u.getRole());
    }

    public List<GrantedAuthority> authorities() {
        return List.of(new SimpleGrantedAuthority(role.authority()));
    }
}
