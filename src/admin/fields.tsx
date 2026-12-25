/** Form controls generated from the content schema. */
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { useEffect, useId, useState, type ReactNode } from 'react';
import type { FieldDef, ImageValue } from '../lib/cms/schema';
import { api, type EntrySummary, type Media } from './api';
import { MediaPickerDialog } from './MediaPicker';
import { Button } from './ui';

export interface FieldCtx {
  errors: Record<string, string>;
  media: Record<string, Media>;
  addMedia: (m: Media) => void;
}

const input = 'w-full rounded-sm border border-muted/60 bg-paper px-3 py-2 text-sm hover:border-ink aria-[invalid=true]:border-accent';

function Shell({ id, label, required, hint, error, children, counter }: { id: string; label: string; required?: boolean; hint?: string; error?: string; children: ReactNode; counter?: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium">
          {label} {required ? <span aria-hidden="true" className="text-accent">*</span> : <span className="font-normal text-muted">(optional)</span>}
        </label>
        {counter}
      </div>
      {children}
      {hint && <p id={`${id}-hint`} className="text-xs text-muted">{hint}</p>}
      {error && <p id={`${id}-error`} className="text-sm font-medium text-accent">{error}</p>}
    </div>
  );
}

const describedBy = (id: string, hint?: string, error?: string) => [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;

export function FieldInput({ field, value, onChange, path, ctx }: { field: FieldDef; value: unknown; onChange: (v: unknown) => void; path: string; ctx: FieldCtx }) {
  const id = `f-${path.replace(/[^\w-]/g, '_')}`;
  const error = ctx.errors[path];
  const label = field.label ?? field.name;
  const common = { id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy(id, field.hint, error) } as const;
  const str = typeof value === 'string' ? value : value == null ? '' : String(value);
  const counter = field.max ? <span className={`text-xs tabular-nums ${str.length > field.max ? 'text-accent' : 'text-muted'}`}>{str.length}/{field.max}</span> : null;

  switch (field.type) {
    case 'string':
      return <Shell id={id} label={label} required={field.required} hint={field.hint} error={error} counter={counter}><input {...common} className={input} value={str} onChange={(e) => onChange(e.target.value)} /></Shell>;
    case 'text':
      return <Shell id={id} label={label} required={field.required} hint={field.hint} error={error} counter={counter}><textarea {...common} className={`${input} min-h-24`} rows={3} value={str} onChange={(e) => onChange(e.target.value)} /></Shell>;
    case 'markdown':
      return <MarkdownField id={id} label={label} required={field.required} hint={field.hint} error={error} value={str} onChange={onChange} />;
    case 'number':
      return <Shell id={id} label={label} required={field.required} hint={field.hint} error={error}><input {...common} type="number" step="any" className={input} value={str} onChange={(e) => onChange(e.target.value === '' ? '' : Number(e.target.value))} /></Shell>;
    case 'date':
      return <Shell id={id} label={label} required={field.required} hint={field.hint} error={error}><input {...common} type="date" className={`${input} max-w-xs`} value={str.slice(0, 10)} onChange={(e) => onChange(e.target.value)} /></Shell>;
    case 'boolean':
      return (
        <div className="flex items-start gap-3">
          <input id={id} type="checkbox" className="mt-0.5 size-5 accent-[var(--c-accent)]" checked={value === true} onChange={(e) => onChange(e.target.checked)} aria-describedby={describedBy(id, field.hint, error)} />
          <div>
            <label htmlFor={id} className="text-sm font-medium">{label}</label>
            {field.hint && <p id={`${id}-hint`} className="text-xs text-muted">{field.hint}</p>}
          </div>
        </div>
      );
    case 'select':
      return (
        <Shell id={id} label={label} required={field.required} hint={field.hint} error={error}>
          <select {...common} className={`${input} max-w-sm`} value={str} onChange={(e) => onChange(e.target.value)}>
            <option value="">Choose…</option>
            {field.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </Shell>
      );
    case 'relation':
      return <RelationField id={id} field={field} value={str} onChange={onChange} error={error} />;
    case 'image':
      return <ImageField id={id} label={label} required={field.required} hint={field.hint} value={value as ImageValue | undefined} onChange={onChange} path={path} ctx={ctx} />;
    case 'object':
      return <ObjectField field={field} value={value} onChange={onChange} path={path} ctx={ctx} />;
    case 'list':
      return <ListField field={field} value={value} onChange={onChange} path={path} ctx={ctx} />;
  }
}

/** Long-form and grouped fields take the full row; short ones share a row 2–3 across. */
function isWide(f: FieldDef): boolean {
  if (f.type === 'list') return f.item?.type !== 'string';
  return f.type === 'text' || f.type === 'markdown' || f.type === 'image' || f.type === 'object';
}

export function FieldsForm({ fields, data, onChange, prefix, ctx }: { fields: FieldDef[]; data: Record<string, unknown>; onChange: (d: Record<string, unknown>) => void; prefix: string; ctx: FieldCtx }) {
  return (
    <div className="@container">
      <div className="grid grid-cols-1 items-start gap-x-6 gap-y-6 @2xl:grid-cols-2 @4xl:grid-cols-3">
        {fields.map((f) => (
          <div key={f.name} className={isWide(f) ? 'col-span-full' : 'min-w-0'}>
            <FieldInput field={f} value={data[f.name]} path={prefix + f.name} ctx={ctx} onChange={(v) => onChange({ ...data, [f.name]: v })} />
          </div>
        ))}
      </div>
    </div>
  );
}

function ObjectField({ field, value, onChange, path, ctx }: { field: FieldDef; value: unknown; onChange: (v: unknown) => void; path: string; ctx: FieldCtx }) {
  const obj = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const hasError = Object.keys(ctx.errors).some((k) => k.startsWith(`${path}.`));
  const [open, setOpen] = useState(!field.collapsed || hasError);
  useEffect(() => { if (hasError) setOpen(true); }, [hasError]);
  return (
    <fieldset className="rounded-sm border border-line p-4">
      <legend className="px-1 text-sm font-semibold">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="inline-flex items-center gap-2">
          <span aria-hidden="true">{open ? '−' : '+'}</span> {field.label ?? field.name}
          {!field.required && <span className="font-normal text-muted">(optional)</span>}
        </button>
      </legend>
      {open && <div className="pt-2"><FieldsForm fields={field.fields ?? []} data={obj} onChange={onChange} prefix={`${path}.`} ctx={ctx} /></div>}
    </fieldset>
  );
}

function ListField({ field, value, onChange, path, ctx }: { field: FieldDef; value: unknown; onChange: (v: unknown) => void; path: string; ctx: FieldCtx }) {
  const items = Array.isArray(value) ? value : [];
  const kind = field.item?.type ?? 'string';
  const error = ctx.errors[path];
  const label = field.label ?? field.name;
  const [picking, setPicking] = useState(false);
  const move = (i: number, d: number) => {
    const next = [...items];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    onChange(next);
  };
  const add = () => onChange([...items, kind === 'string' ? '' : {}]);
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id={headingId} className="font-sans text-sm font-medium tracking-normal">
          {label} {field.required ? <span aria-hidden="true" className="text-accent">*</span> : <span className="font-normal text-muted">(optional)</span>}
        </h3>
        <span className="text-xs text-muted">{items.length}{field.max ? ` / ${field.max}` : ''}</span>
      </div>
      {field.hint && <p className="text-xs text-muted">{field.hint}</p>}
      {kind === 'string' ? (
        <ol className="flex flex-col gap-2">
          {items.map((item, i) => (
            <li key={i} className="flex items-center gap-1">
              <input aria-label={`${label} ${i + 1}`} className={input} value={String(item ?? '')} onChange={(e) => onChange(items.map((x, j) => (j === i ? e.target.value : x)))} />
              <Button variant="quiet" className="!min-h-8 !px-2" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move item ${i + 1} up`}>↑</Button>
              <Button variant="quiet" className="!min-h-8 !px-2" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label={`Move item ${i + 1} down`}>↓</Button>
              <Button variant="quiet" className="!min-h-8 !px-2 text-accent" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label={`Remove item ${i + 1}`}>✕</Button>
            </li>
          ))}
        </ol>
      ) : (
      <ol className={kind === 'image' ? 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3' : 'grid gap-3 @container'}>
        {items.map((item, i) => (
          <li key={i} className="rounded-sm border border-line p-3">
            <div className="mb-2 flex items-center justify-between gap-2 text-xs text-muted">
              <span>{kind === 'object' && field.item?.titleField && (item as Record<string, unknown>)?.[field.item.titleField] ? String((item as Record<string, unknown>)[field.item.titleField]) : `Item ${i + 1}`}</span>
              <span className="flex gap-1">
                <Button variant="quiet" className="!min-h-8 !px-2" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move item ${i + 1} up`}>↑</Button>
                <Button variant="quiet" className="!min-h-8 !px-2" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label={`Move item ${i + 1} down`}>↓</Button>
                <Button variant="quiet" className="!min-h-8 !px-2 text-accent" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label={`Remove item ${i + 1}`}>Remove</Button>
              </span>
            </div>
            {kind === 'image' && (
              <ImageField id={`f-${path}-${i}`.replace(/[^\w-]/g, '_')} label={`Photo ${i + 1}`} required value={item as ImageValue} path={`${path}[${i}]`} ctx={ctx}
                onChange={(v) => onChange(items.map((x, j) => (j === i ? v : x)))} />
            )}
            {kind === 'object' && (
              <FieldsForm fields={field.item?.fields ?? []} data={(item ?? {}) as Record<string, unknown>} prefix={`${path}[${i}].`} ctx={ctx}
                onChange={(v) => onChange(items.map((x, j) => (j === i ? v : x)))} />
            )}
          </li>
        ))}
      </ol>
      )}
      {(!field.max || items.length < field.max) && (
        <div>
          {kind === 'image' ? (
            <>
              <Button onClick={() => setPicking(true)}>+ Add photo</Button>
              <MediaPickerDialog open={picking} onClose={() => setPicking(false)} onPick={(m) => { ctx.addMedia(m); onChange([...items, { mediaId: m.id, alt: m.defaultAlt ?? '' }]); }} />
            </>
          ) : (
            <Button onClick={add}>+ Add {kind === 'string' ? 'item' : label.toLowerCase().replace(/s$/, '')}</Button>
          )}
        </div>
      )}
      {error && <p className="text-sm font-medium text-accent">{error}</p>}
    </section>
  );
}

