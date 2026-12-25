-- Reels Scheduler — core schema.
-- All timestamps are stored in UTC (timestamptz). The dashboard renders them in
-- the workspace time zone (default Asia/Kolkata).
-- JobRunr manages its own tables (jobrunr_*) at startup.

-- ---------------------------------------------------------------------------
-- Users and authentication
-- ---------------------------------------------------------------------------
create table app_user (
    id               uuid primary key default gen_random_uuid(),
    email            varchar(254) not null,
    display_name     varchar(100),
    password_hash    varchar(255) not null,                 -- Argon2id
    role             varchar(16)  not null check (role in ('OWNER', 'EDITOR')),
    enabled          boolean      not null default true,
    mfa_enabled      boolean      not null default false,
    mfa_secret_enc   bytea,                                  -- AES-GCM encrypted TOTP secret
    mfa_last_step    bigint,                                 -- last accepted TOTP time step (replay guard)
    failed_logins    integer      not null default 0,
    locked_until     timestamptz,
    last_login_at    timestamptz,
    created_at       timestamptz  not null default now(),
    updated_at       timestamptz  not null default now(),
    version          bigint       not null default 0
);
create unique index ux_app_user_email on app_user (lower(email));

-- Spring Session (JDBC): server-side sessions survive restarts and can be revoked.
create table spring_session (
    primary_id            char(36)     not null primary key,
    session_id            char(36)     not null,
    creation_time         bigint       not null,
    last_access_time      bigint       not null,
    max_inactive_interval integer      not null,
    expiry_time           bigint       not null,
    principal_name        varchar(100)
);
create unique index spring_session_ix1 on spring_session (session_id);
create index spring_session_ix2 on spring_session (expiry_time);
create index spring_session_ix3 on spring_session (principal_name);

create table spring_session_attributes (
    session_primary_id char(36)     not null references spring_session (primary_id) on delete cascade,
    attribute_name     varchar(200) not null,
    attribute_bytes    bytea        not null,
    primary key (session_primary_id, attribute_name)
);

-- ---------------------------------------------------------------------------
-- Workspace settings (single row; one photographer today, a team later)
-- ---------------------------------------------------------------------------
create table workspace_settings (
    id                        smallint     primary key default 1 check (id = 1),
    time_zone                 varchar(64)  not null default 'Asia/Kolkata',
    brand_voice               text,
    auto_approve_ai_captions  boolean      not null default false,
    notify_email              varchar(254),
    notify_on_success         boolean      not null default true,
    notify_on_failure         boolean      not null default true,
    instagram_enabled_default boolean      not null default true,
    facebook_enabled_default  boolean      not null default true,
    updated_at                timestamptz  not null default now()
);
insert into workspace_settings (id) values (1);

-- ---------------------------------------------------------------------------
-- Meta connection (Facebook Page + linked Instagram professional account)
-- ---------------------------------------------------------------------------
create table meta_connection (
    id                    uuid primary key default gen_random_uuid(),
    facebook_user_id      varchar(64),
    facebook_page_id      varchar(64)  not null,
    facebook_page_name    varchar(255),
    instagram_user_id     varchar(64),
    instagram_username    varchar(255),
    user_token_enc        bytea,                         -- AES-GCM encrypted, never logged
    page_token_enc        bytea,                         -- AES-GCM encrypted, never logged
    token_expires_at      timestamptz,
    granted_scopes        text,
    status                varchar(24)  not null check (status in ('CONNECTED', 'NEEDS_RECONNECT', 'DISCONNECTED')),
    status_reason         text,
    last_checked_at       timestamptz,
    connected_by          uuid references app_user (id),
    created_at            timestamptz  not null default now(),
    updated_at            timestamptz  not null default now(),
    version               bigint       not null default 0
);
create unique index ux_meta_connection_page on meta_connection (facebook_page_id);

