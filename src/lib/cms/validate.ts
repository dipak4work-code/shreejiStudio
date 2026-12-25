/**
 * Validates entry data against the schema and returns a cleaned copy: unknown fields are
 * dropped, strings trimmed, empty optional values removed, defaults filled in. Errors are
 * keyed by path (e.g. "gallery[2].alt") with plain-language messages. Runs on the server
 * (the gatekeeper) and in the admin (instant feedback).
 */
import type { CollectionDef, FieldDef } from './schema';

export const MIN_ALT_LENGTH = 8;

export interface ValidationResult {
  data: Record<string, unknown>;
  body: string | null;
  errors: Record<string, string>;
}

export interface ValidationContext {
  /** Does this media id exist? (Server checks the database; the admin can skip.) */
  mediaExists?: (id: string) => boolean;
  /** Does this entry exist? (collection, slug) */
  entryExists?: (collection: string, slug: string) => boolean;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const label = (f: FieldDef) => f.label ?? f.name;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateEntry(c: CollectionDef, data: unknown, body: unknown, ctx: ValidationContext = {}): ValidationResult {
  const errors: Record<string, string> = {};
  const setErr = (path: string, msg: string) => { if (!(path in errors)) errors[path] = msg; };

  const require = (f: FieldDef, path: string) => { if (f.required) setErr(path, `${label(f)} is required.`); };

  const str = (f: FieldDef, raw: unknown, path: string): string | undefined => {
    let s = raw == null ? '' : String(raw).trim();
    if (!s) {
      if (typeof f.default === 'string') return f.default;
      require(f, path);
      return undefined;
    }
    if (f.min != null && s.length < f.min) setErr(path, `${label(f)} needs at least ${f.min} characters.`);
    if (f.max != null && s.length > f.max) setErr(path, `${label(f)} must be ${f.max} characters or fewer (now ${s.length}).`);
    if (f.pattern && !new RegExp(f.pattern).test(s)) setErr(path, f.patternMessage ?? `${label(f)} is not in the expected format.`);
    return s;
  };

  const image = (f: FieldDef, raw: unknown, path: string): Obj | undefined => {
    if (!isObj(raw) || !raw.mediaId) { require(f, path); return undefined; }
    const id = String(raw.mediaId);
    if (!UUID_RE.test(id)) { setErr(path, `Please choose a photo for ${label(f)}.`); return undefined; }
    if (ctx.mediaExists && !ctx.mediaExists(id)) setErr(path, `The photo for ${label(f)} no longer exists. Please choose another.`);
    const alt = raw.alt == null ? '' : String(raw.alt).trim();
    if (alt.length < MIN_ALT_LENGTH) setErr(`${path}.alt`, `Describe the photo for people who can’t see it (at least ${MIN_ALT_LENGTH} characters).`);
    const out: Obj = { mediaId: id, alt };
    const caption = raw.caption == null ? '' : String(raw.caption).trim();
    if (caption) out.caption = caption;
    return out;
  };

  const object = (fields: FieldDef[], input: Obj, prefix: string): Obj => {
    const out: Obj = {};
    for (const f of fields) {
      const v = field(f, input[f.name], prefix + f.name);
      if (v !== undefined) out[f.name] = v;
    }
    return out;
  };

  const isEmptyObj = (o: Obj) =>
    Object.values(o).every((v) => v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && v.length === 0));

  const field = (f: FieldDef, raw: unknown, path: string): unknown => {
    switch (f.type) {
      case 'string':
      case 'text':
      case 'markdown':
        return str(f, raw, path);
      case 'number': {
        if (raw === '' || raw == null) { require(f, path); return undefined; }
        const n = typeof raw === 'number' ? raw : Number(raw);
        if (!Number.isFinite(n)) { setErr(path, `${label(f)} must be a number.`); return undefined; }
        return n;
      }
      case 'boolean':
        return typeof raw === 'boolean' ? raw : typeof f.default === 'boolean' ? f.default : false;
      case 'select': {
        let s = raw == null || raw === '' ? undefined : String(raw);
        if (s === undefined && typeof f.default === 'string') s = f.default;
        if (s === undefined) { require(f, path); return undefined; }
        if (!f.options?.some((o) => o.value === s)) setErr(path, `Please choose one of the options for ${label(f)}.`);
        return s;
      }
      case 'date': {
        let s = raw == null ? '' : String(raw).trim();
        if (!s) { require(f, path); return undefined; }
        s = s.slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`))) setErr(path, `${label(f)} must be a date.`);
        return s;
      }
      case 'image':
        return image(f, raw, path);
      case 'relation': {
        const s = raw == null ? '' : String(raw).trim();
        if (!s) { require(f, path); return undefined; }
        if (ctx.entryExists && f.collection && !ctx.entryExists(f.collection, s)) setErr(path, `The linked item for ${label(f)} no longer exists.`);
        return s;
      }
      case 'list': {
        const input = Array.isArray(raw) ? raw : [];
        const out: unknown[] = [];
        input.forEach((item, i) => {
          const p = `${path}[${i}]`;
          let v: unknown;
          if (f.item?.type === 'string') v = item == null || !String(item).trim() ? undefined : String(item).trim();
          else if (f.item?.type === 'image') v = image({ name: f.name, label: label(f), type: 'image', required: true }, item, p);
          else if (f.item?.type === 'object') v = isObj(item) ? object(f.item.fields ?? [], item, `${p}.`) : undefined;
          if (v !== undefined) out.push(v);
        });
        const min = f.min ?? (f.required ? 1 : 0);
        if (out.length < min) setErr(path, `${label(f)} needs at least ${min}.`);
        if (f.max != null && out.length > f.max) setErr(path, `${label(f)} can have at most ${f.max}.`);
        return out;
      }
      case 'object': {
        if (!isObj(raw) || isEmptyObj(raw)) {
          if (!f.required) return undefined;
          return object(f.fields ?? [], {}, `${path}.`);
        }
        const out = object(f.fields ?? [], raw, `${path}.`);
        return Object.keys(out).length === 0 && !f.required ? undefined : out;
      }
    }
  };

  const clean = object(c.fields, isObj(data) ? data : {}, '');
  let cleanBody: string | null = typeof body === 'string' && body.trim() ? body.trim() : null;
  if (c.body) {
    if (c.body.required && !cleanBody) setErr('body', `${c.body.label} is required.`);
  } else {
    cleanBody = null;
  }
  return { data: clean, body: cleanBody, errors };
}

/** Collects every mediaId used in entry data (to check existence and usage). */
export function mediaIdsIn(value: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => mediaIdsIn(v, out));
  else if (isObj(value)) {
    if (typeof value.mediaId === 'string') out.add(value.mediaId);
    Object.values(value).forEach((v) => mediaIdsIn(v, out));
  }
  return out;
}
