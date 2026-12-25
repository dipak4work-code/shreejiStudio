import { getEntry } from 'astro:content';

/** Site-wide settings edited in the CMS (src/content/settings/site.json). */
export async function getSettings() {
  const entry = await getEntry('settings', 'site');
  if (!entry) throw new Error('Missing src/content/settings/site.json');
  return entry.data;
}

export type Settings = Awaited<ReturnType<typeof getSettings>>;

/** wa.me deep link with a prefilled message. */
export function whatsappHref(s: Settings) {
  return `https://wa.me/${s.whatsapp.number.replace(/\D/g, '')}?text=${encodeURIComponent(s.whatsapp.message)}`;
}

export function telHref(s: Settings) {
  return `tel:${s.phone.replace(/[^\d+]/g, '')}`;
}
