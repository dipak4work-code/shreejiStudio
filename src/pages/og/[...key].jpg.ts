/**
 * Share images: /og/<key>.jpg — one per indexable page, built statically.
 * Keys: home, portfolio, services, about, contact, journal,
 *       portfolio/<story-id>, journal/<post-id>
 */
import type { APIRoute, GetStaticPaths } from 'astro';
import type { ImageMetadata } from 'astro';
import { renderOg } from '../../lib/og';
import { getHome, getPage, getStories, getServices, getAbout, getPosts, categoryLabel } from '../../lib/content';
import { getSettings } from '../../lib/settings';

type Card = { title: string; eyebrow?: string; image: ImageMetadata };

export const getStaticPaths = (async () => {
  const [s, home, stories, services, about, posts, portfolioPage, servicesPage, contactPage, journalPage] = await Promise.all([
    getSettings(),
    getHome(),
    getStories(),
    getServices(),
    getAbout(),
    getPosts(),
    getPage('portfolio'),
    getPage('services'),
    getPage('contact'),
    getPage('journal'),
  ]);
  const fallback = home.heroImages[0].src;
  const cards: [string, Card][] = [
    ['home', { title: home.heroHeadline.replace(/\n/g, ' '), eyebrow: home.heroEyebrow, image: fallback }],
    ['portfolio', { title: portfolioPage.title, eyebrow: 'Portfolio', image: stories[0]?.data.cover.src ?? fallback }],
    ['services', { title: servicesPage.title, eyebrow: 'Services & pricing', image: services[0]?.data.image.src ?? fallback }],
    ['about', { title: about.data.title, eyebrow: 'About', image: about.data.portrait.src }],
    ['contact', { title: contactPage.title, eyebrow: 'Contact', image: home.ctaImage.src }],
    ['journal', { title: journalPage.title, eyebrow: 'Journal', image: posts.find((p) => p.data.cover)?.data.cover?.src ?? fallback }],
    ...stories.map((st): [string, Card] => [
      `portfolio/${st.id}`,
      { title: st.data.title, eyebrow: `${categoryLabel[st.data.category]} · ${st.data.location}`, image: st.data.cover.src },
    ]),
    ...posts.map((p): [string, Card] => [`journal/${p.id}`, { title: p.data.title, eyebrow: 'Journal', image: p.data.cover?.src ?? fallback }]),
  ];
  return cards.map(([key, card]) => ({ params: { key }, props: { ...card, studio: s.studioName } }));
}) satisfies GetStaticPaths;

export const GET: APIRoute = async ({ props }) => {
  const { title, eyebrow, image, studio } = props as Card & { studio: string };
  const body = await renderOg({ title, eyebrow, image, studio });
  return new Response(new Uint8Array(body), { headers: { 'content-type': 'image/jpeg' } });
};
