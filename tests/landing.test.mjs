// The two inline scripts of index.html: the EN / 繁中 switch and the Dawn Analytics client.
// They run in a vm against a small fake DOM; nothing is sent over the network.
// Run: node --test tests/*.test.mjs   (Node >= 22.15, no dependencies)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const i18nSrc = scripts.find((s) => s.includes('var I18N'));
const analyticsSrc = scripts.find((s) => s.includes('window.DA ='));
const markup = html.replace(/<script>[\s\S]*?<\/script>/g, '');
// Static text of each data-i18n element (no element nests its own tag name).
const slots = [...markup.matchAll(/<(\w+)[^>]*\sdata-i18n="([^"]+)"[^>]*>([\s\S]*?)<\/\1>/g)].map((m) => ({ key: m[2], text: m[3] }));

// ------------------------------------------------------------------ language switch

function el(attrs, innerHTML = '') {
  const on = {};
  return {
    innerHTML, attrs,
    getAttribute: (k) => attrs[k] ?? null,
    setAttribute: (k, v) => { attrs[k] = v; },
    addEventListener: (t, f) => { on[t] = f; },
    click() { on.click.call(this); },
  };
}

function loadPage() {
  const els = slots.map((s) => el({ 'data-i18n': s.key }));
  const buttons = [...markup.matchAll(/<button[^>]*data-lang="(\w+)"/g)].map((m) => el({ 'data-lang': m[1] }));
  const document = {
    documentElement: { lang: '' },
    querySelectorAll: (q) => ({ '[data-i18n]': els, '.lang-switch button': buttons })[q],
  };
  const ctx = vm.createContext({ document });
  vm.runInContext(i18nSrc, ctx);
  return { document, els, buttons, I18N: ctx.I18N, button: (l) => buttons.find((b) => b.attrs['data-lang'] === l) };
}

