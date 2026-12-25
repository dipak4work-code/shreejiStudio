import sharp from 'sharp';
import type { ImageMetadata } from 'astro';

const cache = new Map<string, string>();

/**
 * Tiny blurred preview (≈150 bytes) inlined as a data URL, shown behind the
 * real image until it loads ("blur-up"). Generated once per image at build time.
 */
export async function lqip(img: ImageMetadata): Promise<string | undefined> {
  const file = (img as ImageMetadata & { fsPath?: string }).fsPath;
  if (!file) return undefined;
  const hit = cache.get(file);
  if (hit) return hit;
  try {
    const buf = await sharp(file).resize(16, 16, { fit: 'inside' }).webp({ quality: 40 }).toBuffer();
    const url = `data:image/webp;base64,${buf.toString('base64')}`;
    cache.set(file, url);
    return url;
  } catch {
    return undefined;
  }
}
