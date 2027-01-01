import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, relative, sep } from 'node:path';
import { load } from 'cheerio';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const files = (await readdir(root, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile())
  .map((entry) => relative(root, join(entry.parentPath, entry.name)).split(sep).join('/'));
const fileSet = new Set(files);
const pages = new Map();

for (const file of files.filter((name) => name.endsWith('.html'))) {
  pages.set(file, load(await readFile(join(root, file), 'utf8')));
}

const home = pages.get('index.html');
const canonical = home?.('link[rel=canonical]').attr('href');
if (!canonical) throw new Error('The home page needs a canonical URL.');
const origin = new URL(canonical).origin;
const errors = [];
let checked = 0;

function check(link, base, source) {
  if (!link) return;
  let url;
  let path;
  try {
    url = new URL(link, base);
    if (url.origin !== origin || !['https:', 'http:'].includes(url.protocol)) return;
    path = decodeURIComponent(url.pathname.replace(/^\//, ''));
  } catch {
    errors.push(`${source}: malformed URL "${link}"`);
    return;
  }

  checked++;
  const target = [path, `${path.replace(/\/$/, '')}/index.html`.replace(/^\//, '')]
    .find((candidate) => fileSet.has(candidate));

  if (!target) {
    errors.push(`${source}: missing target "${link}"`);
    return;
  }

  if (url.hash && pages.has(target)) {
    try {
      const fragment = decodeURIComponent(url.hash.slice(1));
      const $ = pages.get(target);
      const found = $('[id]').toArray().some((element) => $(element).attr('id') === fragment);
      if (!found) errors.push(`${source}: missing fragment "${link}"`);
    } catch {
      errors.push(`${source}: malformed fragment "${link}"`);
    }
  }
}

for (const [file, $] of pages) {
  const pagePath = `/${file.replace(/(^|\/)index\.html$/, '$1')}`;
  const base = new URL(pagePath, origin);
  $('a[href], link[href], img[src], script[src], meta[property="og:image"]').each((_, element) => {
    const node = $(element);
    check(node.attr('href') ?? node.attr('src') ?? node.attr('content'), base, file);
  });
}

const xmlFiles = files.filter((file) => file.endsWith('.xml'));
for (const expected of ['rss.xml', 'sitemap-index.xml']) {
  if (!xmlFiles.includes(expected)) errors.push(`Missing ${expected}`);
}
for (const file of xmlFiles) {
  const $ = load(await readFile(join(root, file), 'utf8'), { xml: true });
  const targets = $('loc, item > link');
  if (targets.length === 0) errors.push(`${file}: no published URLs`);
  targets.each((_, element) => check($(element).text(), origin, file));
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Verified ${checked} local URLs across ${pages.size} HTML pages and ${xmlFiles.length} XML files.`);
}
