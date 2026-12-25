import { validate, validateField, FIELDS, SHOOT_TYPES, type Errors, type Field } from '../lib/enquiry';
import { track } from '../lib/track';

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
      getResponse: (id?: string) => string | undefined;
    };
    __onTurnstile?: () => void;
  }
}

const LABELS: Record<Field, string> = {
  name: 'Your name',
  email: 'Email',
  phone: 'Phone',
  shootType: 'What would you like photographed?',
  date: 'Date',
  message: 'Tell me about your plans',
};
const ID: Record<Field, string> = { name: 'f-name', email: 'f-email', phone: 'f-phone', shootType: 'f-type', date: 'f-date', message: 'f-message' };

export function initEnquiryForm() {
  const form = document.querySelector<HTMLFormElement>('form[data-enquiry]');
  if (!form) return;
  const root = form.closest<HTMLElement>('.enquiry')!;
  const summary = form.querySelector<HTMLElement>('[data-summary]')!;
  const summaryList = form.querySelector<HTMLElement>('[data-summary-list]')!;
  const summaryTitle = form.querySelector<HTMLElement>('[data-summary-title]')!;
  const formError = form.querySelector<HTMLElement>('[data-form-error]')!;
  const tsBox = form.querySelector<HTMLElement>('[data-turnstile]')!;
  const tsError = form.querySelector<HTMLElement>('[data-turnstile-error]')!;
  const submit = form.querySelector<HTMLButtonElement>('[data-submit]')!;
  const submitLabel = form.querySelector<HTMLElement>('[data-submit-label]')!;
  const success = root.querySelector<HTMLElement>('[data-success]')!;
  const started = form.querySelector<HTMLInputElement>('[data-started]')!;
  started.value = String(Date.now());
  let attempted = false;

  // Prefill shoot type from ?type=weddings (links from the Services page).
  const params = new URLSearchParams(location.search);
  const type = params.get('type');
  const select = form.elements.namedItem('shootType') as HTMLSelectElement;
  if (type && type in SHOOT_TYPES) select.value = type;
  if (params.get('error')) showFormError('Something went wrong sending your enquiry. Please try again, or contact me directly.');

  const input = (f: Field) => form.elements.namedItem(f === 'shootType' ? 'shootType' : f) as HTMLInputElement;
  // Keep the date picker's minimum current (the page is static).
  input('date').min = new Date().toISOString().slice(0, 10);

  function setFieldError(f: Field, msg?: string) {
    const el = input(f);
    const err = document.getElementById(`${ID[f]}-error`)!;
    err.textContent = msg ?? '';
    err.hidden = !msg;
    if (msg) el.setAttribute('aria-invalid', 'true');
    else el.removeAttribute('aria-invalid');
  }

  function showErrors(errors: Errors, focusSummary: boolean) {
    const fieldErrors = FIELDS.filter((f) => errors[f]);
    FIELDS.forEach((f) => setFieldError(f, errors[f]));
    tsError.textContent = errors.turnstile ?? '';
    tsError.hidden = !errors.turnstile;
    if (errors.form) showFormError(errors.form);

    const all = [...fieldErrors.map((f) => ({ id: ID[f], text: `${LABELS[f]}: ${errors[f]}` }))];
    if (errors.turnstile) all.push({ id: 'f-turnstile-error', text: errors.turnstile });
    if (!all.length) { summary.hidden = true; return; }
    summaryTitle.textContent = all.length === 1 ? 'Please check one thing' : `Please check ${all.length} things`;
    summaryList.replaceChildren(
      ...all.map(({ id, text }) => {
        const li = document.createElement('li');
        const a = document.createElement('a');
        a.href = `#${id}`;
        a.textContent = text;
        a.className = 'underline underline-offset-2';
        a.addEventListener('click', (e) => { e.preventDefault(); document.getElementById(id)?.focus(); });
        li.append(a);
        return li;
      }),
    );
    summary.hidden = false;
    if (focusSummary) summary.focus();
  }

  function showFormError(msg: string) {
    formError.textContent = msg;
    formError.hidden = false;
  }

  // Re-check a field as soon as the visitor fixes it (after the first attempt).
  FIELDS.forEach((f) => {
    const el = input(f);
    const check = () => { if (attempted) setFieldError(f, validateField(f, el.value)); };
    el.addEventListener('blur', check);
    el.addEventListener('input', () => { if (el.getAttribute('aria-invalid')) check(); });
  });

  /* ---------- Turnstile: load only when the form is near the viewport ---------- */
  let widgetId: string | undefined;
  let tsLoading = false;
  const renderWidget = () => {
    if (!window.turnstile || widgetId !== undefined) return;
    widgetId = window.turnstile.render(tsBox, {
      sitekey: form.dataset.sitekey,
      theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
      'response-field-name': 'cf-turnstile-response',
      callback: () => { tsError.hidden = true; },
    });
  };
  const loadTurnstile = () => {
    if (tsLoading) return;
    tsLoading = true;
    window.__onTurnstile = renderWidget;
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__onTurnstile';
    s.async = true;
    s.defer = true;
    document.head.append(s);
  };
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) { loadTurnstile(); io.disconnect(); }
  }, { rootMargin: '400px' });
  io.observe(form);
  form.addEventListener('focusin', loadTurnstile, { once: true });

  /* ---------- Submit ---------- */
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    attempted = true;
    formError.hidden = true;
    const data = new FormData(form);
    const { errors, ok } = validate(Object.fromEntries([...data.entries()].map(([k, v]) => [k, String(v)])));
    const token = String(data.get('cf-turnstile-response') ?? '');
    if (!token) errors.turnstile = 'Please complete the quick verification below.';
    if (!ok || errors.turnstile) { showErrors(errors, true); return; }
    showErrors({}, false);

    submit.setAttribute('aria-busy', 'true');
    submit.disabled = true;
    submitLabel.textContent = 'Sending…';
    try {
      const res = await fetch(form.action, { method: 'POST', body: data, headers: { accept: 'application/json' } });
      const body = (await res.json().catch(() => ({ ok: false }))) as { ok: boolean; errors?: Errors };
      if (body.ok) {
        track('enquiry_submitted', { type: String(data.get('shootType')) });
        const first = String(data.get('name')).trim().split(/\s+/)[0];
        root.querySelector('[data-success-title]')!.textContent = first ? `Thank you, ${first}.` : 'Thank you.';
        form.hidden = true;
        success.hidden = false;
        success.focus();
        root.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        return;
      }
      showErrors(body.errors ?? { form: 'Something went wrong. Please try again.' }, true);
    } catch {
      showErrors({ form: 'You seem to be offline. Please check your connection and try again.' }, true);
    } finally {
      submit.removeAttribute('aria-busy');
      submit.disabled = false;
      submitLabel.textContent = 'Send enquiry';
      // A Turnstile token is single-use: get a fresh one if the visitor needs to resubmit.
      if (widgetId !== undefined && success.hidden) window.turnstile?.reset(widgetId);
    }
  });
}
