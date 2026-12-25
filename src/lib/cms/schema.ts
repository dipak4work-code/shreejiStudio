/**
 * The website's content model for the admin panel (schema.json). Shared by the
 * API (validation, functions/) and the admin UI (forms, src/admin/).
 */
import raw from './schema.json';

export type FieldType = 'string' | 'text' | 'markdown' | 'number' | 'boolean' | 'select' | 'date' | 'image' | 'relation' | 'list' | 'object';

export interface Option { value: string; label: string }

export interface FieldDef {
  name: string;
  label?: string;
  type: FieldType;
  required?: boolean;
  hint?: string;
  min?: number;
  max?: number;
  pattern?: string;
  patternMessage?: string;
  options?: Option[];
  fields?: FieldDef[];
  item?: { type: 'string' | 'image' | 'object'; fields?: FieldDef[]; titleField?: string };
  collection?: string;
  default?: unknown;
  collapsed?: boolean;
}

export interface CollectionDef {
  name: string;
  label: string;
  labelSingular?: string;
  group: 'Website' | 'Pages' | 'Settings';
  kind: 'list' | 'single';
  description?: string;
  titleField?: string;
  imageField?: string;
  body?: { label: string; required: boolean };
  orderField?: string;
  output: { path: string; format: 'markdown' | 'json' };
  ownerOnly?: boolean;
  fields: FieldDef[];
}

/** An image value as stored: a media library id plus per-use alt text. */
export interface ImageValue { mediaId: string; alt: string; caption?: string }

type RawCollection = Omit<CollectionDef, 'fields'> & { fields?: FieldDef[]; fieldsFrom?: string; extraFields?: FieldDef[] };

function resolveOptions(fields: FieldDef[] | undefined): FieldDef[] {
  return (fields ?? []).map((f) => {
    const out = { ...f } as FieldDef & { options?: unknown };
    if ((out.options as unknown) === 'categories') out.options = raw.categories as Option[];
    if (out.fields) out.fields = resolveOptions(out.fields);
    if (out.item?.fields) out.item = { ...out.item, fields: resolveOptions(out.item.fields) };
    return out as FieldDef;
  });
}

export const collections: CollectionDef[] = (raw.collections as unknown as RawCollection[]).map((c) => {
  const groups = raw.fieldGroups as Record<string, FieldDef[]>;
  const fields = c.fieldsFrom ? [...groups[c.fieldsFrom], ...(c.extraFields ?? [])] : c.fields ?? [];
  const { fieldsFrom: _f, extraFields: _e, ...rest } = c;
  return { ...rest, fields: resolveOptions(fields) } as CollectionDef;
});

export function getCollection(name: string): CollectionDef | undefined {
  return collections.find((c) => c.name === name);
}

/** Display title for an entry, from its title field (or the collection label for single pages). */
export function entryTitle(c: CollectionDef, data: Record<string, unknown>): string {
  const t = c.titleField ? data[c.titleField] : undefined;
  return typeof t === 'string' && t.trim() ? t.trim() : c.labelSingular ?? c.label;
}

/** "Bride & Groom — Rosewood!" → "bride-groom-rosewood" */
export function slugify(s: string): string {
  const slug = s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 80)
    .replace(/-$/, '');
  return slug || 'entry';
}

export const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
