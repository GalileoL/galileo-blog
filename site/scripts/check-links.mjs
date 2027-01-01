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
const configuredBase = (process.env.SITE_BASE || '/').replace(/\/?$/, '/');
const expectedHome = new URL(configuredBase, process.env.SITE_URL || 'http://localhost:4321');
if (canonical !== expectedHome.href) {
  throw new Error(`The home canonical is ${canonical}; expected ${expectedHome.href}.`);
}
const { origin, pathname: mount } = expectedHome;
const errors = [];
let checked = 0;

function check(link, base, source, { absolute = false } = {}) {
  if (!link) return;
  let url;
  let path;
  try {
    url = absolute ? new URL(link) : new URL(link, base);
    if (url.origin !== origin || !['https:', 'http:'].includes(url.protocol)) {
      if (absolute) errors.push(`${source}: metadata must use the configured origin "${link}"`);
      return;
    }
    if (!url.pathname.startsWith(mount)) {
      errors.push(`${source}: URL escapes the site mount "${link}"`);
      return;
    }
    path = decodeURIComponent(url.pathname.slice(mount.length));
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
  const pagePath = file.replace(/(^|\/)index\.html$/, '$1');
  const base = new URL(pagePath, expectedHome);
  if (file !== '404.html' && $('link[rel=canonical]').attr('href') !== base.href) {
    errors.push(`${file}: expected canonical URL "${base.href}"`);
  }
  if (file !== '404.html' && $('meta[property="og:url"]').attr('content') !== base.href) {
    errors.push(`${file}: expected Open Graph URL "${base.href}"`);
  }
  // Pages cached before a deploy would request a stylesheet that no longer exists.
  if ($('link[rel=stylesheet]').length) errors.push(`${file}: stylesheets must be inlined`);
  $('a[href], link[href], img[src], script[src], meta[property="og:image"]').each((_, element) => {
    const node = $(element);
    const absolute = node.is('link[rel=canonical], link[type="application/rss+xml"], meta[property="og:image"]');
    check(node.attr('href') ?? node.attr('src') ?? node.attr('content'), base, file, { absolute });
  });
  $('astro-island').each((_, element) => {
    check($(element).attr('component-url'), base, file);
    check($(element).attr('renderer-url'), base, file);
  });
}

const xmlFiles = files.filter((file) => file.endsWith('.xml'));
for (const expected of ['rss.xml', 'sitemap-index.xml']) {
  if (!xmlFiles.includes(expected)) errors.push(`Missing ${expected}`);
}
for (const file of xmlFiles) {
  const $ = load(await readFile(join(root, file), 'utf8'), { xml: true });
  const targets = $('loc, channel > link, item > link, item > guid[isPermaLink="true"]');
  if (targets.length === 0) errors.push(`${file}: no published URLs`);
  targets.each((_, element) => check($(element).text(), expectedHome, file, { absolute: true }));
}

const robots = await readFile(join(root, 'robots.txt'), 'utf8');
const sitemap = robots.match(/^Sitemap:\s*(.+)$/m)?.[1];
if (sitemap !== new URL('sitemap-index.xml', expectedHome).href) {
  errors.push('robots.txt: expected the sitemap URL under the site mount');
} else {
  check(sitemap, expectedHome, 'robots.txt');
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log(`Verified ${checked} local URLs across ${pages.size} HTML pages and ${xmlFiles.length} XML files.`);
}