function ImageField({ id, label, required, hint, value, onChange, path, ctx }: { id: string; label: string; required?: boolean; hint?: string; value?: ImageValue; onChange: (v: unknown) => void; path: string; ctx: FieldCtx }) {
  const [picking, setPicking] = useState(false);
  const m = value?.mediaId ? ctx.media[value.mediaId] : undefined;
  const error = ctx.errors[path];
  const altError = ctx.errors[`${path}.alt`];
  const alt = value?.alt ?? '';
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium" id={`${id}-label`}>
        {label} {required ? <span aria-hidden="true" className="text-accent">*</span> : <span className="font-normal text-muted">(optional)</span>}
      </span>
      <div className="flex gap-3">
        {m ? (
          <img src={m.url} alt="" className="size-24 shrink-0 rounded-sm bg-surface object-cover" />
        ) : (
          <div className="grid size-24 shrink-0 place-items-center rounded-sm border border-dashed border-line text-xs text-muted">No photo</div>
        )}
        <div className="flex flex-1 flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setPicking(true)} aria-describedby={`${id}-label`}>{m ? 'Change photo' : 'Choose photo'}</Button>
            {value?.mediaId && !required && <Button variant="quiet" onClick={() => onChange(undefined)}>Remove</Button>}
          </div>
          {value?.mediaId && (
            <>
              <label htmlFor={`${id}-alt`} className="text-xs font-medium">Description (alt text) <span aria-hidden="true" className="text-accent">*</span></label>
              <input id={`${id}-alt`} className={input} value={alt} aria-invalid={altError ? true : undefined} aria-describedby={altError ? `${id}-alt-error` : `${id}-alt-hint`}
                onChange={(e) => onChange({ ...value, alt: e.target.value })} placeholder="e.g. Bride and groom laughing under an oak tree" />
              {altError ? <p id={`${id}-alt-error`} className="text-sm font-medium text-accent">{altError}</p> : <p id={`${id}-alt-hint`} className="text-xs text-muted">Describe what is in the photo for people who can’t see it. Also helps Google.</p>}
            </>
          )}
        </div>
      </div>
      {hint && <p className="text-xs text-muted">{hint}</p>}
      {error && <p className="text-sm font-medium text-accent">{error}</p>}
      <MediaPickerDialog open={picking} onClose={() => setPicking(false)}
        onPick={(picked) => { ctx.addMedia(picked); onChange({ mediaId: picked.id, alt: alt || picked.defaultAlt || '', ...(value?.caption ? { caption: value.caption } : {}) }); }} />
    </div>
  );
}

