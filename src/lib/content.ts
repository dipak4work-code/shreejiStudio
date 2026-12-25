import { getCollection, getEntry } from 'astro:content';

const byOrder = <T extends { data: { order: number } }>(a: T, b: T) => a.data.order - b.data.order;

export async function getStories(opts: { featured?: boolean } = {}) {
  const all = await getCollection('portfolio', ({ data }) => !data.draft && (!opts.featured || data.featured));
  return all.sort(byOrder);
}

export async function getServices() {
  return (await getCollection('services')).sort(byOrder);
}

export async function getTestimonials() {
  return (await getCollection('testimonials')).sort(byOrder);
}

export async function getFaqs() {
  return (await getCollection('faq')).sort(byOrder);
}

/** Newest reels first. */
export async function getReels(limit = 4) {
  const all = await getCollection('reels');
  return all.sort((a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime()).slice(0, limit);
}

export async function getHome() {
  const entry = await getEntry('home', 'home');
  if (!entry) throw new Error('Missing src/content/home/home.json');
  return entry.data;
}

export const categoryLabel = { weddings: 'Weddings', portraits: 'Portraits', events: 'Events' } as const;

export async function getPage(id: 'portfolio' | 'services' | 'about' | 'contact' | 'journal') {
  const entry = await getEntry('pages', id);
  if (!entry) throw new Error(`Missing src/content/pages/${id}.json`);
  return entry.data;
}

/** Stable, valid CSS ident for cross-page view transitions of a story cover. */
export const storyTransition = (id: string) => `story-${id.replace(/[^a-z0-9-]/gi, '-')}`;

export const dateFmt = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });

export async function getAbout() {
  const entry = await getEntry('about', 'about');
  if (!entry) throw new Error('Missing src/content/about/about.md');
  return entry;
}

export async function getPosts() {
  const posts = await getCollection('blog', ({ data }) => import.meta.env.DEV || !data.draft);
  return posts.sort((a, b) => b.data.publishedAt.getTime() - a.data.publishedAt.getTime());
}

/** Rough reading time from the raw Markdown body (≈220 wpm). */
export function readingTime(body = '') {
  const words = body.replace(/[#>*_`\[\]()!-]/g, ' ').split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
}

export const longDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
