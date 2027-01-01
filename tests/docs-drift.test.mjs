// Pins what the docs and comments claim to what the repo does (drift sweep 2026-12-29).
// `todo` = known drift, reported but not failing. Fix the drift, then remove the `todo`.
// Run: node --test tests/*.test.mjs   (Node >= 22.15, no dependencies)
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const html = read('index.html');
const READMES = ['README.md', 'README.en.md'];
const workflows = fs.readdirSync(new URL('.github/workflows/', root)).map((f) => read('.github/workflows/' + f)).join('\n');

test('README links to repo files resolve', () => {
  for (const f of READMES) {
    const links = [...read(f).matchAll(/\]\((?!https?:)([^)#]+)/g)].map((m) => m[1]);
    assert.ok(links.length > 0, f);
    for (const l of links) assert.ok(fs.existsSync(new URL(l, root)), `${f} -> ${l}`);
  }
});

test('the vendored smoke script is the one RESULTS.md names (never edited here)', () => {
  const md5 = createHash('md5').update(read('.smoke/check-site.py')).digest('hex');
  assert.ok(read('.smoke/RESULTS.md').includes(md5), md5);
});

test('README does not say "no trackers" while the page sends analytics', { todo: 'README predates PostHog (6ea0564)' }, () => {
  assert.match(html, /posthog\.com/, 'analytics gone: this test can go too');
  for (const f of READMES) assert.doesNotMatch(read(f), /無 tracker|no trackers/i, f);
});

test('the inlined analytics module carries the fleet privacy guardrails', { todo: 'stale copy, v1.1.0; canonical is hectorchanht/dawn-analytics' }, () => {
  for (const k of ['$ip:', '$geoip_disable:', '$process_person_profile:']) assert.ok(html.includes(k), k);
});

test('the page offers the analytics opt-out its comment promises', { todo: 'no control calls DA.setOptOut' }, () => {
  assert.match(html, /DA\.setOptOut\((?!true\/false)/);
});

test('every I18N key is used by the page', { todo: 'footStudio lost its element in 97c7051' }, () => {
  const table = new Function(html.match(/var I18N = [\s\S]*?\n};/)[0] + ' return I18N;')();
  assert.deepEqual(Object.keys(table.en).filter((k) => !html.includes(`data-i18n="${k}"`)), []);
});

test('a workflow runs this test suite', { todo: 'tests/ runs only by hand' }, () => {
  assert.match(workflows, /node --test/);
});

test('the public page ships a sitemap and structured data', { todo: 'neither exists yet' }, () => {
  assert.ok(fs.existsSync(new URL('sitemap.xml', root)), 'sitemap.xml');
  assert.match(html, /application\/ld\+json/);
});
