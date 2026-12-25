import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';

const LIGHTBOX_WIDTHS = [960, 1440, 2048, 2560];

/** Large AVIF/WebP sources for the lightbox (generated at build, fetched only when opened). */
export async function lightboxSources(src: ImageMetadata) {
  const widths = LIGHTBOX_WIDTHS.filter((w) => w <= src.width);
  if (!widths.length) widths.push(src.width);
  const [avif, webp] = await Promise.all(
    (['avif', 'webp'] as const).map((format) => getImage({ src, widths, format })),
  );
  return { avif: avif.srcSet.attribute, webp: webp.srcSet.attribute, href: webp.src, width: src.width, height: src.height };
}
