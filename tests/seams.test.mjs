// Seams no other test covers: published files, the 404 page, the two CI gates themselves, and the page in a real browser.
// The gate tests answer "would CI go red?": a gate that cannot fail protects nothing.
// Nothing leaves this machine. Needs python3; the browser test is skipped when no Chrome is found.
// Run: node --test tests/*.test.mjs   (Node >= 22.15, no dependencies)
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const html = read('index.html');
const notFound = read('404.html');
const manifest = JSON.parse(read('site.webmanifest'));
const allow = JSON.parse(read('_routes.json')).exclude;
const ORIGIN = `https://${JSON.parse(read('dawn-publish.json')).host}`;

function tmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opentriad-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const run = (cmd, args, env = {}) => new Promise((done) => {
  execFile(cmd, args, { env: { ...process.env, ...env }, timeout: 60000, maxBuffer: 1 << 24 }, (err, stdout, stderr) => {
    done({ code: err ? err.code : 0, stdout, stderr });
  });
});
async function serve(t, handler) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}

// ------------------------------------------------------------------ published files

/** Same-site paths a page asks for (href, src, og:image, …), without query or hash. */
function localPaths(doc) {
  const clean = doc.replace(/<script>[\s\S]*?<\/script>/g, '');
  return [...clean.matchAll(/\s(?:href|src|content)="([^"]+)"/g)].map((m) => m[1])
    .filter((v) => /^(\/(?!\/)|https?:)/.test(v)).map((v) => new URL(v, ORIGIN))
    .filter((u) => u.origin === ORIGIN).map((u) => u.pathname);
}
// Pages serves /korea from korea.html.
const fileOf = (p) => (p === '/' ? 'index.html' : path.extname(p) ? p.slice(1) : `${p.slice(1)}.html`);

test('every site file the pages and the manifest ask for exists and is on the allowlist', () => {
  const asked = new Set([...localPaths(html), ...localPaths(notFound), ...manifest.icons.map((i) => i.src), manifest.start_url]);
  for (const p of ['/', '/og.png', '/icon-192.png', '/icon-512.png', '/site.webmanifest']) assert.ok(asked.has(p), `parser found ${p}`);
  for (const p of asked) {
    assert.ok(fs.existsSync(path.join(root, fileOf(p))), `${p} is in the repo`);
    assert.ok(allow.includes(p), `${p} would answer 404: not in _routes.json`);
  }
});

test('every allowlist entry is a real file', () => {
  for (const p of allow) assert.ok(fs.existsSync(path.join(root, fileOf(p))), p);
});

test('images have the pixel size the page and the manifest declare', () => {
  const size = (p) => { const b = fs.readFileSync(path.join(root, p)); return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`; };
  for (const i of manifest.icons) assert.equal(size(i.src), i.sizes, i.src);
  const og = (k) => html.match(new RegExp(`og:image:${k}" content="(\\d+)"`))[1];
  assert.equal(size('og.png'), `${og('width')}x${og('height')}`);
  assert.equal(size('favicon-32.png'), '32x32');
});

test('canonical, og:url and the published host agree', () => {
  assert.equal(html.match(/<link rel="canonical" href="([^"]+)"/)?.[1], ORIGIN + '/');
  assert.equal(html.match(/property="og:url" content="([^"]+)"/)?.[1], ORIGIN + '/');
});

test('the 404 page works without its remote script: both languages, a way home, not indexed', () => {
  const body = notFound.replace(/<script[\s\S]*?<\/script>/g, '');
  assert.match(body, /<h1>[^<]*not here[^<]*找不到[^<]*<\/h1>/);
  assert.match(body, /<a href="\/">[^<]*返回/);
  assert.match(body, /<meta name="robots" content="noindex">/);
});

// ------------------------------------------------------------------ CI gate: scripts/dawn-chrome.mjs

/** Runs the wrapper with fetch() replaced, so the shared component is `component`. */
async function chrome(t, { component = '', status = 200, cmd = 'check', offline = false }) {
  const dir = tmp(t);
  const answer = offline ? 'throw new TypeError("offline")' : `return new Response(${JSON.stringify(component)}, { status: ${status} })`;
  const preload = 'data:text/javascript,' + encodeURIComponent(`globalThis.fetch = async () => { ${answer}; };`);
  const r = await run(process.execPath, ['--import', preload, path.join(root, 'scripts/dawn-chrome.mjs'), cmd], { TMPDIR: dir });
  return { ...r, left: fs.readdirSync(dir).filter((f) => f.startsWith('dawn-chrome-')) };
}

test('chrome gate: passes when the component says OK, on this repo, and cleans up', async (t) => {
  const r = await chrome(t, { component: 'console.log("dawn-chrome: OK", JSON.stringify(process.argv.slice(2)));' });
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.slice(r.stdout.indexOf('['))), ['check', path.resolve(root)]);
  assert.deepEqual(r.left, []);
});

test('chrome gate: red on drift, a silent component, an HTTP error and no network', async (t) => {
  const drift = await chrome(t, { component: 'console.error("drift in index.html"); process.exit(3);' });
  assert.equal(drift.code, 3);
  assert.match(drift.stderr, /drift in index\.html/);
  assert.equal((await chrome(t, { component: '' })).code, 1, 'silent component');
  assert.equal((await chrome(t, { component: 'console.log("dawn-chrome: OK")', status: 503 })).code, 1, 'HTTP 503');
  assert.notEqual((await chrome(t, { offline: true })).code, 0, 'offline');
});

