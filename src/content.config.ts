import { defineCollection, reference } from 'astro:content';
import { glob, file } from 'astro/loaders';
import { z } from 'astro/zod';
import type { SchemaContext } from 'astro/content/config';

/**
 * Content collections. Every collection maps 1:1 to a Decap CMS collection
 * (public/admin/config.yml) so the photographer can edit it without code.
 *
 * Rule: every image carries required, descriptive alt text (W5).
 */

const CATEGORIES = ['weddings', 'portraits', 'events'] as const;
export const categorySchema = z.enum(CATEGORIES);

/** An image with mandatory alt text. Used everywhere a photo appears. */
const photo = (image: SchemaContext['image']) =>
  z.object({
    src: image(),
    alt: z.string().min(8, 'Alt text is required: describe what is in the photo (8+ characters).'),
    caption: z.string().optional(),
  });

const seo = z
  .object({
    title: z.string().max(70).optional(),
    description: z.string().max(170).optional(),
  })
  .optional();

/* Portfolio stories: one wedding / portrait session / event per entry. */
const portfolio = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/portfolio' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      category: categorySchema,
      date: z.coerce.date(),
      location: z.string(),
      excerpt: z.string().max(220),
      cover: photo(image),
      gallery: z.array(photo(image)).min(1),
      featured: z.boolean().default(false), // appears in Home "Selected stories"
      order: z.number().default(100),
      draft: z.boolean().default(false),
      seo,
    }),
});

/* Services & pricing packages. */
const services = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/services' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      category: categorySchema,
      summary: z.string().max(240),
      priceFrom: z.string(), // free text so "[PRICE]" / "On request" both work
      image: photo(image),
      packages: z
        .array(
          z.object({
            name: z.string(),
            price: z.string(),
            includes: z.array(z.string()).min(1),
            highlighted: z.boolean().default(false),
          }),
        )
        .default([]),
      order: z.number().default(100),
    }),
});

const testimonials = defineCollection({
  loader: glob({ pattern: '**/*.json', base: './src/content/testimonials' }),
  schema: z.object({
    quote: z.string().min(10),
    name: z.string(),
    context: z.string().optional(), // e.g. "Wedding, [VENUE], 2026"
    story: reference('portfolio').optional(),
    order: z.number().default(100),
  }),
});

const faq = defineCollection({
  loader: glob({ pattern: '**/*.json', base: './src/content/faq' }),
  schema: z.object({
    question: z.string(),
    answer: z.string(), // plain text / light Markdown
    order: z.number().default(100),
  }),
});

const blog = defineCollection({
  loader: glob({ pattern: '**/*.md', base: './src/content/blog' }),
  schema: ({ image }) =>
    z.object({
      title: z.string(),
      description: z.string().max(170),
      publishedAt: z.coerce.date(),
      updatedAt: z.coerce.date().optional(),
      cover: photo(image).optional(),
      tags: z.array(z.string()).default([]),
      draft: z.boolean().default(false),
    }),
});

/**
 * Reels — written by the external reels automation service, read-only in the CMS.
 * Schema is documented in README.md ("reels.json schema"). Keep in sync.
 */
const reels = defineCollection({
  loader: file('./src/data/reels.json'),
  schema: z.object({
    id: z.string(),
    platform: z.enum(['instagram', 'facebook']),
    permalink: z.url(),
    thumbnail: z.string().min(1), // absolute URL or site path (e.g. /reels/abc.jpg)
    caption: z.string().default(''),
    publishedAt: z.coerce.date(),
  }),
});

/* Intro copy + SEO for the fixed pages (portfolio, services, about, contact, journal). */
const pages = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/pages' }),
  schema: z.object({
    eyebrow: z.string().optional(),
    title: z.string(),
    intro: z.string(),
    seoTitle: z.string().max(70).optional(),
    seoDescription: z.string().max(170).optional(),
    /** Optional numbered steps (used on Services: "How it works"). */
    stepsHeading: z.string().optional(),
    steps: z.array(z.object({ title: z.string(), text: z.string() })).default([]),
  }),
});

/* About page: a single Markdown document (src/content/about/about.md). Body = the story. */
const about = defineCollection({
  loader: glob({ pattern: 'about.md', base: './src/content/about' }),
  schema: ({ image }) =>
    z.object({
      eyebrow: z.string().optional(),
      title: z.string(),
      intro: z.string(),
      portrait: photo(image),
      secondaryPhoto: photo(image).optional(),
      facts: z.array(z.object({ value: z.string(), label: z.string() })).default([]),
      valuesHeading: z.string().default('How I work'),
      values: z.array(z.object({ title: z.string(), text: z.string() })).default([]),
      seoTitle: z.string().max(70).optional(),
      seoDescription: z.string().max(170).optional(),
    }),
});

/* Home page copy and hero images: a single document (src/content/home/home.json). */
const home = defineCollection({
  loader: glob({ pattern: 'home.json', base: './src/content/home' }),
  schema: ({ image }) =>
    z.object({
      heroEyebrow: z.string(),
      heroHeadline: z.string(), // line breaks allowed with "\n"
      heroImages: z.array(photo(image)).min(1).max(3),
      introHeading: z.string(),
      intro: z.string(),
      storiesHeading: z.string(),
      servicesHeading: z.string(),
      reelsHeading: z.string(),
      testimonialsHeading: z.string(),
      ctaHeading: z.string(),
      ctaText: z.string(),
      ctaButton: z.string(),
      ctaImage: photo(image),
    }),
});

/* Site-wide settings: a single JSON document (src/content/settings/site.json). */
const settings = defineCollection({
  loader: glob({ pattern: 'site.json', base: './src/content/settings' }),
  schema: z.object({
    studioName: z.string(),
    tagline: z.string(),
    city: z.string(),
    region: z.string(),
    country: z.string(),
    serviceArea: z.array(z.string()).default([]),
    email: z.email(),
    phone: z.string(), // E.164, e.g. +919800000000
    phoneDisplay: z.string(),
    whatsapp: z.object({
      enabled: z.boolean().default(true),
      number: z.string(), // digits only, international format, for wa.me
      message: z.string(),
    }),
    showCallButton: z.boolean().default(true),
    address: z.object({
      street: z.string(),
      locality: z.string(),
      region: z.string(),
      postalCode: z.string(),
      country: z.string(),
    }),
    geo: z.object({ lat: z.number(), lng: z.number() }).optional(),
    openingHours: z
      .array(
        z.object({
          days: z.string(), // display, e.g. "Mon – Fri"
          hours: z.string(), // display, e.g. "10:00 – 18:00"
          schema: z.string().optional(), // schema.org, e.g. "Mo-Fr 10:00-18:00"
        }),
      )
      .default([]),
    social: z.object({
      instagram: z.string().optional(),
      facebook: z.string().optional(),
      youtube: z.string().optional(),
      pinterest: z.string().optional(),
    }),
    priceRange: z.string().default('$$'),
    analytics: z.object({
      plausibleEnabled: z.boolean().default(false),
      plausibleDomain: z.string().optional(),
      /** Script URL: Plausible's default, a self-hosted instance, or a site-specific script. */
      plausibleSrc: z.string().optional(),
    }),
    seo: z.object({
      defaultTitle: z.string(),
      titleTemplate: z.string(), // e.g. "%s | [STUDIO NAME]"
      defaultDescription: z.string().max(170),
    }),
  }),
});

export const collections = { portfolio, services, testimonials, faq, blog, reels, home, pages, about, settings };
