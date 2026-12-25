import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { HashRouter, Link, NavLink, Navigate, Route, Routes, useNavigate, useParams } from 'react-router';
import { collections, getCollection, type CollectionDef } from '../lib/cms/schema';
import { validateEntry } from '../lib/cms/validate';
import { api, ApiError, fmtDate, type Entry, type EntrySummary, type Me, type Media, type PublishStatus } from './api';
import { FieldsForm, MarkdownField, type FieldCtx } from './fields';
import { MediaGrid } from './MediaPicker';
import { Button, ErrorNote, Spinner, StatusChip, ToastProvider, useToast } from './ui';

export default function AdminApp() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { api.get<Me>('/api/admin/me').then(setMe).catch((e: ApiError) => setError(e.message)); }, []);

  if (error) return <div className="mx-auto max-w-lg p-10"><h1 className="text-h3">Studio admin</h1><div className="mt-6"><ErrorNote message={error} /></div></div>;
  if (!me) return <div className="p-10"><Spinner label="Signing in…" /></div>;
  return (
    <ToastProvider>
      <HashRouter>
        <Layout me={me}>
          <Routes>
            <Route path="/" element={<Overview me={me} />} />
            <Route path="/media" element={<MediaPage />} />
            <Route path="/c/:collection" element={<CollectionRoute me={me} />} />
            <Route path="/c/:collection/:id" element={<EditorRoute me={me} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Layout>
      </HashRouter>
    </ToastProvider>
  );
}

/* ------------------------------------------------------------------ */
function Layout({ me, children }: { me: Me; children: ReactNode }) {
  const groups = ['Website', 'Pages', 'Settings'] as const;
  const link = ({ isActive }: { isActive: boolean }) =>
    `block rounded-sm px-3 py-1.5 text-sm ${isActive ? 'bg-ink text-paper' : 'hover:bg-ink/5'}`;
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
      <a href="#admin-main" className="skip-link">Skip to content</a>
      <aside className="border-b border-line bg-surface p-4 md:min-h-dvh md:border-b-0 md:border-r">
        <Link to="/" className="font-display text-xl">Studio admin</Link>
        <nav aria-label="Admin" className="mt-6 flex flex-col gap-5">
          {groups.map((g) => (
            <div key={g}>
              <p className="eyebrow mb-1.5 px-3">{g}</p>
              <ul>
                {collections.filter((c) => c.group === g && (!c.ownerOnly || me.role === 'owner')).map((c) => (
                  <li key={c.name}><NavLink to={`/c/${c.name}`} className={link}>{c.label}</NavLink></li>
                ))}
                {g === 'Website' && <li><NavLink to="/media" className={link}>Photo library</NavLink></li>}
              </ul>
            </div>
          ))}
        </nav>
        <div className="mt-8 border-t border-line pt-4 text-xs text-muted">
          <p className="truncate" title={me.email}>{me.email}</p>
          <p>{me.role === 'owner' ? 'Owner' : 'Editor'}</p>
          <p className="mt-2 flex gap-3">
            <a href="/" target="_blank" rel="noopener" className="underline underline-offset-2">View site</a>
            <a href="/cdn-cgi/access/logout" className="underline underline-offset-2">Sign out</a>
          </p>
        </div>
      </aside>
      <div className="min-w-0">
        <PublishBar me={me} />
        <main id="admin-main" tabIndex={-1} className="mx-auto max-w-7xl p-5 outline-none md:p-8">{children}</main>
      </div>
    </div>
  );
}

