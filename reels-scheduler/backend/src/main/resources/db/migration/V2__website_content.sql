-- Website content managed from the admin panel.
-- Each entry belongs to a collection defined in content/schema.json (portfolio, services,
-- testimonials, faq, blog, and single-entry collections such as home, about and settings).
-- Field values live in `data` and are validated against that schema by the application.

create table media_asset (
    id            uuid primary key default gen_random_uuid(),
    storage_key   varchar(512) not null unique,
    filename      varchar(255) not null,          -- safe, unique-ish name used in URLs and the site build
    original_name varchar(255),
    content_type  varchar(100) not null,
    size_bytes    bigint       not null,
    width         integer,
    height        integer,
    default_alt   text,                           -- suggested alt text when the photo is picked
    uploaded_by   uuid references app_user (id) on delete set null,
    created_at    timestamptz  not null default now(),
    updated_at    timestamptz  not null default now()
);
create index ix_media_asset_created on media_asset (created_at desc);

create table content_entry (
    id            uuid primary key default gen_random_uuid(),
    collection    varchar(48)  not null,
    slug          varchar(120) not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    data          jsonb        not null default '{}'::jsonb,
    body          text,                           -- Markdown, for collections that have one
    status        varchar(16)  not null default 'DRAFT' check (status in ('DRAFT', 'PUBLISHED')),
    sort_order    integer      not null default 100,
    published_at  timestamptz,
    created_by    uuid references app_user (id) on delete set null,
    updated_by    uuid references app_user (id) on delete set null,
    created_at    timestamptz  not null default now(),
    updated_at    timestamptz  not null default now(),
    version       bigint       not null default 0,
    unique (collection, slug)
);
create index ix_content_entry_collection on content_entry (collection, sort_order);

-- Each "Publish site" press (rebuild of the static website).
create table site_publish (
    id            bigserial primary key,
    requested_by  uuid references app_user (id) on delete set null,
    requested_at  timestamptz  not null default now(),
    hook_called   boolean      not null,
    hook_status   integer,
    message       text
);