function RelationField({ id, field, value, onChange, error }: { id: string; field: FieldDef; value: string; onChange: (v: unknown) => void; error?: string }) {
  const [options, setOptions] = useState<EntrySummary[]>([]);
  useEffect(() => { if (field.collection) api.get<EntrySummary[]>(`/api/admin/content/${field.collection}`).then(setOptions).catch(() => {}); }, [field.collection]);
  return (
    <Shell id={id} label={field.label ?? field.name} required={field.required} hint={field.hint} error={error}>
      <select id={id} className={`${input} max-w-md`} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={error ? true : undefined}>
        <option value="">None</option>
        {options.map((o) => <option key={o.id} value={o.slug}>{o.title}{o.status === 'DRAFT' ? ' (draft)' : ''}</option>)}
      </select>
    </Shell>
  );
}

export function MarkdownField({ id, label, required, hint, error, value, onChange }: { id: string; label: string; required?: boolean; hint?: string; error?: string; value: string; onChange: (v: string) => void }) {
  const [preview, setPreview] = useState(false);
  return (
    <Shell id={id} label={label} required={required} hint={hint ?? 'Markdown: ## Heading, **bold**, *italic*, - list, [link](https://…)'} error={error}
      counter={<button type="button" className="text-xs underline underline-offset-2" onClick={() => setPreview(!preview)} aria-pressed={preview}>{preview ? 'Edit' : 'Preview'}</button>}>
      {preview ? (
        <div className="prose min-h-40 rounded-sm border border-line p-4 !text-base" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(marked.parse(value || '', { async: false }) as string) }} />
      ) : (
        <textarea id={id} className={`${input} min-h-60 font-mono text-[13px] leading-relaxed`} value={value} onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined} aria-describedby={describedBy(id, 'x', error)} />
      )}
    </Shell>
  );
}
