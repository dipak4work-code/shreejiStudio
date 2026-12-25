import { createContext, useCallback, useContext, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';

export function Button({ variant = 'ghost', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger' | 'quiet' }) {
  const styles = {
    primary: 'bg-accent text-on-accent hover:bg-accent-hover',
    ghost: 'border border-line hover:border-ink',
    danger: 'border border-line text-accent hover:border-accent',
    quiet: 'hover:bg-ink/5',
  }[variant];
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${className}`}
    />
  );
}

export function StatusChip({ status }: { status: 'DRAFT' | 'PUBLISHED' }) {
  return status === 'PUBLISHED' ? (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-ink px-2.5 py-0.5 text-xs font-medium text-paper">
      <span aria-hidden="true" className="size-1.5 rounded-full bg-paper" /> Published
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-0.5 text-xs font-medium text-muted">
      <span aria-hidden="true" className="size-1.5 rounded-full border border-muted" /> Draft
    </span>
  );
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return <p className="py-10 text-sm text-muted" role="status">{label}</p>;
}

export function ErrorNote({ message }: { message: string }) {
  return <p role="alert" className="rounded-sm border border-accent/40 bg-accent/5 px-4 py-3 text-sm text-accent">{message}</p>;
}

/* ---------- Toasts (polite announcements) ---------- */
type Toast = { id: number; text: string; tone: 'ok' | 'error' };
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 flex-col gap-2">
        {toasts.map((t) => (
          <p key={t.id} className={`rounded-full px-4 py-2 text-sm shadow-lg ${t.tone === 'ok' ? 'bg-ink text-paper' : 'bg-accent text-on-accent'}`}>{t.text}</p>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
