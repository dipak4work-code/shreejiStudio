/** Bindings and settings available to the admin API (Cloudflare Pages Functions). */
export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;

  /** Cloudflare Access team domain, e.g. https://yourteam.cloudflareaccess.com */
  ACCESS_TEAM_DOMAIN?: string;
  /** Cloudflare Access application audience (AUD) tag for the /admin app. */
  ACCESS_AUD?: string;
  /** Comma-separated emails with full rights (settings, publishing). */
  ADMIN_EMAILS?: string;
  /** Comma-separated emails that can edit content but not site settings. */
  EDITOR_EMAILS?: string;
  /** LOCAL DEVELOPMENT ONLY: sign every localhost request in as this owner. Ignored on any other host. */
  DEV_AUTH_EMAIL?: string;
  /** Cloudflare Pages deploy hook URL; "Publish site" calls it to rebuild the website. */
  DEPLOY_HOOK_URL?: string;
}

export type Role = 'owner' | 'editor';

export interface AdminUser {
  email: string;
  role: Role;
}

/** Data set by the admin middleware for the handlers. */
export interface AdminData extends Record<string, unknown> {
  user: AdminUser;
}