function PublishBar({ me }: { me: Me }) {
  const [status, setStatus] = useState<PublishStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const load = useCallback(() => api.get<PublishStatus>('/api/admin/publish').then(setStatus).catch(() => {}), []);
  useEffect(() => {
    load();
    const t = setInterval(load, 20000);
    window.addEventListener('admin:changed', load);
    return () => { clearInterval(t); window.removeEventListener('admin:changed', load); };
  }, [load]);
  return (
    <div className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-paper/95 px-5 py-3 backdrop-blur md:px-8">
      <p className="text-sm text-muted" aria-live="polite">
        {status == null ? '' : status.pendingChanges > 0
          ? `${status.pendingChanges} ${status.pendingChanges === 1 ? 'change' : 'changes'} not on the live website yet`
          : 'The live website is up to date'}
        {status?.lastPublish && <span className="hidden sm:inline"> · last published {fmtDate(status.lastPublish.at)}</span>}
      </p>
      {me.role === 'owner' && (
        <Button variant="primary" disabled={busy} onClick={async () => {
          setBusy(true);
          try { const r = await api.post<PublishStatus>('/api/admin/publish'); setStatus(r); toast(r.message ?? 'Publishing'); }
          catch (e) { toast((e as Error).message, 'error'); }
          finally { setBusy(false); }
        }}>{busy ? 'Publishing…' : 'Publish website'}</Button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
function Overview({ me }: { me: Me }) {
  return (
    <div>
      <h1 className="text-h2">Welcome back.</h1>
      <p className="mt-3 max-w-prose text-muted">Edit any section on the left. Changes are saved here first; press <strong>Publish website</strong> when you’re ready for them to go live (it takes about 1–2 minutes).</p>
      <ul className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {collections.filter((c) => !c.ownerOnly || me.role === 'owner').map((c) => (
          <li key={c.name}>
            <Link to={`/c/${c.name}`} className="block rounded-sm border border-line p-4 hover:border-ink">
              <span className="eyebrow">{c.group}</span>
              <span className="mt-1 block font-medium">{c.label}</span>
              {c.description && <span className="mt-1 block text-xs text-muted">{c.description}</span>}
            </Link>
          </li>
        ))}
        <li><Link to="/media" className="block rounded-sm border border-line p-4 hover:border-ink"><span className="eyebrow">Website</span><span className="mt-1 block font-medium">Photo library</span></Link></li>
      </ul>
    </div>
  );
}

function MediaPage() {
  return (
    <div>
      <h1 className="text-h2">Photo library</h1>
      <p className="mt-3 max-w-prose text-muted">Every photo used on the website. A default description fills in the alt text when you pick a photo; you can still change it per use.</p>
      <div className="mt-8"><MediaGrid onChanged={() => window.dispatchEvent(new Event('admin:changed'))} /></div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
function CollectionRoute({ me }: { me: Me }) {
  const { collection = '' } = useParams();
  const c = getCollection(collection);
  if (!c) return <ErrorNote message="This section does not exist." />;
  if (c.ownerOnly && me.role !== 'owner') return <ErrorNote message="Only the site owner can change this section." />;
  if (c.kind === 'single') return <Editor key={c.name} c={c} id="_single" />;
  return <CollectionList key={c.name} c={c} />;
}

function EditorRoute({ me }: { me: Me }) {
  const { collection = '', id = '' } = useParams();
  const c = getCollection(collection);
  if (!c) return <ErrorNote message="This section does not exist." />;
  if (c.ownerOnly && me.role !== 'owner') return <ErrorNote message="Only the site owner can change this section." />;
  return <Editor key={`${c.name}/${id}`} c={c} id={id} />;
}

function CollectionList({ c }: { c: CollectionDef }) {
  const [items, setItems] = useState<EntrySummary[] | null>(null);
  const [error, setError] = useState('');
  const toast = useToast();
  useEffect(() => { api.get<EntrySummary[]>(`/api/admin/content/${c.name}`).then(setItems).catch((e) => setError(e.message)); }, [c.name]);

  async function move(i: number, d: number) {
    if (!items) return;
    const next = [...items];
    const [x] = next.splice(i, 1);
    next.splice(i + d, 0, x);
    setItems(next);
    try {
      await api.post(`/api/admin/content/${c.name}/reorder`, { ids: next.map((e) => e.id) });
      window.dispatchEvent(new Event('admin:changed'));
    } catch (e) { toast((e as Error).message, 'error'); }
  }

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-h2">{c.label}</h1>
          {c.description && <p className="mt-2 max-w-prose text-sm text-muted">{c.description}</p>}
        </div>
        <Link to={`/c/${c.name}/new`} className="btn btn-primary">+ New {(c.labelSingular ?? 'item').toLowerCase()}</Link>
      </div>
      {error && <div className="mt-6"><ErrorNote message={error} /></div>}
      {!items ? <Spinner /> : items.length === 0 ? (
        <p className="mt-10 text-muted">Nothing here yet.</p>
      ) : (
        <ol className="mt-8 divide-y divide-line border-y border-line">
          {items.map((e, i) => (
            <li key={e.id} className="flex items-center gap-4 py-3">
              {c.imageField && (e.thumbnailUrl
                ? <img src={e.thumbnailUrl} alt="" className="size-14 shrink-0 rounded-sm bg-surface object-cover" />
                : <span className="size-14 shrink-0 rounded-sm bg-surface" />)}
              <div className="min-w-0 flex-1">
                <Link to={`/c/${c.name}/${e.id}`} className="block truncate font-medium hover:underline">{e.title}</Link>
                <p className="text-xs text-muted">Updated {fmtDate(e.updatedAt)}{e.updatedBy ? ` by ${e.updatedBy}` : ''}</p>
              </div>
              <StatusChip status={e.status} />
              {c.orderField && (
                <span className="flex shrink-0 gap-1">
                  <Button variant="quiet" className="!min-h-9 !px-2.5" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move “${e.title}” up`}>↑</Button>
                  <Button variant="quiet" className="!min-h-9 !px-2.5" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label={`Move “${e.title}” down`}>↓</Button>
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/** Collections whose entries have their own page on the site (the slug is part of the URL). */
const PAGE_PREFIX: Record<string, string> = { portfolio: '/portfolio/', blog: '/journal/' };

function Editor({ c, id }: { c: CollectionDef; id: string }) {
  const isNew = id === 'new';
  const navigate = useNavigate();
  const toast = useToast();
  const [entry, setEntry] = useState<Entry | null>(null);
  const [data, setData] = useState<Record<string, unknown>>({});
  const [body, setBody] = useState('');
  const [slug, setSlug] = useState('');
  const [media, setMedia] = useState<Record<string, Media>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (isNew) {
      setEntry({ id: null, collection: c.name, slug: '', title: '', status: 'DRAFT', data: {}, body: null, version: 0, media: {} });
      return;
    }
    api.get<Entry>(`/api/admin/content/${c.name}/${id}`).then((e) => {
      setEntry(e);
      setData(e.data);
      setBody(e.body ?? '');
      setSlug(e.slug);
      setMedia(e.media);
    }).catch((e) => setLoadError(e.message));
  }, [c.name, id, isNew]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirty]);

  const ctx: FieldCtx = useMemo(() => ({ errors, media, addMedia: (m) => setMedia((cur) => ({ ...cur, [m.id]: m })) }), [errors, media]);

  function focusFirstError() {
    requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  }

  async function save(status: 'DRAFT' | 'PUBLISHED') {
    const local = validateEntry(c, data, body);
    if (status === 'PUBLISHED' && Object.keys(local.errors).length) {
      setErrors(local.errors);
      toast('Some fields need attention before publishing.', 'error');
      focusFirstError();
      return;
    }
    setSaving(true);
    setErrors({});
    const payload = { slug: c.kind === 'list' ? slug : undefined, data, body, status, version: entry?.version };
    try {
      const saved = isNew
        ? await api.post<Entry>(`/api/admin/content/${c.name}`, payload)
        : await api.put<Entry>(`/api/admin/content/${c.name}/${id}`, payload);
      setEntry(saved);
      setData(saved.data);
      setBody(saved.body ?? '');
      setSlug(saved.slug);
      setMedia((m) => ({ ...m, ...saved.media }));
      setDirty(false);
      toast(status === 'PUBLISHED' ? 'Saved and marked for publishing' : 'Draft saved');
      window.dispatchEvent(new Event('admin:changed'));
      if (isNew) navigate(`/c/${c.name}/${saved.id}`, { replace: true });
    } catch (e) {
      const err = e as ApiError;
      setErrors(err.fields ?? {});
      toast(err.message, 'error');
      focusFirstError();
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!entry?.id || !confirm(`Delete “${entry.title}”? This cannot be undone.`)) return;
    try {
      await api.del(`/api/admin/content/${c.name}/${entry.id}`);
      toast('Deleted');
      window.dispatchEvent(new Event('admin:changed'));
      navigate(`/c/${c.name}`);
    } catch (e) { toast((e as Error).message, 'error'); }
  }

  if (loadError) return <ErrorNote message={loadError} />;
  if (!entry) return <Spinner />;
  const errorCount = Object.keys(errors).length;

  return (
    <form ref={formRef} onSubmit={(e) => { e.preventDefault(); save(entry.status); }} onChange={() => setDirty(true)} noValidate>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          {c.kind === 'list' && <Link to={`/c/${c.name}`} className="text-sm text-muted hover:text-ink">← {c.label}</Link>}
          <h1 className="mt-2 text-h2">{isNew ? `New ${(c.labelSingular ?? 'item').toLowerCase()}` : entry.title || c.label}</h1>
          <p className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted">
            {!isNew && <StatusChip status={entry.status} />}
            {entry.updatedAt && <span>Saved {fmtDate(entry.updatedAt)}{entry.updatedBy ? ` by ${entry.updatedBy}` : ''}</span>}
            {dirty && <span className="font-medium text-accent">Unsaved changes</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {c.kind === 'list' && !isNew && <Button variant="danger" onClick={remove}>Delete</Button>}
          <Button onClick={() => save('DRAFT')} disabled={saving}>{entry.status === 'PUBLISHED' ? 'Unpublish (save as draft)' : 'Save draft'}</Button>
          <Button variant="primary" onClick={() => save('PUBLISHED')} disabled={saving}>{saving ? 'Saving…' : 'Save & publish'}</Button>
        </div>
      </div>

      {errorCount > 0 && (
        <div className="mt-6"><ErrorNote message={`${errorCount} ${errorCount === 1 ? 'field needs' : 'fields need'} attention — marked below.`} /></div>
      )}

      <div className="mt-8 flex flex-col gap-6 rounded-sm border border-line bg-paper p-5 md:p-8">
        {PAGE_PREFIX[c.name] && !isNew && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="f-slug" className="text-sm font-medium">Web address</label>
            <div className="flex items-center gap-1 text-sm">
              <span className="text-muted">{PAGE_PREFIX[c.name]}</span>
              <input id="f-slug" className="w-full max-w-sm rounded-sm border border-muted/60 bg-paper px-3 py-2" value={slug}
                aria-invalid={errors.slug ? true : undefined} onChange={(e) => setSlug(e.target.value)} />
            </div>
            {errors.slug ? <p className="text-sm font-medium text-accent">{errors.slug}</p> : <p className="text-xs text-muted">Changing this breaks links already shared. Leave it unless you need to.</p>}
          </div>
        )}
        <FieldsForm fields={c.fields} data={data} prefix="" ctx={ctx} onChange={(d) => { setData(d); setDirty(true); }} />
        {c.body && (
          <MarkdownField id="f-body" label={c.body.label} required={c.body.required} error={errors.body} value={body} onChange={(v) => { setBody(v); setDirty(true); }} />
        )}
      </div>
    </form>
  );
}