// ------------------------------------------------------------------ CI gate: .smoke/check-site.py

async function smoke(args) {
  const r = await run('python3', [path.join(root, '.smoke/check-site.py'), '--json', ...args], { CHECK_SITE_CHROME: 'none', PYTHONDONTWRITEBYTECODE: '1' });
  assert.ok(r.stdout, r.stderr);
  const checks = JSON.parse(r.stdout).targets.flatMap((x) => x.checks);
  return { code: r.code, failed: checks.filter((c) => !c.pass).map((c) => c.check) };
}

test('smoke gate: green on this site, and each kind of breakage turns its own check red', async (t) => {
  const cases = {
    intact: [() => {}, 0, []],
    'no END GOAL': [(s) => s.edit(/END GOAL/g, 'Aim'), 1, ['goal']],
    'no ROADMAP': [(s) => s.edit(/ROADMAP/g, 'Later'), 1, ['roadmap']],
    'no 繁中 button': [(s) => s.edit(/<button[^>]*data-lang="zh"[^>]*>.*?<\/button>/, ''), 1, ['lang']],
    'empty page': [(s) => s.edit(/<body>[\s\S]*<\/body>/, '<body></body>'), 1, ['text', 'goal', 'roadmap', 'lang']],
    'no share image': [(s) => s.rm('og.png'), 1, ['og']],
    'share image of the wrong size': [(s) => s.cp('icon-512.png', 'og.png'), 1, ['og']],
    'missing logo': [(s) => s.rm('icon-192.png'), 1, ['assets']],
    'no index.html': [(s) => s.rm('index.html'), 2, ['load']],
  };
  for (const [name, [breakIt, code, failed]] of Object.entries(cases)) {
    const dir = tmp(t);
    const at = (f) => path.join(dir, f);
    for (const p of allow) fs.copyFileSync(path.join(root, fileOf(p)), at(fileOf(p)));
    breakIt({
      rm: (f) => fs.rmSync(at(f)),
      cp: (a, b) => fs.copyFileSync(at(a), at(b)),
      edit(from, to) {
        const out = html.replace(from, to);
        assert.notEqual(out, html, `${name}: the edit matched`);
        fs.writeFileSync(at('index.html'), out);
      },
    });
    assert.deepEqual(await smoke(['--repo', dir, '--no-live']), { code, failed }, name);
  }
});

test('smoke gate: a live site that answers 500 is red', async (t) => {
  const url = await serve(t, (_, res) => { res.statusCode = 500; res.end('down'); });
  assert.deepEqual(await smoke(['--live', url + '/']), { code: 2, failed: ['load'] });
});

// ------------------------------------------------------------------ the page in a real browser

const CHROME = [process.env.CHECK_SITE_CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));

test('320 px phone: no sideways scroll in either language, and 繁中 works by click', { skip: !CHROME && 'no Chrome' }, async (t) => {
  // Analytics is opted out before the page loads, so this visit is never counted.
  const harness = `<!doctype html><pre id="out"></pre><script>
    localStorage.setItem('dawn-analytics-off', '1');
    var f = document.createElement('iframe');
    f.style.cssText = 'width:320px;height:640px;border:0';
    f.onload = function () {
      var d = f.contentDocument, r = [];
      ['zh', 'en'].forEach(function (l) {
        d.querySelector('[data-lang=' + l + ']').click();
        r.push({ lang: d.documentElement.lang, title: d.querySelector('[data-i18n=whatTitle]').textContent,
          view: f.contentWindow.innerWidth, width: d.documentElement.scrollWidth });
      });
      document.getElementById('out').textContent = 'RESULT' + JSON.stringify({ r: r, off: f.contentWindow.DA._state.enabled !== true }) + 'END';
    };
    f.src = '/';
    document.body.appendChild(f);
  </script>`;
  const url = await serve(t, (req, res) => {
    const p = new URL(req.url, ORIGIN).pathname;
    if (p === '/harness') return res.setHeader('content-type', 'text/html; charset=utf-8').end(harness);
    if (!allow.includes(p)) return res.writeHead(404).end();
    if (p === '/') res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(fs.readFileSync(path.join(root, fileOf(p))));
  });
  const r = await run(CHROME, ['--headless', '--disable-gpu', '--no-sandbox', '--no-first-run', '--user-data-dir=' + tmp(t),
    '--virtual-time-budget=6000', '--dump-dom', url + '/harness']);
  const found = r.stdout.match(/RESULT(\{.*\})END/);
  assert.ok(found, 'the page loaded in Chrome: ' + r.stderr.slice(0, 500));
  const got = JSON.parse(found[1]);
  assert.equal(got.off, true, 'analytics stayed off');
  assert.deepEqual(got.r.map((x) => x.lang), ['zh-Hant', 'en']);
  assert.notEqual(got.r[0].title, got.r[1].title);
  for (const x of got.r) {
    assert.equal(x.view, 320);
    assert.ok(x.width <= 320, `${x.lang}: content is ${x.width}px wide`);
  }
});
