import { sitePath } from './urls';
import { getCollection } from 'astro:content';

export async function publishedPosts() {
  const posts = await getCollection('journal', ({ data }) => !data.draft);
  return posts.sort((a, b) => b.data.date.getTime() - a.data.date.getTime() || a.id.localeCompare(b.id));
}

export function formatDate(date: Date) {
  return new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}

export const postUrl = (id: string) => sitePath(`/blog/${id}/`);
export const tagUrl = (tag: string) => sitePath(`/blog/tags/${tag}/`);
