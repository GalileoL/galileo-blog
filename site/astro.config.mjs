import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import tailwind from '@tailwindcss/vite';

const site = process.env.SITE_URL || 'http://localhost:4321';

export default defineConfig({
  site,
  base: process.env.SITE_BASE || '/',
  output: 'static',
  trailingSlash: 'always',
  // Pages caches HTML for 10 minutes while each deploy removes old hashed files.
  // Inlined CSS keeps a cached page styled after a release.
  build: { inlineStylesheets: 'always' },
  integrations: [mdx(), react(), sitemap({ filter: (url) => new URL(url).pathname !== '/404.html' })],
  markdown: {
    syntaxHighlight: 'shiki',
    shikiConfig: { theme: 'github-dark' },
  },
  vite: { plugins: [tailwind()] },
});
