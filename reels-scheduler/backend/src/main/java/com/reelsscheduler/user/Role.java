package com.reelsscheduler.user;

/**
 * OWNER: everything, including connecting Meta accounts, approving and publishing, settings,
 * users and data deletion. EDITOR: prepares reels (upload, captions, schedule requests) but
 * cannot approve, connect accounts or delete data.
 */
public enum Role {
    OWNER,
    EDITOR;

    public String authority() {
        return "ROLE_" + name();
    }
}
