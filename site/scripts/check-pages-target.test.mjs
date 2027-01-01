import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const script = fileURLToPath(new URL('./check-pages-target.mjs', import.meta.url));
const origin = 'https://galileol.github.io';
const base = '/galileo-blog';

const cases = [
  { label: 'production origin and base', url: origin, siteBase: base },
  { label: 'optional trailing slashes', url: `${origin}/`, siteBase: `${base}/` },
  { label: 'missing origin', url: '', siteBase: base, error: 'requires SITE_URL=' },
  { label: 'localhost origin', url: 'http://localhost:4321', siteBase: base, error: 'requires SITE_URL=' },
  { label: 'production origin with a path', url: `${origin}${base}`, siteBase: base, error: 'requires SITE_URL=' },
  { label: 'missing base', url: origin, siteBase: '', error: 'requires SITE_BASE=' },
  { label: 'incorrect base', url: origin, siteBase: '/', error: 'requires SITE_BASE=' },
];

for (const { label, url, siteBase, error } of cases) {
  test(label, () => {
    const result = spawnSync(process.execPath, [script], {
      env: { ...process.env, SITE_URL: url, SITE_BASE: siteBase },
      encoding: 'utf8',
    });

    assert.equal(result.status, error ? 1 : 0, result.stderr);
    if (error) assert.ok(result.stderr.includes(error), result.stderr);
  });
}