test('every translatable element has copy in both languages', () => {
  const { I18N } = loadPage();
  assert.equal(slots.length, (markup.match(/data-i18n="/g) || []).length, 'the test parser found every slot');
  assert.ok(slots.length > 0);
  for (const { key } of slots) for (const l of ['en', 'zh']) assert.ok(I18N[l][key]?.trim(), `${l}.${key}`);
  assert.deepEqual(Object.keys(I18N.en).sort(), Object.keys(I18N.zh).sort());
});

test('the static HTML (no JavaScript, crawlers) matches the English table', () => {
  const { I18N } = loadPage();
  for (const { key, text } of slots) assert.equal(text, I18N.en[key], key);
});

test('first load fills English without a click', () => {
  const p = loadPage();
  assert.equal(p.document.documentElement.lang, 'en');
  for (const e of p.els) assert.equal(e.innerHTML, p.I18N.en[e.attrs['data-i18n']]);
  assert.equal(p.button('en').attrs['aria-pressed'], 'true');
  assert.equal(p.button('zh').attrs['aria-pressed'], 'false');
});

test('繁中 swaps the copy, html lang and pressed state, and EN swaps them back', () => {
  const p = loadPage();
  for (const [l, htmlLang] of [['zh', 'zh-Hant'], ['en', 'en']]) {
    p.button(l).click();
    assert.equal(p.document.documentElement.lang, htmlLang);
    for (const e of p.els) assert.equal(e.innerHTML, p.I18N[l][e.attrs['data-i18n']]);
    for (const b of p.buttons) assert.equal(b.attrs['aria-pressed'], String(b.attrs['data-lang'] === l));
  }
});

// ------------------------------------------------------------------ analytics

function loadAnalytics({ storage = {}, dnt = null, beacon = true, storageBlocked = false } = {}) {
  const sent = [], on = {}, via = [];
  let tick = null;
  const listen = (t, f) => { (on[t] ??= []).push(f); };
  const fire = (t, ev = {}) => (on[t] || []).forEach((f) => f(ev));
  const deliver = (how, url, body) => { via.push(how); sent.push({ url, ...JSON.parse(body) }); };
  const document = { documentElement: { lang: 'en' }, visibilityState: 'visible', addEventListener: listen };
  const navigator = { doNotTrack: dnt };
  if (beacon) navigator.sendBeacon = (url, blob) => { if (beacon === 'full') return false; deliver('beacon', url, blob.text); return true; };
  const localStorage = {
    getItem: (k) => { if (storageBlocked) throw new Error('blocked'); return storage[k] ?? null; },
    setItem: (k, v) => { if (storageBlocked) throw new Error('blocked'); storage[k] = v; },
    removeItem: (k) => { if (storageBlocked) throw new Error('blocked'); delete storage[k]; },
  };
  const location = { pathname: '/', host: 'opentriad.dawnstudio.app', href: 'https://opentriad.dawnstudio.app/' };
  // In a browser window IS the global object, so `window.DA = …` also defines a bare `DA`.
  const window = vm.createContext({
    localStorage, document, navigator, location, crypto, URL,
    innerWidth: 320, addEventListener: listen,
    Blob: class { constructor(parts) { this.text = parts.join(''); } },
    fetch: (url, o) => { deliver('fetch', url, o.body); return Promise.resolve(); },
    setInterval: (f) => { tick = f; return 1; },
    clearInterval: () => { tick = null; },
  });
  window.window = window;
  vm.runInContext(analyticsSrc, window);
  return {
    DA: window.DA, storage, sent, via, document, fire,
    tick: () => tick?.(),
    events: () => sent.flatMap((s) => s.batch.map((e) => e.event)),
    batch: () => sent.flatMap((s) => s.batch),
    // Browser order when a tab navigates away or closes: pagehide, then visibility becomes hidden.
    leave() { fire('pagehide'); document.visibilityState = 'hidden'; fire('visibilitychange'); },
  };
}

test('a visit sends session_start and pageview on the 5 s flush, once', () => {
  const p = loadAnalytics();
  assert.deepEqual(p.sent, []);
  p.tick(); p.tick();
  assert.deepEqual(p.events(), ['session_start', 'pageview']);
  assert.equal(p.sent[0].url, 'https://us.i.posthog.com/batch/');
  const e = p.batch()[1];
  assert.equal(e.distinct_id, p.storage['dawn-anon-id']);
  assert.equal(e.properties.game, 'opentriad');
  assert.equal(e.properties.product_type, 'site');
  assert.equal(e.properties.platform, 'mobile');
  assert.equal(e.properties.page, '/');
});

test('a returning visitor keeps the anonymous id and reports days since last visit', () => {
  const p = loadAnalytics({ storage: { 'dawn-anon-id': 'known', 'dawn-last-visit': String(Date.now() - 3 * 86400000 - 1000) } });
  p.tick();
  const back = p.batch().find((e) => e.event === 'return_visit');
  assert.equal(back.properties.days_since_last, 3);
  assert.equal(back.distinct_id, 'known');
});

test('opt-out flag and Do Not Track: nothing is sent and no id is stored', () => {
  for (const o of [{ storage: { 'dawn-analytics-off': '1' } }, { dnt: '1' }]) {
    const p = loadAnalytics(o);
    p.DA.track('x'); p.tick(); p.leave();
    assert.deepEqual(p.sent, []);
    assert.equal(p.storage['dawn-anon-id'], undefined);
  }
});

test('opting out mid-visit sends one last event, drops the id and stops', () => {
  const p = loadAnalytics();
  p.DA.setOptOut(true);
  assert.equal(p.events().at(-1), 'analytics_optout');
  assert.equal(p.storage['dawn-anon-id'], undefined);
  assert.equal(p.storage['dawn-analytics-off'], '1');
  const n = p.events().length;
  p.DA.track('x'); p.DA.flush(); p.leave();
  assert.equal(p.events().length, n);
});

test('blocked storage does not break the page; fetch is used without sendBeacon', () => {
  const p = loadAnalytics({ storageBlocked: true, beacon: false });
  p.tick();
  assert.deepEqual(p.events(), ['session_start', 'pageview']);
  assert.deepEqual(p.via, ['fetch']);
});

test('a beacon the browser refuses is sent by fetch instead, once', () => {
  const p = loadAnalytics({ beacon: 'full' });
  p.tick();
  assert.deepEqual(p.events(), ['session_start', 'pageview']);
  assert.deepEqual(p.via, ['fetch']);
});

test('ten queued events go out at once, without waiting for the 5 s flush', () => {
  const p = loadAnalytics();
  for (let i = 3; i < 10; i++) p.DA.track('e' + i);
  assert.equal(p.events().length, 0);
  p.DA.track('e10');
  assert.equal(p.events().length, 10);
});

test('clicks report other hosts only, and data-cta ids', () => {
  const p = loadAnalytics();
  const click = (href, cta) => {
    const a = { href, parentNode: p.document, getAttribute: (k) => (k === 'data-cta' ? cta ?? null : null) };
    p.fire('click', { target: { parentNode: a, getAttribute: () => null, closest: () => a } });
  };
  click('https://opentriad.dawnstudio.app/#top');
  click('https://dawnstudio.app/canon', 'canon');
  p.tick();
  const got = p.batch().slice(2).map((e) => [e.event, e.properties.cta_id ?? e.properties.dest]);
  assert.deepEqual(got, [['cta_click', 'canon'], ['outbound', 'dawnstudio.app']]);
});

test('switching to another tab flushes the queue', () => {
  const p = loadAnalytics();
  p.document.visibilityState = 'hidden';
  p.fire('visibilitychange');
  assert.deepEqual(p.events(), ['session_start', 'pageview']);
});

// KNOWN BUG, product code not changed here: endSession() sets state.enabled = false and then calls flush(),
// which returns early when not enabled. Remove `todo` once the shared Dawn Analytics module is fixed.
const BUG = 'endSession() disables the client before flush()';

test('leaving the page sends session_end', { todo: BUG }, () => {
  const p = loadAnalytics();
  p.tick();
  p.leave();
  assert.ok(p.events().includes('session_end'));
});

test('a visit shorter than the 5 s flush still sends its pageview', { todo: BUG }, () => {
  const p = loadAnalytics();
  p.leave();
  assert.ok(p.events().includes('pageview'));
});
