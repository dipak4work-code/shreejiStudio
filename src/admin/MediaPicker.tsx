import { useEffect, useRef, useState } from 'react';
import { api, uploadPhoto, type Media } from './api';
import { Button, ErrorNote, Spinner, useToast } from './ui';

/** Grid of library photos with search and upload. Used by the picker dialog and the Media page. */
export function MediaGrid({ onPick, onChanged }: { onPick?: (m: Media) => void; onChanged?: () => void }) {
  const [items, setItems] = useState<Media[] | null>(null);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const toast = useToast();

  const load = (query = q) =>
    api.get<Media[]>(`/api/admin/media?q=${encodeURIComponent(query)}`).then(setItems).catch((e) => setError(e.message));

  useEffect(() => { load(''); }, []);

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setError('');
    setUploading(files.length);
    const added: Media[] = [];
    for (const f of Array.from(files)) {
      try {
        added.push(await uploadPhoto(f));
      } catch (e) {
        setError(`${f.name}: ${(e as Error).message}`);
      } finally {
        setUploading((n) => n - 1);
      }
    }
    if (added.length) {
      toast(`${added.length} ${added.length === 1 ? 'photo' : 'photos'} uploaded`);
      setItems((cur) => [...added, ...(cur ?? [])]);
      onChanged?.();
      if (onPick && added.length === 1) onPick(added[0]);
    }
    if (fileInput.current) fileInput.current.value = '';
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="sr-only" htmlFor="media-search">Search photos</label>
        <input
          id="media-search"
          type="search"
          placeholder="Search by name or description"
          value={q}
          onChange={(e) => { setQ(e.target.value); load(e.target.value); }}
          className="min-h-10 flex-1 rounded-sm border border-line bg-paper px-3 text-sm"
        />
        <input ref={fileInput} id="media-upload" type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" onChange={(e) => upload(e.target.files)} />
        <Button variant="primary" onClick={() => fileInput.current?.click()} disabled={uploading > 0}>
          {uploading > 0 ? `Uploading ${uploading}…` : 'Upload photos'}
        </Button>
      </div>
      <p className="mt-2 text-xs text-muted">JPEG, PNG or WebP up to 25 MB. Around 2500 px on the long side is plenty.</p>
      {error && <div className="mt-3"><ErrorNote message={error} /></div>}
      {!items ? (
        <Spinner />
      ) : items.length === 0 ? (
        <p className="py-10 text-sm text-muted">No photos yet. Upload your first one.</p>
      ) : (
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {items.map((m) => (
            <li key={m.id}>
              {onPick ? (
                <button type="button" onClick={() => onPick(m)} className="group block w-full text-left">
                  <img src={m.url} alt="" loading="lazy" className="aspect-square w-full rounded-sm bg-surface object-cover ring-accent group-hover:ring-2 group-focus-visible:ring-2" />
                  <span className="mt-1 block truncate text-xs">{m.defaultAlt || m.filename}</span>
                </button>
              ) : (
                <MediaCard m={m} onDeleted={() => { setItems((c) => c?.filter((x) => x.id !== m.id) ?? null); onChanged?.(); }} />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function MediaCard({ m, onDeleted }: { m: Media; onDeleted: () => void }) {
  const [alt, setAlt] = useState(m.defaultAlt ?? '');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const kb = Math.round(m.sizeBytes / 1024);
  return (
    <div>
      <a href={m.url} target="_blank" rel="noopener">
        <img src={m.url} alt={m.defaultAlt ?? ''} loading="lazy" className="aspect-square w-full rounded-sm bg-surface object-cover" />
      </a>
      <p className="mt-1 truncate text-xs text-muted" title={m.filename}>
        {m.width && m.height ? `${m.width}×${m.height} · ` : ''}{kb > 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`}
      </p>
      <label className="sr-only" htmlFor={`alt-${m.id}`}>Default description for {m.filename}</label>
      <input
        id={`alt-${m.id}`}
        value={alt}
        placeholder="Default description"
        onChange={(e) => setAlt(e.target.value)}
        onBlur={() => { if (alt !== (m.defaultAlt ?? '')) api.patch(`/api/admin/media/${m.id}`, { defaultAlt: alt }).then(() => toast('Description saved')); }}
        className="mt-1 w-full rounded-sm border border-line bg-paper px-2 py-1 text-xs"
      />
      <button
        type="button"
        disabled={busy}
        className="mt-1 text-xs text-accent underline-offset-2 hover:underline"
        onClick={async () => {
          if (!confirm('Delete this photo from the library?')) return;
          setBusy(true);
          try { await api.del(`/api/admin/media/${m.id}`); toast('Photo deleted'); onDeleted(); }
          catch (e) { toast((e as Error).message, 'error'); }
          finally { setBusy(false); }
        }}
      >
        Delete
      </button>
    </div>
  );
}

/** Modal dialog to choose (or upload) a photo. Native <dialog>: focus trap + Esc built in. */
export function MediaPickerDialog({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (m: Media) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} className="m-auto w-[min(64rem,calc(100vw-2rem))] rounded-md bg-paper p-0 text-ink backdrop:bg-black/50" aria-labelledby="picker-title">
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <h2 id="picker-title" className="font-sans text-base font-semibold tracking-normal">Choose a photo</h2>
        <Button variant="quiet" onClick={onClose}>Close</Button>
      </div>
      <div className="max-h-[75vh] overflow-y-auto p-5">
        {open && <MediaGrid onPick={(m) => { onPick(m); onClose(); }} />}
      </div>
    </dialog>
  );
}
