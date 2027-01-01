// The archive: cards.json is the one source, every claim is labelled and sourced, and the pages say what it says.
// Run: node --test tests/*.test.mjs   (Node >= 22.15; the browser test is skipped when no Chrome is found)
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { build, counts } from '../scripts/build.mjs';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const data = JSON.parse(read('cards.json'));
const index = read('index.html');
const allow = JSON.parse(read('_routes.json')).exclude;
const copy = () => structuredClone(data);
const table = (html) => new Function(html.match(/var I18N = [\s\S]*?\n};/)[0] + ' return I18N;')();

test('the committed pages are what cards.json builds', () => {
  for (const [p, text] of Object.entries(build(data, index))) assert.ok(read(p) === text, `${p} is stale: run node scripts/build.mjs`);
});

test('every claim on a page wears exactly one known label and links its sources', () => {
  for (const card of data.cards) {
    const claims = read(`${card.slug}.html`).match(/<div class="claim"[\s\S]*?<\/ul><\/div>/g);
    assert.equal(claims.length, card.sections.flatMap((s) => s.claims).length);
    for (const c of claims) {
      const labels = [...c.matchAll(/class="lbl lbl-(\w+)"/g)].map((m) => m[1]);
      assert.equal(labels.length, 1, c);
      assert.ok(data.labels[labels[0]], labels[0]);
      assert.match(c, /<a href="https:\/\/[^"]+"/);
    }
  }
});

test('a claim with no source, an unknown label, a missing language or a missing card stops the build', () => {
  const claim = (d) => d.cards[0].sections[0].claims[0];
  const bad = {
    'needs a source': (d) => { claim(d).sources = []; },
    'unknown source': (d) => { claim(d).sources = ['nope']; },
    'unknown label': (d) => { claim(d).label = 'true-story'; },
    'both languages': (d) => { claim(d).text[1] = ''; },
    'missing card': (d) => { d.queue[1].card = 'nope'; },
  };
  for (const [why, breakIt] of Object.entries(bad)) {
    const d = copy();
    breakIt(d);
    assert.throws(() => build(d, index), new RegExp(why), why);
  }
});

test('counts on the home page follow the data', () => {
  const now = counts(data);
  assert.equal(now.queue, 11);
  const d = copy();
  d.cards.push({ ...structuredClone(d.cards[0]), slug: 'vietnam', checked: '2030-02-03' });
  d.queue[1].card = 'vietnam';
  const html = build(d, index)['index.html'];
  const en = table(html).en, status = `${en.statusLine} ${en.statusBody}`;
  assert.match(status, new RegExp(`${now.cards + 1} cards published \\(2030-02-03\\)`));
  assert.match(status, new RegExp(`${now.waiting - 1} of the 11 entries`));
  assert.match(html, /<a href="\/vietnam"/);
});

test('each card: both languages, static text equals the English table, own head, in the sitemap', () => {
  for (const { slug } of data.cards) {
    const html = read(`${slug}.html`), t = table(html), url = `https://opentriad.dawnstudio.app/${slug}`;
    assert.deepEqual(Object.keys(t.en), Object.keys(t.zh));
    for (const [, key] of html.matchAll(/data-i18n="(\w+)"/g)) {
      assert.ok(t.zh[key], key);
      assert.ok(html.includes(`data-i18n="${key}">${t.en[key]}</`), key);
    }
    assert.equal(html.match(/rel="canonical" href="([^"]+)"/)[1], url);
    assert.equal(html.match(/og:url" content="([^"]+)"/)[1], url);
    assert.equal(html.match(/og:image" content="([^"]+)"/)[1], `https://opentriad.dawnstudio.app/og-${slug}.png`);
    assert.equal(JSON.parse(html.match(/ld\+json">([^<]*)</)[1]).url, url);
    assert.ok(read('sitemap.xml').includes(`<loc>${url}</loc>`));
    for (const p of [`/${slug}`, `/og-${slug}.png`, '/sitemap.xml', '/robots.txt']) assert.ok(allow.includes(p), `${p} is published`);
    const png = fs.readFileSync(new URL(`../og-${slug}.png`, import.meta.url));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
  }
});

const CHROME = [process.env.CHECK_SITE_CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));

test('320 px phone: a card page fits, and 繁中 shows Chinese', { skip: !CHROME && 'no Chrome' }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opentriad-card-'));
  const harness = `<!doctype html><pre id="out"></pre><script>
    localStorage.setItem('dawn-analytics-off', '1');
    var f = document.createElement('iframe');
    f.style.cssText = 'width:320px;height:640px;border:0';
    f.onload = function () {
      var d = f.contentDocument;
      d.querySelector('.legend').open = true;
      var r = ['zh', 'en'].map(function (l) {
        d.querySelector('[data-lang=' + l + ']').click();
        return { h1: d.querySelector('h1').textContent, width: d.documentElement.scrollWidth };
      });
      document.getElementById('out').textContent = 'RESULT' + JSON.stringify(r) + 'END';
    };
    f.src = '/${data.cards[0].slug}';
    document.body.appendChild(f);
  </script>`;
  const server = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname;
    if (p !== '/harness' && !allow.includes(p)) return res.writeHead(404).end();
    if (!path.extname(p)) res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(p === '/harness' ? harness : fs.readFileSync(new URL(`..${path.extname(p) ? p : `${p}.html`}`, import.meta.url)));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const out = await new Promise((done) => execFile(CHROME, ['--headless', '--disable-gpu', '--no-sandbox', '--no-first-run', `--user-data-dir=${dir}`,
    '--virtual-time-budget=6000', '--dump-dom', `http://127.0.0.1:${server.address().port}/harness`], { timeout: 60000, maxBuffer: 1 << 24 }, (_, stdout) => done(stdout)));
  const got = JSON.parse(out.match(/RESULT(\[.*\])END/)?.[1] ?? 'null');
  assert.ok(got, 'the page loaded in Chrome');
  assert.ok(got[0].h1.includes(data.cards[0].title[1]), got[0].h1);
  assert.ok(got[1].h1.includes(data.cards[0].title[0]), got[1].h1);
  for (const x of got) assert.ok(x.width <= 320, `content is ${x.width}px wide`);
});
