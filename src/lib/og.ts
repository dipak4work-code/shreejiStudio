/**
 * Open Graph / Twitter share images (1200×630), generated at build time.
 * Satori lays out the card and converts text to vector paths (so no fonts are
 * needed on the build server); sharp rasterises it to JPEG.
 */
import satori from 'satori';
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { ImageMetadata } from 'astro';

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

const fontFile = (pkg: string, file: string) => readFile(path.resolve('node_modules/@fontsource', pkg, 'files', file));
let fonts: Promise<{ name: string; data: Buffer; weight: 400 | 500; style: 'normal' | 'italic' }[]> | undefined;
const loadFonts = () =>
  (fonts ??= Promise.all([
    fontFile('fraunces', 'fraunces-latin-400-normal.woff').then((data) => ({ name: 'Fraunces', data, weight: 400 as const, style: 'normal' as const })),
    fontFile('inter', 'inter-latin-500-normal.woff').then((data) => ({ name: 'Inter', data, weight: 500 as const, style: 'normal' as const })),
  ]));

async function photoDataUrl(img: ImageMetadata) {
  const file = (img as ImageMetadata & { fsPath?: string }).fsPath;
  if (!file) throw new Error('OG image source has no file path');
  const buf = await sharp(file)
    .rotate()
    .resize(OG_WIDTH, OG_HEIGHT, { fit: 'cover', position: sharp.strategy.attention })
    .jpeg({ quality: 82 })
    .toBuffer();
  return `data:image/jpeg;base64,${buf.toString('base64')}`;
}

type Node = { type: string; props: Record<string, unknown> & { children?: unknown } };
const el = (type: string, style: Record<string, unknown>, children?: unknown, extra: Record<string, unknown> = {}): Node => ({
  type,
  props: { style, children, ...extra },
});

export async function renderOg(opts: { title: string; eyebrow?: string; studio: string; image: ImageMetadata }) {
  const title = opts.title.replace(/\s+/g, ' ').trim();
  const size = title.length > 70 ? 54 : title.length > 42 ? 64 : 76;
  const tree = el(
    'div',
    { width: OG_WIDTH, height: OG_HEIGHT, display: 'flex', position: 'relative', backgroundColor: '#111111' },
    [
      el('img', { position: 'absolute', top: 0, left: 0, width: OG_WIDTH, height: OG_HEIGHT, objectFit: 'cover' }, undefined, {
        src: await photoDataUrl(opts.image),
        width: OG_WIDTH,
        height: OG_HEIGHT,
      }),
      el('div', {
        position: 'absolute',
        top: 0,
        left: 0,
        width: OG_WIDTH,
        height: OG_HEIGHT,
        backgroundImage: 'linear-gradient(to top, rgba(0,0,0,0.78) 0%, rgba(0,0,0,0.35) 50%, rgba(0,0,0,0.32) 100%)',
      }),
      el(
        'div',
        { position: 'absolute', top: 0, left: 0, width: OG_WIDTH, height: OG_HEIGHT, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '56px 64px', boxSizing: 'border-box', color: '#ffffff' },
        [
          el('div', { display: 'flex', fontFamily: 'Fraunces', fontSize: 30, letterSpacing: -0.5 }, opts.studio),
          el('div', { display: 'flex', flexDirection: 'column' }, [
            opts.eyebrow
              ? el('div', { display: 'flex', fontFamily: 'Inter', fontSize: 20, letterSpacing: 3, textTransform: 'uppercase', color: 'rgba(255,255,255,0.85)', marginBottom: 18 }, opts.eyebrow)
              : el('div', { display: 'flex' }),
            el('div', { display: 'flex', fontFamily: 'Fraunces', fontSize: size, lineHeight: 1.02, letterSpacing: -1.5, maxWidth: 1040 }, title),
            el('div', { display: 'flex', width: 72, height: 4, backgroundColor: '#d69a94', marginTop: 28 }),
          ]),
        ],
      ),
    ],
  );
  // satori's types expect React elements; our plain object tree is the same shape.
  const svg = await satori(tree as unknown as Parameters<typeof satori>[0], { width: OG_WIDTH, height: OG_HEIGHT, fonts: await loadFonts() });
  return sharp(Buffer.from(svg)).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
}
