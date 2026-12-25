import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';
import { lqip } from './images';

export const HERO_WIDTHS = [640, 960, 1280, 1600, 1920, 2400];
export const HERO_SIZES = '100vw';

/**
 * Builds AVIF/WebP/JPEG sources for a hero slide. Used by both the hero markup
 * and the <link rel="preload"> in <head>, so the preloaded URLs match exactly.
 */
export async function heroSources(src: ImageMetadata) {
  const widths = HERO_WIDTHS.filter((w) => w <= src.width);
  const [avif, webp, jpg] = await Promise.all(
    (['avif', 'webp', 'jpg'] as const).map((format) => getImage({ src, widths, format, quality: format === 'jpg' ? 75 : undefined })),
  );
  return {
    avif: avif.srcSet.attribute,
    webp: webp.srcSet.attribute,
    jpg: jpg.srcSet.attribute,
    fallback: jpg.src,
    width: src.width,
    height: src.height,
    lqip: await lqip(src),
  };
}