-- ---------------------------------------------------------------------------
-- Uploaded videos
-- ---------------------------------------------------------------------------
create table video_asset (
    id                 uuid primary key default gen_random_uuid(),
    storage_key        varchar(512) not null unique,
    original_filename  varchar(255),
    content_type       varchar(100),
    size_bytes         bigint,
    status             varchar(24)  not null check (status in
                         ('PENDING_UPLOAD', 'UPLOADED', 'VALIDATING', 'VALID', 'INVALID', 'REENCODING', 'DELETED')),
    container_format   varchar(64),
    video_codec        varchar(32),
    audio_codec        varchar(32),
    width              integer,
    height             integer,
    duration_ms        integer,
    frame_rate         numeric(7, 3),
    validation_errors  jsonb,                             -- [{code, message}] in plain language
    fixable            boolean,                           -- can a re-encode fix the problems?
    source_asset_id    uuid references video_asset (id),  -- set on re-encoded copies
    uploaded_by        uuid references app_user (id),
    delete_after       timestamptz,                       -- set to publish time + retention
    deleted_at         timestamptz,
    created_at         timestamptz  not null default now(),
    updated_at         timestamptz  not null default now()
);
create index ix_video_asset_delete_after on video_asset (delete_after) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Posts and per-platform publish attempts
-- ---------------------------------------------------------------------------
create table post (
    id                   uuid primary key default gen_random_uuid(),
    title                varchar(200),
    video_asset_id       uuid references video_asset (id),
    brief                text,
    shoot_type           varchar(32),
    location             varchar(200),
    caption              text,
    hashtags             jsonb        not null default '[]'::jsonb,
    status               varchar(24)  not null check (status in
                           ('DRAFT', 'AWAITING_APPROVAL', 'SCHEDULED', 'PUBLISHING', 'PUBLISHED',
                            'PARTIALLY_PUBLISHED', 'FAILED', 'NEEDS_RECONNECT')),
    publish_now          boolean      not null default false,
    scheduled_at         timestamptz,                     -- UTC
    approved_by          uuid references app_user (id),
    approved_at          timestamptz,
    approved_fingerprint varchar(64),                     -- SHA-256 of caption + hashtags + time + platforms at approval
    created_by           uuid references app_user (id),
    created_at           timestamptz  not null default now(),
    updated_at           timestamptz  not null default now(),
    version              bigint       not null default 0
);
create index ix_post_status_scheduled on post (status, scheduled_at);

create table publish_attempt (
    id                 uuid primary key default gen_random_uuid(),
    post_id            uuid         not null references post (id) on delete cascade,
    platform           varchar(16)  not null check (platform in ('INSTAGRAM', 'FACEBOOK')),
    enabled            boolean      not null default true,
    status             varchar(24)  not null check (status in
                         ('DRAFT', 'AWAITING_APPROVAL', 'SCHEDULED', 'PUBLISHING', 'PUBLISHED', 'FAILED', 'NEEDS_RECONNECT')),
    -- Idempotency: the container (IG) or video (FB) id is stored BEFORE the final
    -- publish call, so a retry resumes instead of creating a second post.
    meta_container_id  varchar(64),
    meta_media_id      varchar(64),                       -- id of the published reel
    permalink          text,
    tries              integer      not null default 0,
    next_try_at        timestamptz,
    last_error_code    varchar(64),
    last_error_message text,
    last_error_retryable boolean,
    job_id             uuid,                              -- JobRunr job currently responsible
    published_at       timestamptz,
    created_at         timestamptz  not null default now(),
    updated_at         timestamptz  not null default now(),
    version            bigint       not null default 0,
    unique (post_id, platform)
);
create index ix_publish_attempt_status on publish_attempt (status, next_try_at);

-- Ledger of successful API publishes, for rolling-window quota checks
-- (Facebook Reels: 30 per 24 h; Instagram: content_publishing_limit).
create table publish_ledger (
    id            bigserial primary key,
    platform      varchar(16)  not null check (platform in ('INSTAGRAM', 'FACEBOOK')),
    connection_id uuid         references meta_connection (id) on delete set null,
    attempt_id    uuid         references publish_attempt (id) on delete set null,
    published_at  timestamptz  not null default now()
);
create index ix_publish_ledger_window on publish_ledger (platform, published_at);

-- ---------------------------------------------------------------------------
-- Reusable content (A12) and AI suggestions (A8)
-- ---------------------------------------------------------------------------
create table hashtag_set (
    id          uuid primary key default gen_random_uuid(),
    name        varchar(100) not null,
    shoot_type  varchar(32),
    hashtags    jsonb        not null default '[]'::jsonb,
    created_at  timestamptz  not null default now(),
    updated_at  timestamptz  not null default now()
);

create table caption_template (
    id          uuid primary key default gen_random_uuid(),
    name        varchar(100) not null,
    shoot_type  varchar(32),
    body        text         not null,
    created_at  timestamptz  not null default now(),
    updated_at  timestamptz  not null default now()
);

create table caption_suggestion (
    id              uuid primary key default gen_random_uuid(),
    post_id         uuid         references post (id) on delete cascade,
    prompt_version  varchar(32)  not null,
    model           varchar(64)  not null,
    request         jsonb        not null,               -- brief, shoot type, location, voice
    response        jsonb        not null,               -- validated captions + grouped hashtags
    created_by      uuid         references app_user (id),
    created_at      timestamptz  not null default now()
);

-- ---------------------------------------------------------------------------
-- Audit log (connect, disconnect, approve, publish, delete, auth events)
-- ---------------------------------------------------------------------------
create table audit_log (
    id           bigserial primary key,
    occurred_at  timestamptz  not null default now(),
    actor_id     uuid         references app_user (id) on delete set null,
    actor_email  varchar(254),
    action       varchar(48)  not null,
    target_type  varchar(32),
    target_id    varchar(64),
    details      jsonb,
    ip_address   varchar(45)
);
create index ix_audit_log_time on audit_log (occurred_at desc);
