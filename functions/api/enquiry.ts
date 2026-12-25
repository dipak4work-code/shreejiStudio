/**
 * POST /api/enquiry — Cloudflare Pages Function.
 *
 * 1. Rejects bots silently (honeypot field + minimum fill time).
 * 2. Verifies the Cloudflare Turnstile token server-side.
 * 3. Re-validates every field with the same rules as the browser.
 * 4. Emails the photographer (Resend API), with Reply-To set to the visitor.
 *
 * Responds with JSON when the browser asks for it (the JS form), otherwise
 * redirects (the no-JS fallback): 303 → /contact/thanks/ or back to /contact/.
 *
 * Environment variables (Cloudflare Pages → Settings → Variables and secrets):
 *   TURNSTILE_SECRET_KEY  required  Turnstile secret key
 *   RESEND_API_KEY        required unless EMAIL_MODE=log
 *   ENQUIRY_TO            required  Photographer's inbox, e.g. hello@studio.com
 *   ENQUIRY_FROM          required  Verified sender, e.g. "Website <enquiries@studio.com>"
 *   EMAIL_MODE            optional  "log" prints the email instead of sending (local dev)
 */
import { validate, SHOOT_TYPES, type Errors, type ShootType } from '../../src/lib/enquiry';

interface Env {
  TURNSTILE_SECRET_KEY?: string;
  RESEND_API_KEY?: string;
  ENQUIRY_TO?: string;
  ENQUIRY_FROM?: string;
  EMAIL_MODE?: string;
}
interface Ctx { request: Request; env: Env }

const MIN_FILL_MS = 2500;

const wantsJson = (req: Request) => (req.headers.get('accept') ?? '').includes('application/json');

function respond(req: Request, status: number, body: { ok: boolean; errors?: Errors }) {
  if (wantsJson(req)) {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
    });
  }
  const url = new URL(req.url);
  const to = body.ok ? '/contact/thanks/' : '/contact/?error=1#enquiry';
  return Response.redirect(new URL(to, url.origin).href, 303);
}

async function verifyTurnstile(token: string, secret: string, ip: string | null) {
  const form = new FormData();
  form.append('secret', secret);
  form.append('response', token);
  if (ip) form.append('remoteip', ip);
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
    const data = (await res.json()) as { success: boolean; 'error-codes'?: string[] };
    return data.success === true;
  } catch {
    return false;
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function formatDate(iso: string) {
  if (!iso) return 'Not decided yet';
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
}

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  let input: Record<string, string>;
  try {
    const fd = await request.formData();
    input = Object.fromEntries([...fd.entries()].map(([k, v]) => [k, typeof v === 'string' ? v : '']));
  } catch {
    return respond(request, 400, { ok: false, errors: { form: 'Something went wrong reading the form. Please try again.' } });
  }

  // 1. Bots: pretend success so they learn nothing.
  const startedAt = Number(input.t);
  if (input.company || (startedAt && Date.now() - startedAt < MIN_FILL_MS)) {
    return respond(request, 200, { ok: true });
  }

  // 2. Configuration check — fail loudly in the logs, politely to the visitor.
  const emailMode = env.EMAIL_MODE === 'log' ? 'log' : 'resend';
  if (!env.TURNSTILE_SECRET_KEY || !env.ENQUIRY_TO || !env.ENQUIRY_FROM || (emailMode === 'resend' && !env.RESEND_API_KEY)) {
    console.error('[enquiry] Missing configuration: set TURNSTILE_SECRET_KEY, ENQUIRY_TO, ENQUIRY_FROM and RESEND_API_KEY.');
    return respond(request, 500, { ok: false, errors: { form: 'The form is temporarily unavailable. Please email or message us directly.' } });
  }

  // 3. Turnstile
  const token = input['cf-turnstile-response'] ?? '';
  if (!token || !(await verifyTurnstile(token, env.TURNSTILE_SECRET_KEY, request.headers.get('CF-Connecting-IP')))) {
    return respond(request, 400, { ok: false, errors: { turnstile: 'Please complete the quick verification and try again.' } });
  }

  // 4. Fields
  const { values, errors, ok } = validate(input);
  if (!ok) return respond(request, 422, { ok: false, errors });

  const type = SHOOT_TYPES[values.shootType as ShootType];
  const when = formatDate(values.date);
  const subject = `New enquiry: ${type} — ${when} — ${values.name}`;
  const rows: [string, string][] = [
    ['Name', values.name],
    ['Email', values.email],
    ['Phone', values.phone || '—'],
    ['Shoot type', type],
    ['Date', when],
  ];
  const text = `${rows.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\nMessage:\n${values.message}\n\n— Sent from the website enquiry form. Reply to this email to answer ${values.name} directly.`;
  const html = `<div style="font-family:system-ui,sans-serif;font-size:15px;line-height:1.55;color:#111">
<h2 style="font-weight:600;font-size:18px;margin:0 0 16px">New enquiry from ${esc(values.name)}</h2>
<table cellpadding="6" style="border-collapse:collapse">${rows.map(([k, v]) => `<tr><td style="color:#5c5752;padding-right:16px">${k}</td><td>${esc(v)}</td></tr>`).join('')}</table>
<p style="margin:20px 0 6px;color:#5c5752">Message</p>
<p style="white-space:pre-wrap;margin:0">${esc(values.message)}</p>
<p style="margin-top:24px;color:#5c5752;font-size:13px">Reply to this email to answer ${esc(values.name)} directly.</p></div>`;

  if (emailMode === 'log') {
    console.log(`[enquiry] EMAIL_MODE=log — would send to ${env.ENQUIRY_TO}\nSubject: ${subject}\nReply-To: ${values.email}\n\n${text}`);
    return respond(request, 200, { ok: true });
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: env.ENQUIRY_FROM, to: [env.ENQUIRY_TO], reply_to: values.email, subject, text, html }),
  });
  if (!res.ok) {
    console.error('[enquiry] Email provider error', res.status, await res.text().catch(() => ''));
    return respond(request, 502, { ok: false, errors: { form: 'Your message couldn’t be sent just now. Please try again, or email or message us directly.' } });
  }
  return respond(request, 200, { ok: true });
}

export function onRequest(): Response {
  return new Response('Method not allowed', { status: 405, headers: { allow: 'POST' } });
}
