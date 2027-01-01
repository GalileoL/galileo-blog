import rss from '@astrojs/rss';
import type { APIContext } from 'astro';
import { postUrl, publishedPosts } from '../lib/journal';
import { sitePath } from '../lib/urls';

export async function GET(context: APIContext) {
  if (!context.site) throw new Error('The RSS feed needs a site URL.');
  return rss({
    title: 'Galileo Journal',
    description: 'Technical notes on interactive graphics, rendering, and building for the web.',
    site: new URL(sitePath('/'), context.site),
    xmlns: { dc: 'http://purl.org/dc/elements/1.1/' },
    items: (await publishedPosts()).map(({ id, data }) => ({
      title: data.title,
      description: data.description,
      pubDate: data.date,
      link: postUrl(id),
      categories: data.tags,
      customData: `<dc:creator>${escapeXml(data.author)}</dc:creator>`,
    })),
  });
}

function escapeXml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
