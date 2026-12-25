/**
 * SEO helpers: absolute URLs, share-image paths and schema.org JSON-LD.
 * Validate output with https://validator.schema.org or Google's Rich Results Test.
 */
import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';
import type { Settings } from './settings';

export type JsonLd = Record<string, unknown>;

export const abs = (site: URL | undefined, path: string) => new URL(path, site).href;

/** Share image for a page key (see src/pages/og/[...key].jpg.ts). */
export const ogPath = (key: string) => `/og/${key}.jpg`;

export const businessId = (site: URL | undefined) => abs(site, '/#business');

/** The studio as a local business — included on every page. */
export function businessLd(s: Settings, site: URL | undefined): JsonLd {
  const hours = s.openingHours.map((h) => h.schema).filter(Boolean);
  const sameAs = Object.values(s.social).filter(Boolean);
  return {
    '@context': 'https://schema.org',
    '@type': ['LocalBusiness', 'ProfessionalService'],
    '@id': businessId(site),
    name: s.studioName,
    description: s.seo.defaultDescription,
    url: abs(site, '/'),
    image: abs(site, ogPath('home')),
    email: s.email,
    telephone: s.phone,
    priceRange: s.priceRange,
    address: {
      '@type': 'PostalAddress',
      streetAddress: s.address.street,
      addressLocality: s.address.locality,
      addressRegion: s.address.region,
      postalCode: s.address.postalCode,
      addressCountry: s.address.country,
    },
    ...(s.geo ? { geo: { '@type': 'GeoCoordinates', latitude: s.geo.lat, longitude: s.geo.lng } } : {}),
    ...(hours.length ? { openingHours: hours } : {}),
    ...(s.serviceArea.length ? { areaServed: s.serviceArea.map((name) => ({ '@type': 'City', name })) } : {}),
    ...(sameAs.length ? { sameAs } : {}),
  };
}

export function websiteLd(s: Settings, site: URL | undefined): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: s.studioName,
    url: abs(site, '/'),
    publisher: { '@id': businessId(site) },
  };
}

export function breadcrumbLd(site: URL | undefined, items: [name: string, path: string][]): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: abs(site, path) })),
  };
}

/** A crawlable JPEG URL for an image (for ImageObject.contentUrl). */
export async function imageUrl(site: URL | undefined, src: ImageMetadata, width = 1600) {
  const img = await getImage({ src, width: Math.min(width, src.width), format: 'jpg' });
  return { url: abs(site, img.src), width: img.attributes.width ?? Math.min(width, src.width), height: img.attributes.height };
}

export async function imageObjectLd(
  site: URL | undefined,
  s: Settings,
  photo: { src: ImageMetadata; alt: string; caption?: string },
  pageUrl: string,
): Promise<JsonLd> {
  const img = await imageUrl(site, photo.src);
  return {
    '@type': 'ImageObject',
    contentUrl: img.url,
    url: pageUrl,
    width: img.width,
    height: img.height,
    caption: photo.caption || photo.alt,
    description: photo.alt,
    creator: { '@id': businessId(site) },
    creditText: s.studioName,
    copyrightNotice: `© ${s.studioName}`,
    acquireLicensePage: abs(site, '/contact/'),
  };
}
