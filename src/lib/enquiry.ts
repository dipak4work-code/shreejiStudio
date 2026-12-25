/**
 * Enquiry form rules — shared by the browser (instant feedback) and the
 * Cloudflare Pages Function (the real gatekeeper). Dependency-free on purpose.
 */

export const SHOOT_TYPES = {
  weddings: 'Wedding',
  portraits: 'Portrait session',
  events: 'Event',
  other: 'Something else',
} as const;
export type ShootType = keyof typeof SHOOT_TYPES;

export const FIELDS = ['name', 'email', 'phone', 'shootType', 'date', 'message'] as const;
export type Field = (typeof FIELDS)[number];
export type Values = Record<Field, string>;
export type Errors = Partial<Record<Field | 'turnstile' | 'form', string>>;

export const LIMITS = { name: [2, 100], email: [3, 200], message: [10, 3000] } as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_CHARS = /^[+\d\s().-]+$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Today as YYYY-MM-DD, allowing one day of slack for time zones. */
function earliestDate() {
  const d = new Date(Date.now() - 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

export function validateField(field: Field, raw: string): string | undefined {
  const v = (raw ?? '').trim();
  switch (field) {
    case 'name':
      if (!v) return 'Please tell me your name.';
      if (v.length < LIMITS.name[0]) return 'Your name looks too short.';
      if (v.length > LIMITS.name[1]) return `Please keep your name under ${LIMITS.name[1]} characters.`;
      return;
    case 'email':
      if (!v) return 'Please add your email so I can reply.';
      if (v.length > LIMITS.email[1] || !EMAIL.test(v)) return 'That email address doesn’t look right — please check it.';
      return;
    case 'phone': {
      if (!v) return; // optional
      const digits = v.replace(/\D/g, '');
      if (!PHONE_CHARS.test(v) || digits.length < 7 || digits.length > 15) return 'Please enter a valid phone number, including the country code if outside [COUNTRY].';
      return;
    }
    case 'shootType':
      if (!v) return 'Please choose what you’d like photographed.';
      if (!(v in SHOOT_TYPES)) return 'Please choose one of the options.';
      return;
    case 'date': {
      if (!v) return; // optional — "not sure yet" is fine
      const d = new Date(`${v}T00:00:00Z`);
      if (!ISO_DATE.test(v) || Number.isNaN(d.getTime())) return 'Please choose a valid date.';
      if (v < earliestDate()) return 'That date is in the past — please choose a future date.';
      return;
    }
    case 'message':
      if (!v) return 'Please add a few words about what you have in mind.';
      if (v.length < LIMITS.message[0]) return 'Could you tell me a little more? A sentence or two is perfect.';
      if (v.length > LIMITS.message[1]) return `Please keep your message under ${LIMITS.message[1]} characters.`;
      return;
  }
}

export function validate(input: Partial<Record<string, string>>): { values: Values; errors: Errors; ok: boolean } {
  const values = Object.fromEntries(FIELDS.map((f) => [f, String(input[f] ?? '').trim()])) as Values;
  const errors: Errors = {};
  for (const f of FIELDS) {
    const e = validateField(f, values[f]);
    if (e) errors[f] = e;
  }
  return { values, errors, ok: Object.keys(errors).length === 0 };
}
