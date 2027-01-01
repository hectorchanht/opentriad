// functions/_middleware.js decides what the public can download: a mistake here serves repo files or 404s the site.
// Run: node --test tests/*.test.mjs   (Node >= 22.15, no dependencies)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import test from 'node:test';

// Cloudflare's bundler accepts a bare JSON import; Node needs the import attribute, so add it here.
registerHooks({
  resolve(spec, ctx, next) {
    const r = next(spec, spec.endsWith('.json') ? { ...ctx, importAttributes: { type: 'json' } } : ctx);
    return spec.endsWith('.json') ? { ...r, importAttributes: { type: 'json' } } : r;
  },
});
const { isPublic, onRequest } = await import('../functions/_middleware.js');
const routes = JSON.parse(fs.readFileSync(new URL('../_routes.json', import.meta.url), 'utf8'));

const HOST = 'https://opentriad.dawnstudio.app';
async function call(path, method = 'GET') {
  const seen = { next: 0, assets: [] };
  const res = await onRequest({
    request: new Request(HOST + path, { method }),
    env: { ASSETS: { fetch: async (u) => { seen.assets.push(new URL(u).pathname); return new Response('NOT FOUND PAGE'); } } },
    next: async () => { seen.next++; return new Response('ASSET'); },
  });
  return { res, seen };
}

test('every allowlisted path is served, with or without a query string', async () => {
  for (const p of routes.exclude) for (const path of [p, p + '?utm_source=x']) {
    const { res, seen } = await call(path);
    assert.equal(seen.next, 1, path);
    assert.equal(await res.text(), 'ASSET', path);
  }
});

test('the spellings Pages redirects to a public page are let through', () => {
  for (const p of ['/index', '/index.html', '/404.html', '/404/']) assert.equal(isPublic(p), true, p);
});

const PRIVATE = ['/README.md', '/README.en.md', '/_routes.json', '/dawn-publish.json', '/functions/_middleware.js',
  '/scripts/dawn-chrome.mjs', '/.smoke/check-site.py', '/.github/workflows/smoke.yml', '/.git/config',
  '/tests/middleware.test.mjs', '/no-such-page'];

test('repo-only and unknown paths answer 404 with the site page, never the file', async () => {
  for (const p of PRIVATE) {
    const { res, seen } = await call(p);
    assert.equal(res.status, 404, p);
    assert.equal(await res.text(), 'NOT FOUND PAGE', p);
    assert.equal(seen.next, 0, p);
    assert.deepEqual(seen.assets, ['/404'], p);
  }
});

test('near-misses of a public path stay private', () => {
  for (const p of ['/og.png.bak', '/OG.PNG', '//og.png', '/x/og.png', '/og.png/../README.md', '/%2e%2e/README.md']) {
    assert.equal(isPublic(p), false, p);
  }
});

test('404 responses are uncached HTML with the hardening headers', async () => {
  const { res } = await call('/README.md');
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
});

test('HEAD on a private path is a 404 with no body; POST is refused the same way', async () => {
  const head = await call('/README.md', 'HEAD');
  assert.equal(head.res.status, 404);
  assert.equal(head.res.body, null);
  const post = await call('/README.md', 'POST');
  assert.equal(post.res.status, 404);
  assert.equal(post.seen.next, 0);
});
