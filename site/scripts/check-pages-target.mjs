const pagesOrigin = 'https://galileol.github.io';
const pagesBase = '/galileo-blog';

if (![pagesOrigin, `${pagesOrigin}/`].includes(process.env.SITE_URL)) {
  throw new Error(`Pages requires SITE_URL=${pagesOrigin}.`);
}

if (![pagesBase, `${pagesBase}/`].includes(process.env.SITE_BASE)) {
  throw new Error(`Pages requires SITE_BASE=${pagesBase}.`);
}
