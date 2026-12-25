// @ts-check
import { defineConfig, fontProviders } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import sitemap from '@astrojs/sitemap';

import react from '@astrojs/react';

// Public URL of the deployed site. Used for canonical URLs, sitemap and OG tags.
// Set SITE_URL in the Cloudflare Pages environment once the domain is known.
const SITE_URL = process.env.SITE_URL ?? 'https://www.example.com';

/** @param {string} pkg @param {string} file */
const fontsource = (pkg, file) => `./node_modules/@fontsource-variable/${pkg}/files/${file}`;

// https://astro.build/config
export default defineConfig({
  site: SITE_URL,
  trailingSlash: 'ignore',
  build: { format: 'directory' },
  prefetch: { prefetchAll: false, defaultStrategy: 'hover' },

  image: {
    layout: 'constrained',
    responsiveStyles: true,
  },

  // Self-hosted, latin-subset variable fonts. Astro generates @font-face rules,
  // preload links and metric-matched fallbacks to avoid layout shift.
  fonts: [
    {
      provider: fontProviders.local(),
      name: 'Fraunces',
      cssVariable: '--font-fraunces',
      fallbacks: ['Georgia', 'serif'],
      options: {
        variants: [
          { src: [fontsource('fraunces', 'fraunces-latin-wght-normal.woff2')], weight: '100 900', style: 'normal', display: 'swap' },
          { src: [fontsource('fraunces', 'fraunces-latin-wght-italic.woff2')], weight: '100 900', style: 'italic', display: 'swap' },
        ],
      },
    },
    {
      provider: fontProviders.local(),
      name: 'Inter',
      cssVariable: '--font-inter',
      fallbacks: ['system-ui', 'sans-serif'],
      options: {
        variants: [
          { src: [fontsource('inter', 'inter-latin-wght-normal.woff2')], weight: '100 900', style: 'normal', display: 'swap' },
        ],
      },
    },
  ],

  vite: {
    plugins: [tailwindcss()],
  },

  integrations: [sitemap({
    filter: (page) => !page.includes('/admin') && !page.includes('/contact/thanks'),
  }), react()],
});