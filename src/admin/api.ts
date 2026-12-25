/** Thin client for the admin API. Same-origin, so the browser sends the Access cookie. */

export class ApiError extends Error {
  constructor(public status: number, message: string, public fields: Record<string, string> = {}) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, headers: { accept: 'application/json' }, credentials: 'same-origin' };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)['content-type'] = 'application/json';
  }
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ApiError(0, 'You seem to be offline. Check your connection and try again.');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.detail ?? `Request failed (${res.status}).`, data.fields ?? {});
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  del: (path: string) => request<void>('DELETE', path),
};

export interface Media {
  id: string;
  url: string;
  filename: string;
  originalName: string | null;
  contentType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  defaultAlt: string | null;
  createdAt: string;
}

export interface EntrySummary {
  id: string;
  slug: string;
  title: string;
  status: 'DRAFT' | 'PUBLISHED';
  sortOrder: number;
  updatedAt: string;
  updatedBy: string | null;
  thumbnailUrl: string | null;
}

export interface Entry {
  id: string | null;
  collection: string;
  slug: string;
  title: string;
  status: 'DRAFT' | 'PUBLISHED';
  data: Record<string, unknown>;
  body: string | null;
  version: number;
  updatedAt?: string;
  updatedBy?: string | null;
  media: Record<string, Media>;
}

export interface PublishStatus {
  hookConfigured: boolean;
  pendingChanges: number;
  lastPublish: { at: string; by: string | null; ok: boolean; message: string | null } | null;
  message?: string;
}

export interface Me { email: string; role: 'owner' | 'editor' }

/** Uploads one photo, sending its pixel size measured in the browser. */
export async function uploadPhoto(file: File, alt = ''): Promise<Media> {
  const form = new FormData();
  form.append('file', file);
  if (alt) form.append('alt', alt);
  try {
    const bmp = await createImageBitmap(file);
    form.append('width', String(bmp.width));
    form.append('height', String(bmp.height));
    bmp.close();
  } catch {
    /* unknown size is fine */
  }
  return api.post<Media>('/api/admin/media', form);
}

export const fmtDate = (iso?: string | null) =>
  iso ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)) : '';
