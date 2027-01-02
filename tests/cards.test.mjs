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
// A film backs only 'fiction', and Wikipedia alone is never 'documented'.
const filmsProveNothing = (claims) => {
  for (const c of claims) if (c.sources.some((s) => /^film-/.test(s))) assert.equal(c.label, 'fiction', c.text[0]);
  for (const c of claims) if (c.sources.every((s) => /^wiki-/.test(s))) assert.notEqual(c.label, 'documented', c.text[0]);
};
/** A card, its claims, and `only(re)`: the one claim whose English text matches. */
const open = (slug) => {
  const card = data.cards.find((c) => c.slug === slug), claims = card.sections.flatMap((s) => s.claims);
  return { card, claims, only: (re) => {
    const hit = claims.filter((c) => re.test(c.text[0]));
    assert.equal(hit.length, 1, String(re));
    return hit[0];
  } };
};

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
      assert.match(c, /<a href="https?:\/\/[^"]+"/); // one journal's PDF is served over http only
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
    'unknown chapter': (d) => { d.cards[0].chapter = 'nope'; },
  };
  for (const [why, breakIt] of Object.entries(bad)) {
    const d = copy();
    breakIt(d);
    assert.throws(() => build(d, index), new RegExp(why), why);
  }
});

test('counts on the home page follow the data', () => {
  assert.equal(counts(data).queue, 11);
  // a queue with several, one and no entries waiting: each needs its own words, in both languages
  const home = (waiting) => {
    const d = copy();
    d.cards.push({ ...structuredClone(d.cards[0]), slug: 'next-card', checked: '2030-02-03' });
    d.queue.forEach((q, i) => { if (i < waiting) delete q.card; else q.card = 'next-card'; });
    const html = build(d, index)['index.html'], { en, zh } = table(html);
    return { html, en: `${en.statusLine} ${en.statusBody}`, zh: zh.statusBody, list: html.match(/id="queue"[\s\S]*?class="sub"[^>]*>([^<]+)/)[1] };
  };
  const two = home(2), one = home(1), none = home(0);
  assert.match(two.en, new RegExp(`${data.cards.length + 1} cards published \\(2030-02-03\\)`));
  assert.match(two.en, /2 of the 11 entries in the excavation queue are still/);
  assert.match(two.list, /and 2 are still to be researched/);
  assert.match(one.en, /1 of the 11 entries in the excavation queue is still/);
  assert.match(one.list, /and 1 is still to be researched/);
  assert.match(one.zh, /尚有 1 項/);
  assert.match(none.en, /All 11 entries in the excavation queue now have a card/);
  assert.match(none.list, /^All 11 traditions on the list now have a card\.$/);
  assert.match(none.zh, /11 項，均已有卡片/);
  for (const t of [none.en, none.list, none.zh]) assert.doesNotMatch(t, /still to be researched|有待研究|\b0 /);
  assert.match(none.html, /<a href="\/next-card"/);
});

test('home lists every card once, under its own chapter, and counts the Hong Kong chapter', () => {
  const section = index.match(/<!--archive-->([\s\S]*?)<h3 id="queue"/)[1];
  const listed = section.split('<h3').slice(1).map((s) => [s.match(/>([^<]+)</)[1], [...s.matchAll(/class="entry" href="\/([^"]+)"/g)].map((m) => m[1])]);
  const expected = Object.entries(data.chapters).map(([id, name]) => [name[0], data.cards.filter((c) => c.chapter === id).map((c) => c.slug)]).filter(([, s]) => s.length);
  assert.deepEqual(listed, expected);
  assert.equal(listed.flatMap(([, s]) => s).length, data.cards.length);
  const d = copy(), hk = data.cards.filter((c) => c.chapter === 'hong-kong').length;
  d.cards.push({ ...structuredClone(d.cards.find((c) => c.chapter === 'hong-kong')), slug: 'one-more' });
  assert.match(table(build(d, index)['index.html']).en.statusBody, new RegExp(`Hong Kong chapter has ${hk + 1} cards so far`));
});

test('the Hung Mun card keeps legend and history apart', () => {
  const card = data.cards.find((c) => c.slug === 'hung-mun');
  const labels = (id) => new Set(card.sections.find((s) => s.id === id).claims.map((c) => c.label));
  assert.deepEqual([...labels('legend')], ['legend']);
  for (const id of ['legend-tested', 'archive', 'debate']) assert.ok(!labels(id).has('legend'), id);
  const says = (re) => card.sections.flatMap((s) => s.claims).filter((c) => re.test(c.text[0])).map((c) => c.label);
  assert.ok(says(/128 monks/).every((l) => l === 'legend') && says(/128 monks/).length);
  assert.ok(says(/1761/).every((l) => l === 'documented') && says(/1761/).length);
});

test('the names card: open questions stay open, and the law is quoted from its text', () => {
  const claims = data.cards.find((c) => c.slug === 'hong-kong-names').sections.flatMap((s) => s.claims);
  const only = (re) => { const hit = claims.filter((c) => re.test(c.text[0])); assert.equal(hit.length, 1, String(re)); return hit[0]; };
  for (const re of [/Three rivers of Guangdong/, /Which one is right/, /triangle/, /Did the branding end/, /How many members/]) assert.equal(only(re).label, 'uncertain', String(re));
  assert.equal(only(/united waters of the three rivers/).label, 'legend');
  assert.deepEqual(only(/8 January 1845/).sources, ['ordinance']);
  assert.ok(only(/older than British Hong Kong/).sources.includes('milne'));
});

test('the ranks card: the 1900 numbers stay as printed, and the meanings are never documented as fact', () => {
  const card = data.cards.find((c) => c.slug === 'ranks');
  const claims = card.sections.flatMap((s) => s.claims);
  const only = (re) => { const hit = claims.filter((c) => re.test(c.text[0])); assert.equal(hit.length, 1, String(re)); return hit[0]; };
  const printed = only(/earliest rank numbers we have read/);
  for (const text of printed.text) for (const n of [934, 489, 415, 943, 426, 983]) assert.ok(text.includes(String(n)), `${n} in ${text}`);
  assert.deepEqual(printed.sources, ['stanton']);
  for (const re of [/stand for Hung itself/, /108 heroes/, /64 hexagrams/, /128 monks/, /36 oaths/]) assert.equal(only(re).label, 'oral', String(re));
  for (const re of [/So the list moved/, /do not follow one rule/, /comes from the I Ching/, /rituals gone/]) assert.equal(only(re).label, 'uncertain', String(re));
  for (const c of claims) if (c.sources.every((s) => s.endsWith('wiki'))) assert.notEqual(c.label, 'documented', c.text[0]);
  const ladder = card.sections.find((s) => s.id === 'ladder').claims.map((c) => c.text[0].match(/^\d+|^No number/)[0]);
  assert.deepEqual(ladder, ['489', '438', '415', '426', '432', '49', 'No number']);
});

test('the Vietnam card: disputed points stay open, and hearsay is never documented as fact', () => {
  const claims = data.cards.find((c) => c.slug === 'vietnam').sections.flatMap((s) => s.claims);
  const only = (re) => { const hit = claims.filter((c) => re.test(c.text[0])); assert.equal(hit.length, 1, String(re)); return hit[0]; };
  for (const re of [/Was there one gang/, /carried a banner/, /How many people died/, /died in Paris/, /Heaven and Earth Society/, /no shared origin legend/]) assert.equal(only(re).label, 'uncertain', String(re));
  assert.equal(only(/Rob the rich/).label, 'legend');
  assert.equal(only(/documentary novel/).label, 'fiction');
  const toll = only(/How many people died/);
  for (const text of toll.text) for (const n of ['88', '592', '7,826']) assert.ok(text.includes(n), `${n} in ${text}`);
  assert.deepEqual(toll.sources, ['battle-wiki', 'mccoy', 'frus']);
  for (const c of claims) if (c.sources.every((s) => s.endsWith('wiki'))) assert.notEqual(c.label, 'documented', c.text[0]);
  assert.equal(data.queue.find((q) => q.name[0].startsWith('Vietnam')).card, 'vietnam');
});

test('the oaths card: each version keeps its own numbers, and it never turns into a ceremony script', () => {
  const claims = data.cards.find((c) => c.slug === 'oaths').sections.flatMap((s) => s.claims);
  const only = (re) => { const hit = claims.filter((c) => re.test(c.text[0])); assert.equal(hit.length, 1, String(re)); return hit[0]; };
  for (const re of [/Why do they differ/, /insurance for people far from home/, /Were the blows ever given/, /oaths one by one/]) assert.equal(only(re).label, 'uncertain', String(re));
  assert.equal(only(/handed down by the Five Patriarchs/).label, 'legend');
  for (const re of [/36 main branches/, /4 × 9 = 36/]) assert.equal(only(re).label, 'oral', String(re));
  const numbers = (re, src, ...ns) => { const c = only(re); assert.ok(c.sources.includes(src)); for (const t of c.text) for (const n of ns) assert.ok(t.includes(n), `${n} in ${t}`); };
  numbers(/oldest known list/, 'newbold', '1841', '35');
  numbers(/Li counts/, 'li', '18', '35', '1841');
  numbers(/Other lists add blows/, 'schlegel', '12', '216', '72', '108');
  assert.deepEqual(only(/hold writings/).sources, ['law']);
  assert.ok(only(/once a triad always a triad/).sources.includes('chankai'));
  for (const c of claims) {
    if (c.sources.every((s) => /^(zhwiki|wikisource)$/.test(s))) assert.notEqual(c.label, 'documented', c.text[0]);
    // history only: no props, steps or signs of the ceremony
    assert.doesNotMatch(c.text.join(' '), /cockerel|rooster|incense|prick|altar|password|hand ?sign|雞血|歃血|上香|手勢|暗號|口令/i);
  }
});

test('the Australia card: lawful societies are kept apart from gangs, and disputed points stay open', () => {
  const card = data.cards.find((c) => c.slug === 'australia');
  const claims = card.sections.flatMap((s) => s.claims);
  const only = (re) => { const hit = claims.filter((c) => re.test(c.text[0])); assert.equal(hit.length, 1, String(re)); return hit[0]; };
  for (const re of [/How many belonged/, /Did that happen/, /Loong was a real person/, /1911 or 1912\?/, /What was it about/, /Was this normal/, /108 strokes/, /How many triads/, /How large was it/, /no source that gives any of them/]) assert.equal(only(re).label, 'uncertain', String(re));
  for (const re of [/Taiping commander/, /Loong’s lost book/]) assert.equal(only(re).label, 'legend', String(re));
  assert.equal(only(/larking/).label, 'oral');
  const lawful = only(/lawful community body/);
  assert.match(lawful.text[1], /合法社區團體/);
  // no gang is named in the sections on the societies, and no society is called a gang
  for (const id of ['goldfields', 'legends', 'masonic']) for (const c of card.sections.find((s) => s.id === id).claims) assert.doesNotMatch(c.text.join(' '), /\bgangs?\b|\btriads?\b|黑幫|三合會|5T/i, c.text[0]);
  for (const c of card.sections.find((s) => s.id === 'local').claims) assert.doesNotMatch(c.text.join(' '), /Yee Hing|Masonic|義興/, c.text[0]);
  const count = only(/How many belonged/);
  for (const text of count.text) for (const n of ['3,000', '4,707', '8,223']) assert.ok(text.includes(n), `${n} in ${text}`);
  for (const c of claims) if (c.sources.every((s) => s === 'razor-tv')) assert.equal(c.label, 'fiction', c.text[0]);
  assert.equal(data.queue.find((q) => q.name[0].startsWith('Australia')).card, 'australia');
});

test('the Britain card: a verdict is not a memoir, and the legend is not the record', () => {
  const card = data.cards.find((c) => c.slug === 'britain');
  const claims = card.sections.flatMap((s) => s.claims);
  const only = (re) => { const hit = claims.filter((c) => re.test(c.text[0])); assert.equal(hit.length, 1, String(re)); return hit[0]; };
  for (const re of [/Were they organised crime/, /peer and a London racketeer/, /10 years in some accounts/, /Who killed Richard Hart/, /war between the two firms/, /no source that gives/]) assert.equal(only(re).label, 'uncertain', String(re));
  assert.equal(only(/kind to their mother/).label, 'legend');
  assert.equal(only(/wrote in a memoir/).label, 'oral');
  // the acquittal is stated in both languages, and rests on the archive
  const mitchell = only(/Frank Mitchell escaped/);
  assert.match(mitchell.text[0], /found not guilty/);
  assert.match(mitchell.text[1], /獲判無罪/);
  assert.ok(mitchell.sources.includes('tna-mitchell'));
  // the section on the trial rests on the judgment or the verdict report, never on films, memoirs or Wikipedia
  for (const c of card.sections.find((s) => s.id === 'firm').claims) for (const s of c.sources) assert.ok(['appeal', 'bbc69', 'costs72'].includes(s), `${s}: ${c.text[0]}`);
  for (const c of claims) if (c.sources.some((s) => /^film/.test(s))) assert.equal(c.label, 'fiction', c.text[0]);
  for (const c of claims) if (c.sources.every((s) => /^wiki-/.test(s))) assert.notEqual(c.label, 'documented', c.text[0]);
  assert.equal(data.queue.find((q) => q.name[0].startsWith('Britain')).card, 'britain');
});

test('the Canada card: the society is kept apart from gangs, and the founding date stays open', () => {
  const card = data.cards.find((c) => c.slug === 'canada');
  const claims = card.sections.flatMap((s) => s.claims);
  const only = (re) => { const hit = claims.filter((c) => re.test(c.text[0])); assert.equal(hit.length, 1, String(re)); return hit[0]; };
  for (const re of [/begin at Barkerville in 1863/, /punishments carried out/, /gambling house\?/, /How many belonged/, /tong wars/, /mortgaged or sold/, /How much did Canada send/, /ever triad/, /pass from one to the other/]) assert.equal(only(re).label, 'uncertain', String(re));
  assert.ok(only(/begin at Barkerville in 1863/).sources.includes('chen'));
  assert.equal(only(/tell it as a debt/).label, 'oral');
  const lawful = only(/lawful community body/);
  assert.match(lawful.text[1], /合法社區團體/);
  // no gang is named in the sections on the society, and the section on gangs never names the society
  for (const s of card.sections.filter((s) => !['gangs', 'kind'].includes(s.id))) for (const c of s.claims) assert.doesNotMatch(c.text.join(' '), /\bgangs?\b|\btriads?\b|黑幫|幫會|三合會|Kung Lok|Big Circle/i, c.text[0]);
  for (const c of card.sections.find((s) => s.id === 'gangs').claims) assert.doesNotMatch(c.text.join(' '), /Chee Kung|Freemason|致公堂|洪門/, c.text[0]);
  const sum = only(/How much did Canada send/);
  for (const text of sum.text) for (const n of ['63,000', '100,000', '150,000']) assert.ok(text.includes(n), `${n} in ${text}`);
  const entry = data.queue.find((q) => q.name[0].startsWith('Canada'));
  assert.equal(entry.card, 'canada');
  assert.match(entry.name[1], /會社/);
});

test('the Russia card: what the thieves told is not the record, and nobody living is named for a crime', () => {
  const card = data.cards.find((c) => c.slug === 'russia');
  const claims = card.sections.flatMap((s) => s.claims);
  const only = (re) => { const hit = claims.filter((c) => re.test(c.text[0])); assert.equal(hit.length, 1, String(re)); return hit[0]; };
  for (const re of [/When was the name first used/, /vory before the revolution/, /authorities create the vory/, /Did they keep the code/, /pictures become a code/, /really kiss the knife/, /authorities start the war/, /How many vory were left/, /Tbilisi in 1982/, /How many are there now/]) assert.equal(only(re).label, 'uncertain', String(re));
  for (const re of [/must not work, serve/, /was “crowned” at a meeting/, /a thief called the King/]) assert.equal(only(re).label, 'oral', String(re));
  for (const re of [/loves his mother/, /read like a passport/, /Lenin or Stalin tattooed/, /Rokossovsky’s army/, /defeated became heroes/]) assert.equal(only(re).label, 'legend', String(re));
  // the section on the law rests on courts and a human-rights report only; a novelist's or a prisoner's story is never 'documented'
  for (const c of card.sections.find((s) => s.id === 'law').claims) for (const s of c.sources) assert.ok(['echr', 'ksrf', 'hrw'].includes(s), `${s}: ${c.text[0]}`);
  for (const c of claims) if (c.sources.includes('shalamov')) assert.notEqual(c.label, 'documented', c.text[0]);
  for (const c of claims) if (c.sources.some((s) => /^film-/.test(s))) assert.equal(c.label, 'fiction', c.text[0]);
  // the two people whose convictions are cited stay unnamed in the text
  for (const c of claims) assert.doesNotMatch(c.text.join(' '), /Ashlarba|Belov|Белов/, c.text[0]);
  for (const text of only(/Georgians at 31\.6/).text) for (const n of ['33.1', '31.6']) assert.ok(text.includes(n), `${n} in ${text}`);
  const entry = data.queue.find((q) => q.name[0].startsWith('Russia'));
  assert.equal(entry.card, 'russia');
  assert.match(entry.name[1], /律賊/);
});

test('the Balkans card: the song is not the record, no lineage is claimed, and nobody convicted is named', () => {
  const card = data.cards.find((c) => c.slug === 'balkans');
  const claims = card.sections.flatMap((s) => s.claims);
  const only = (re) => { const hit = claims.filter((c) => re.test(c.text[0])); assert.equal(hit.length, 1, String(re)); return hit[0]; };
  for (const re of [/word hajduk come from/, /hajduk in Chinese/, /How many were there/, /produce the gangs of the 1990s/, /anyone else behind the murder/, /explain modern crime/]) assert.equal(only(re).label, 'uncertain', String(re));
  for (const re of [/fifty thousand enemies/, /made you a hajduk/, /protector of ordinary people/]) assert.equal(only(re).label, 'legend', String(re));
  for (const re of [/said to have a code/, /Lek said so/]) assert.equal(only(re).label, 'oral', String(re));
  // the section on the trials rests on court reports and Amnesty, never on Wikipedia or the series
  for (const c of card.sections.find((s) => s.id === 'court').claims) for (const s of c.sources) assert.match(s, /^(rfe|voa|tportal|kurir|amnesty)/, `${s}: ${c.text[0]}`);
  filmsProveNothing(claims);
  // the acquittal is stated in both languages
  const gang = only(/trial of its own/);
  assert.match(gang.text[0], /One man was acquitted/);
  assert.match(gang.text[1], /一人獲判無罪/);
  // people whose convictions are cited, and the general, stay unnamed in the text
  for (const c of claims) assert.doesNotMatch(c.text.join(' '), /Ulemek|Legija|Jovanovi|Simovi|Kalini|Spasojevi|Milisavljevi|Gotovina/, c.text[0]);
  // the old bandits and the modern gang never share a section, so the page draws no line of descent
  for (const id of ['uskoks', 'songs', 'state']) for (const c of card.sections.find((s) => s.id === id).claims) assert.doesNotMatch(c.text.join(' '), /Zemun/, c.text[0]);
  for (const c of card.sections.find((s) => s.id === 'court').claims) assert.doesNotMatch(c.text.join(' '), /hajduk|uskok/i, c.text[0]);
  for (const text of only(/explain modern crime/).text) for (const n of ['726', '23']) assert.ok(text.includes(n), `${n} in ${text}`);
  assert.equal(data.queue.find((q) => q.name[0].startsWith('The Balkans')).card, 'balkans');
});

test('the Mexico and Colombia card: the ballad is not the record, the countries stay apart, the victims are named and the accused are not', () => {
  const card = data.cards.find((c) => c.slug === 'mexico-colombia');
  const claims = card.sections.flatMap((s) => s.claims), section = (id) => card.sections.find((s) => s.id === id).claims;
  const only = (re) => { const hit = claims.filter((c) => re.test(c.text[0])); assert.equal(hit.length, 1, String(re)); return hit[0]; };
  for (const re of [/first called drug traffickers a cartel/, /cartel in Chinese/, /first ballad about the drug trade/, /^Did he live/, /else was behind the bomb/]) assert.equal(only(re).label, 'uncertain', String(re));
  for (const re of [/leaps the fence/, /hanged and left unburied/]) assert.equal(only(re).label, 'legend', String(re));
  // the two sections on the killings rest on courts, press-freedom reporting and the Truth Commission, never on a song, Wikipedia or a series
  for (const c of [...section('mexico'), ...section('colombia')]) for (const s of c.sources) assert.match(s, /^(dof|scjn|cpj|cpj26|cev|rochela|csj16|csj23|tiempo|blu)$/, `${s}: ${c.text[0]}`);
  filmsProveNothing(claims);
  // two countries, two histories: neither section tells the other's story
  for (const c of section('mexico')) assert.doesNotMatch(c.text.join(' '), /Colombia|哥倫比亞/, c.text[0]);
  for (const c of section('colombia')) assert.doesNotMatch(c.text.join(' '), /Mexic|墨西哥/, c.text[0]);
  // the dead and the missing are named in both languages
  for (const name of ['Nitza Paola Alvarado Espinoza', 'José Ángel Alvarado Herrera', 'Rocío Irene Alvarado Reyes', 'Javier Valdez Cárdenas', 'Mariela Morales Caro', 'Pablo Antonio Beltrán Palomino', 'Julio César Peñaloza', 'Santiago Cuervo']) {
    assert.ok(claims.some((c) => c.text.every((t) => t.includes(name))), name);
  }
  // people accused or convicted, and officers a judgment lists, stay unnamed in the text and in the source names
  const shown = [card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /Santofimio|Maza|López Serrano|Mini Lic|Picos|Muñoz|Quica|Alzate|Gallardo|Caro Quintero|Lehder|Ochoa|Guzmán|Yanine/);
  // the toll is the whole war's, and the page says so
  for (const t of only(/Truth Commission reported in 2022/).text) for (const n of ['450,664', '800,000']) assert.ok(t.includes(n), `${n} in ${t}`);
  assert.match(only(/Truth Commission reported in 2022/).text[0], /not of the drug trade alone/);
  assert.equal(data.queue.find((q) => q.name[0].startsWith('Mexico and Colombia')).card, 'mexico-colombia');
});

test('the India card: the film is not the record, the dead are named, the accused are not, and no faith or community explains a crime', () => {
  const card = data.cards.find((c) => c.slug === 'india');
  const claims = card.sections.flatMap((s) => s.claims), section = (id) => card.sections.find((s) => s.id === id).claims;
  const only = (re) => { const hit = claims.filter((c) => re.test(c.text[0])); assert.equal(hit.length, 1, String(re)); return hit[0]; };
  for (const re of [/^Did the lost jobs fill the gangs/, /^Who wanted him dead/, /^Were those shootings genuine/]) assert.equal(only(re).label, 'uncertain', String(re));
  assert.equal(only(/^Why did the strike fail/).label, 'oral');
  // a film, or a critic talking about films, proves nothing outside the screen section
  for (const c of claims) assert.equal(c.sources.some((s) => /^film-/.test(s)), c.label === 'fiction', c.text[0]);
  // the bombings and the police shootings rest on judgments, the inquiry and the press, never on a film or Wikipedia
  for (const c of [...section('march'), ...section('encounters')]) for (const s of c.sources) assert.match(s, /^(sc13|srikrishna|dh|outlook|pucl)$/, `${s}: ${c.text[0]}`);
  // the dead and the injured are named in both languages, with the Court's count
  for (const name of ['Datta Samant', 'Priti Deshmukh', 'Baliram Gamre', 'Gulab Tare', 'Hira Dhondu Sawant', 'Kirti Ajmera']) assert.ok(claims.some((c) => c.text.every((t) => t.includes(name))), name);
  for (const t of only(/twelve bombs exploded/).text) for (const n of ['257', '713']) assert.ok(t.includes(n), `${n} in ${t}`);
  // people accused or convicted stay unnamed, in the text and in the source names
  const shown = [card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /Memon|Dawood|Ibrahim|Rajan|Gawli|Naik|Dutt\b|Thapa|Dossa|Salem|Mirchi|Shakeel|Satam/);
  // no faith, caste or regional community appears in the story at all
  assert.doesNotMatch(shown, /Muslim|Hindus?\b|Islam|Pathan|Tamil|穆斯林|回教|伊斯蘭|印度教/);
  assert.equal(data.queue.find((q) => q.name[0].startsWith('India')).card, 'india');
});

test('the Philippines card: the film is not the file, the dead are named, the accused are not, and no region or language explains a crime', () => {
  const card = data.cards.find((c) => c.slug === 'philippines');
  const claims = card.sections.flatMap((s) => s.claims), section = (id) => card.sections.find((s) => s.id === id).claims;
  const only = (re) => { const hit = claims.filter((c) => re.test(c.text[0])); assert.equal(hit.length, 1, String(re)); return hit[0]; };
  for (const re of [/^What does OXO mean/, /^Who was behind his death/, /^How many people died/, /^Was Ama sixteen/, /^Are the gangs gone/]) assert.equal(only(re).label, 'uncertain', String(re));
  for (const re of [/Robin Hood of Tondo/, /amulet kept him from harm/]) assert.equal(only(re).label, 'legend', String(re));
  // what prisoners said about the police and about their own peace is their account
  for (const re of [/used the mark against them/, /life grew calmer/]) assert.equal(only(re).label, 'oral', String(re));
  filmsProveNothing(claims);
  // the riots rest on judgments; the killing by police on courts, the UN and rights reporting
  for (const c of section('bilibid')) for (const s of c.sources) assert.match(s, /^sc(65|80)$/, `${s}: ${c.text[0]}`);
  for (const c of section('kian')) for (const s of c.sources) assert.match(s, /^(kian|hrw|un20|icc)$/, `${s}: ${c.text[0]}`);
  // the dead are named in both languages
  for (const name of ['Cresenciano Borromeo', 'Martin Dorado', 'Pablo Callares', 'Marcelino Javier Baltazar', 'Jesus Garcia Dizon', 'Francisco Manalo', 'Ernesto Cruz', 'Alfredo Gabieta', 'Porfirio Sanchez',
    'Samuel Diaz', 'Salvador Alcontin', 'Almario Bautista', 'Rogelio Domingo', 'Antonio Dayao', 'Kian delos Santos']) assert.ok(claims.some((c) => c.text.every((t) => t.includes(name))), name);
  for (const t of only(/^How many people died/).text) for (const n of ['6,200', '8,600', '20,000', '30,000']) assert.ok(t.includes(n), `${n} in ${t}`);
  // the open trial: the plea and the presumption of innocence are stated in both languages
  const trial = only(/International Criminal Court/);
  assert.match(trial.text[0], /pleaded not guilty and is presumed innocent/);
  assert.match(trial.text[1], /否認全部控罪，依法假定無罪/);
  // people accused or convicted stay unnamed, in the text and in the source names
  const shown = [card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /Duterte|Dela Rosa|Oares|Pereda|Jerwin|Ernesto Reyes|Capistrano|Golem|Antonio Marcos|Peralta|Naval|Salazar|Macario/);
  // no region or language group is named as a cause, or at all
  assert.doesNotMatch(shown, /Tagalog|Visaya|Bisaya|Cebuano|Ilocano|Mindanao|他加祿|米沙鄢|宿霧/);
  assert.equal(data.queue.find((q) => q.name[0].startsWith('The Philippines')).card, 'philippines');
});

test('each card: both languages, static text equals the English table, own head, in the sitemap', () => {
  for (const { slug, sources } of data.cards) {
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
    // a link that is already percent-encoded is not encoded again
    assert.deepEqual(JSON.parse(html.match(/ld\+json">([^<]*)</)[1]).citation, Object.values(sources).map((s) => new URL(s[0]).href));
    assert.ok(read('sitemap.xml').includes(`<loc>${url}</loc>`));
    for (const p of [`/${slug}`, `/og-${slug}.png`, '/sitemap.xml', '/robots.txt']) assert.ok(allow.includes(p), `${p} is published`);
    const png = fs.readFileSync(new URL(`../og-${slug}.png`, import.meta.url));
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
  }
});

test('the Brazil card: the dead on every side are counted, the accused are not named, and the founding story stays a legend', () => {
  const card = data.cards.find((c) => c.slug === 'brazil');
  const claims = card.sections.flatMap((s) => s.claims), section = (id) => card.sections.find((s) => s.id === id).claims;
  const only = (re) => { const hit = claims.filter((c) => re.test(c.text[0])); assert.equal(hit.length, 1, String(re)); return hit[0]; };
  for (const re of [/^Did the police kill all 111/, /^Is it over/, /^Did the massacre create the PCC/, /^An army or a brotherhood/, /^Did the PCC bring murder down/, /^How many died/, /^Is that book a record/]) assert.equal(only(re).label, 'uncertain', String(re));
  assert.equal(only(/begins with a football match/).label, 'legend');
  assert.equal(only(/told her at the wake/).label, 'oral');
  filmsProveNothing(claims);
  // the prison killings and May 2006 rest on the commission, the council, scholars and the press, never on a film or Wikipedia
  for (const id of ['carandiru', 'verdicts', 'may', 'mothers']) for (const c of section(id)) for (const s of c.sources) assert.doesNotMatch(s, /^(film|wiki)-/, `${s}: ${c.text[0]}`);
  // prisoners, public servants and civilians who died are named in both languages
  for (const name of ['Jorge Sakai', 'Luiz Granja da Silva Neto', 'José Ismael Pedrosa', 'João Alberto da Costa', 'Edson Rogério Silva dos Santos', 'Mateus Andrade de Freitas', 'Israel Alves de Souza']) assert.ok(claims.some((c) => c.text.every((t) => t.includes(name))), name);
  const numbers = (re, ...ns) => { for (const t of only(re).text) for (const n of ns) assert.ok(t.includes(n), `${n} in ${t}`); };
  numbers(/^Did the police kill all 111/, '111', '103', '102');
  numbers(/^How many died/, '564', '505', '59', '439');
  // leaders, accused and convicted people stay unnamed, in the text and in the source names
  const shown = [card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /Marcola|Camacho|Carambola|Geleião|Felício|Cesinha|Mizael|Ubiratan|Guimarães|Lamberto|Bolsonaro/);
  // no rite, and no poverty, colour or neighbourhood in any claim
  assert.doesNotMatch(claims.map((c) => c.text).flat().join(' '), /baptis|blood|\bpoor\b|poverty|favela|slum|\bblack\b|歃血|洗禮|貧|黑人/i);
  assert.equal(data.queue.find((q) => q.name[0].startsWith('Brazil')).card, 'brazil');
});

test('the Guan Yu card: the police date rests on the police magazine, the shoe stories are never fact, and no ritual text is quoted', () => {
  const card = data.cards.find((c) => c.slug === 'guan-yu');
  const claims = card.sections.flatMap((s) => s.claims), labelled = (l) => claims.filter((c) => c.label === l).map((c) => c.text[0]);
  for (const re of [/^Was 1931 really/, /^Is any of it a rule/, /^Why the same god/, /^What does it stand for/, /picture of home/]) assert.ok(labelled('uncertain').some((t) => re.test(t)), String(re));
  for (const re of [/peach garden, where/, /Tang emperor founded it/]) assert.ok(labelled('legend').some((t) => re.test(t)), String(re));
  const shoes = claims.filter((c) => /red shoes|紅鞋/.test(c.text.join(' ')));
  assert.deepEqual(shoes.map((c) => c.label), ['oral']);
  const altar = claims.find((c) => /set up an altar/.test(c.text[0]));
  for (const t of altar.text) assert.ok(t.includes('1931'), t);
  assert.deepEqual(altar.sources, ['offbeat-en', 'offbeat-zh']);
  // a shrine is no proof of membership: the warning stays in both languages
  const shrine = claims.find((c) => /not peculiar to Triad lodges/.test(c.text[0]));
  assert.match(shrine.text[1], /並非三合會獨有/);
  filmsProveNothing(claims);
  // history only: nothing a reader could use as a rite, a sign or an answer
  assert.doesNotMatch(claims.flatMap((c) => c.text).join(' '), /cockerel|chop off|blood|steelyard|tea ?cup|hand ?sign|雞血|歃血|茶陣|手勢|木立斗世|川大|問：|答：/i);
});

test('the vocabulary card: the knife phrase is older than the novel, no case is claimed, and the red shoes keep every meaning', () => {
  const card = data.cards.find((c) => c.slug === 'words');
  const by = Object.fromEntries(card.sections.map((s) => [s.id, s.claims]));
  const find = (id, re) => by[id].find((c) => re.test(c.text[0])) ?? assert.fail(`${id}: ${re}`);
  // the novel is fiction; the essay and the newspaper before it are the record
  assert.equal(find('knife', /Jin Yong/).label, 'fiction');
  for (const [re, year] of [[/Cui Jian/, '1871'], [/Chuzhou/, '1902']]) {
    const c = find('knife', re);
    assert.equal(c.label, 'documented');
    for (const t of c.text) assert.ok(t.includes(year), t);
  }
  const done = find('knife', /^Was it ever done/);
  assert.equal(done.label, 'uncertain');
  assert.match(done.text[1], /確鑿個案則尚未找到/);
  // the statue is a tale, the 1982 story is a story, and the order of the meanings stays open
  assert.deepEqual(by.shoes.map((c) => c.label), ['oral', 'documented', 'fiction', 'fiction', 'uncertain']);
  assert.equal(find('hall', /sound the same/).label, 'uncertain');
  filmsProveNothing(by.shoes.concat(by.talk));
  // words only: where a blade goes, who was tried, and which living society it was are not on the card
  assert.doesNotMatch(JSON.stringify(card), /thigh|calf|abdomen|stab|大腿|小腿|小腹|腿上|和勝和|新義安|和安樂|聯英社|14K|Sun Yee On|Wo Shing Wo/i);
});

test('the societies card: every disputed year stays open, a head count is never a fact, and nobody living or ritual is on it', () => {
  const card = data.cards.find((c) => c.slug === 'societies'), all = card.sections.flatMap((s) => s.claims);
  const label = (re) => { const hit = all.filter((c) => re.test(c.text[0])); assert.equal(hit.length, 1, String(re)); return hit[0].label; };
  // the strike of 1884 is on record; the society born in it is a story
  assert.equal(label(/^The popular story begins with a strike/), 'oral');
  assert.equal(label(/^The strike itself is history/), 'documented');
  for (const re of [/^The list is not proof/, /^The birth of a society/, /^And 1886/, /^The usual dates are a split/, /^When did the Yee On lose/, /^The founding year moves/, /^Is gold the answer/, /^Some figures do not survive/, /^For a single society/]) assert.equal(label(re), 'uncertain', String(re));
  // the years in the 1959 list keep their own societies, in both languages
  const list = all.find((c) => c.sources.includes('wkyp') && /1910/.test(c.text[0])).text;
  assert.match(list[0], /1886 for the Man On Tong.*1908 for the Wo Hop To.*1910 for the Luen On/);
  assert.match(list[1], /萬安堂 1886 年，和合圖 1908 年，聯安 1910 年/);
  filmsProveNothing(all);
  // no alleged leader except the general who died in 1953, and no lodge verse
  const shown = [card.intro, card.description, ...all.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /向前|向華|Heung|潘林|Pan Lin|葛志|Kot Chi|珠江水|白雲香|龍飛鳳舞/);
});

test('the Young and Dangerous card: the invented stays fiction, no real model or society is matched, and the court blames no comic', () => {
  const { card, claims, only } = open('young-and-dangerous');
  filmsProveNothing(claims);
  // every claim that tells the story, or names an invented society, wears the fiction label
  for (const c of claims) if (/Hung Hing|Tung Sing|Ugly Kwan/.test(c.text[0])) assert.equal(c.label, 'fiction', c.text[0]);
  for (const re of [/^The comic’s hero is no model/, /^The hero was cleaned up/]) assert.equal(only(re).label, 'fiction', String(re));
  // the name was in a film three years before the comic, in both languages
  for (const t of only(/^The name is older than the comic/).text) assert.match(t, /1989/);
  for (const re of [/^So did the comic make the word/, /^Was there a real Chan Ho-nam/, /^What rating did the first film/, /^Did the comic and the films teach/]) assert.equal(only(re).label, 'uncertain', String(re));
  // the survey's three figures keep their order, and the court's refusal to judge the comic is stated in both languages
  for (const t of only(/611 people/).text) assert.match(t, /45%.*33%.*13%/);
  const ruling = only(/^The trial judge kept the report out/).text;
  assert.match(ruling[0], /did not need to comment/);
  assert.match(ruling[1], /無須就此置評/);
  // no real society, alleged model, accused or victim is named
  const shown = [card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /新義安|和勝和|和合圖|14K|Sun Yee On|Wo Shing Wo|陳耀興|吳志雄|劉德華|Andy Lau|Hui Chi|Wong Kam|Chan Tak|Fu Hin|陸志偉|Luk Chi/i);
});

test('the Italy card: the knights stay a legend, the novel stays fiction, each first paper keeps its date, and only victims are named for a crime', () => {
  const { card, claims, only } = open('italy');
  filmsProveNothing(claims);
  for (const s of card.sections) for (const c of s.claims) assert.equal(c.label === 'legend', s.id === 'legend', c.text[0]);
  // the invented Spanish sect rests on a novel, and the novel is never evidence for anything else
  for (const c of claims) assert.equal(c.label === 'fiction', c.sources.includes('fereal'), c.text[0]);
  for (const re of [/^How old is the story/, /^Did the novel father the knights/, /^Is there an older paper/, /^When did the ’ndrangheta get its name/, /^Why do such stories look alike/]) assert.equal(only(re).label, 'uncertain', String(re));
  const dated = { '^The first written version': ['1934'], '^Sicily, 1863': ['1863'], '^Sicily, 25 April': ['1865'], '^Naples, 1862': ['1862', '1820'], '^Calabria, 1880s': ['1888', '1890'], '^When did the': ['1929', '1920', '1921', '1955', '1884'], '^The text of 1982': ['1982', '2010'] };
  for (const [re, years] of Object.entries(dated)) for (const t of only(new RegExp(re)).text) for (const y of years) assert.ok(t.includes(y), `${y} in ${t}`);
  for (const name of ['Pio La Torre', 'Rosario Di Salvo', 'Carlo Alberto dalla Chiesa', 'Emanuela Setti Carraro', 'Domenico Russo', 'Giovanni Falcone', 'Francesca Morvillo', 'Paolo Borsellino', 'Emanuela Loi']) for (const l of [0, 1]) assert.ok(claims.some((c) => c.text[l].includes(name)), name);
  // no boss, no accused, no formula of initiation
  const shown = [card.intro, card.description, ...claims.map((c) => c.text)].flat().join(' ');
  assert.doesNotMatch(shown, /Riina|Provenzano|Messina Denaro|Brusca|Cutolo|Mormin|Mormil|Zingone|Doldo|battezz|baptis|blood oath|holy card|歃血|聖像/i);
});

test('home says how many cards the Italy chapter has, next to Hong Kong', () => {
  const d = copy(), n = data.cards.filter((c) => c.chapter === 'italy').length;
  d.cards.push({ ...structuredClone(d.cards.find((c) => c.chapter === 'italy')), slug: 'one-more' });
  const { en, zh } = table(build(d, index)['index.html']);
  assert.match(en.statusBody, new RegExp(`the Italy chapter has ${n + 1},`));
  assert.match(zh.statusBody, new RegExp(`意大利章現有 ${n + 1} 張`));
});

test('the Japan card: the insults keep their dates, the knightly descent stays a legend, open questions stay open, and no gang of today is named', () => {
  const { card, claims, only } = open('japan');
  filmsProveNothing(claims);
  for (const re of [/^Is the card game/, /^When did the insults/, /^Did the government recognise/, /^Did Chūji feed/, /^Is there one unbroken line/]) assert.equal(only(re).label, 'uncertain', String(re));
  for (const re of [/secret scroll/, /^The story: in old Edo/]) assert.equal(only(re).label, 'legend', String(re));
  assert.equal(only(/Hishakaku/).label, 'fiction');
  for (const [re, facts] of [[/^The oldest use/, ['1736']], [/^In 1755/, ['1755']], [/plays of about/, ['1698', '1712']], [/^Did the government/, ['1735', '1740']], [/^In 1805/, ['1805']], [/^In 1826/, ['1826']], [/^Kunisada/, ['1850', '1851', '1834']], [/^On 4 January/, ['1884']], [/^Government tables/, ['27,932', '33,765', '1889']], [/^The law of 1991/, ['1991']]])
    for (const t of only(re).text) for (const f of facts) assert.ok(t.includes(f), `${f} in ${t}`);
  // no present-day group or its people, and no rite
  const shown = [card.intro, card.description, ...claims.map((c) => c.text)].flat().join(' ');
  assert.doesNotMatch(shown, /-gumi|-kai\b|山口組|住吉会|住吉會|稲川|稻川|後藤組|Taoka|田岡|sakazuki|盃|yubitsume|斷指/i);
});

test('the Hiroshima film card: the film is not the record, disputed dates stay open, and no gang of today is named', () => {
  const { card, claims, only } = open('battles-without-honor');
  filmsProveNothing(claims);
  for (const re of [/^When did it end/, /^How long did he take/, /^Two portraits/, /^Japanese Wikipedia adds/, /^Whose story is it/, /^So is it a true story/]) assert.equal(only(re).label, 'uncertain', String(re));
  assert.deepEqual(claims.filter((c) => c.label === 'fiction').map((c) => c.sources), [['film-battles']]);
  // the police count comes from the police, and each end date keeps its teller
  assert.deepEqual(only(/^The next round/).sources, ['npa', 'chronology']);
  for (const t of only(/^The next round/).text) assert.match(t, /1963[\s\S]*1989/);
  for (const t of only(/^When did it end/).text) for (const f of ['1963', '1964', '1967']) assert.ok(t.includes(f), `${f} in ${t}`);
  // the makers' own disclaimer stays, in both languages
  assert.match(only(/^How true did its makers/).text[0], /could not say that the films were true/);
  assert.match(only(/^How true did its makers/).text[1], /不能說此系列屬實/);
  // books seen only as snippets say so
  for (const s of Object.values(card.sources)) if (s[0].includes('books.google')) { assert.match(s[1], /read in excerpt/); assert.match(s[2], /僅讀節錄/); }
  const shown = [card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /-gumi|-kai\b|山口組|共政会|共政會|打越|山村組|本多会|sakazuki|盃/i);
});

test('home counts the Japan chapter after Italy, and lists it there', () => {
  const d = copy(), n = d.cards.filter((c) => c.chapter === 'japan').length;
  assert.deepEqual(Object.keys(d.chapters).slice(0, 3), ['hong-kong', 'italy', 'japan']);
  d.cards.push({ ...d.cards.find((c) => c.slug === 'japan'), slug: 'second-japan' });
  const words = table(build(d, index)['index.html']);
  assert.ok(words.en.statusBody.includes(`, the Japan chapter has ${n + 1} and`));
  assert.ok(words.zh.statusBody.includes(`，日本章現有 ${n + 1} 張，`));
});

test('the America card: the sworn count, the police record and the legend stay apart, and the four dead are named', () => {
  const { claims, only } = open('america');
  filmsProveNothing(claims);
  assert.equal(only(/^The story: on 10 September 1931/).label, 'legend');
  for (const re of [/^Where did forty come from/, /^So how many died/]) assert.equal(only(re).label, 'uncertain', String(re));
  // what Valachi swore to rests on the transcript, and his 40 to 60 is the whole war's
  const oath = only(/Four or five, Senator/);
  assert.deepEqual([oath.label, oath.sources], ['documented', ['hearings']]);
  assert.match(oath.text[1], /四五個/);
  const war = only(/^Where did forty come from/);
  assert.match(war.text[0], /fourteen months, not for one night/);
  assert.match(war.text[1], /十四個月之幫派戰爭，並非一夜/);
  for (const name of ['LePore', 'Monaco', 'Russo', 'Siragusa']) for (const t of only(/^So how many died/).text) assert.ok(t.includes(name), `${name} in ${t}`);
});

test('the Godfather card: the sworn word meant a sponsor, the Corleones stay fiction, open questions stay open, and nobody living is accused', () => {
  const { card, claims, only } = open('godfather');
  filmsProveNothing(claims);
  assert.equal(only(/^Don Vito Corleone/).label, 'fiction');
  // both sworn meanings rest on the transcript alone, and neither is "boss"
  for (const [re, en, zh] of [[/^On 27 September 1963/, /baptize somebody’s baby/, /施洗/], [/^Four days later/, /for a sponsor/, /擔保人/]]) {
    const c = only(re);
    assert.deepEqual([c.label, c.sources], ['documented', ['hearings']]);
    assert.match(c.text[0], en);
    assert.match(c.text[1], zh);
  }
  // no search proves a word was never said, and no one measured what the film changed
  for (const re of [/^Did anyone in the Mafia/, /^Balzac came close/, /^How much was cut/, /^It is often said/, /^So did the film change/]) assert.equal(only(re).label, 'uncertain', String(re));
  assert.equal(only(/^Lynda Milito remembered/).label, 'oral');
  assert.deepEqual(only(/The movie was telling them how/).sources, ['waterfront']);
  // people who may be living and are tied to a crime in the sources stay off the page, and so does the rite
  const shown = [card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /Gravano|Doto|Adonis|Fiumara|Casella|Giuliani|needle|burning/);
});

test('the Commission trial card: membership is not the crime, the slogan stays open, the dissent is about the murders, and no defendant who may be living is named', () => {
  const { card, claims, only } = open('commission-trial');
  filmsProveNothing(claims);
  // the law is quoted from the Act itself, and the myth about membership is answered from it
  assert.deepEqual(only(/^Section 1962 forbids/).sources, ['act']);
  assert.match(only(/^People often say that RICO/).text[0], /The text does not say so/);
  assert.match(only(/^People often say that RICO/).text[1], /條文並無此說/);
  assert.match(only(/^Would-be jurors/).text[0], /does not by itself make a man guilty/);
  // one judge's doubt covers one link in the case, not the verdict
  const dissent = only(/^Judge Myron Bright/);
  assert.deepEqual(dissent.sources, ['appeal']);
  assert.match(dissent.text[0], /not the whole case/);
  assert.match(dissent.text[1], /並非全案/);
  // nobody measured what the law did alone, and the transcript was not seen
  for (const re of [/^So is it a finding or a slogan/, /^We have not seen the trial transcript/]) assert.equal(only(re).label, 'uncertain', String(re));
  assert.match(only(/^In January 2011/).text[0], /A charge is not a conviction/);
  const shown = [card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /Indelicato|Persico|Corallo|Langella|Santoro|Scopo|Furnari|Avellino|DiLeo|Russo|Manocchio|Giuliani|Chertoff/);
});

test('the five families card: each teller keeps his own distance and his own count, and the founding year is not stated as a finding', () => {
  const { card, claims, only } = open('five-families');
  filmsProveNothing(claims);
  const section = (id) => card.sections.find((s) => s.id === id).claims;
  // the popular story is told once, as a legend, and the year stays open
  assert.equal(only(/^The usual story/).label, 'legend');
  assert.equal(only(/^So was it all founded in 1931/).label, 'uncertain');
  assert.match(only(/^So was it all founded in 1931/).text[1], /未見任何 1931 年文件/);
  // who was there, and who was not
  assert.match(only(/^He was not in the room/).text[1], /不在現場/);
  assert.deepEqual(only(/^Lonardo stood furthest away/).sources, ['trial']);
  // the chairman did the counting; the names make six
  assert.match(only(/^On 2 October Valachi named/).text[0], /Did I count five, Senator/);
  assert.match(only(/^Count the names/).text[1], /共六人/);
  assert.match(only(/^Did Maranzano create the families/).text[0], /Not by Valachi’s own account/);
  // four accounts of the seats, each from its own source, none merged
  assert.equal(section('commission').length, 5);
  assert.deepEqual(only(/^Bonanno: seven/).sources, ['bonanno']);
  assert.deepEqual(only(/^Attorney General Robert Kennedy/).sources, ['hearings']);
  for (const t of only(/^Attorney General Robert Kennedy/).text) assert.match(t, /9 and 12|九至十二/);
  // an indictment is a charge
  assert.match(only(/^The indictment dated/).text[0], /That was a charge/);
  // the prosecutor is an office, and nobody alive is tied to a crime
  const shown = [card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /Giuliani|Chertoff|Persico|Corallo|Furnari|Indelicato/);
});

test('the camorra card: no claim rests the murders on the informer alone, the verdict stays open, the legend and the film stay apart, and no killer is named', () => {
  const { card, claims, only } = open('camorra');
  filmsProveNothing(claims);
  // one legend, one film, and the two questions the sources cannot settle
  assert.deepEqual(claims.filter((c) => c.label === 'legend').map((c) => c.sources), [['wiki-cuocolo']]);
  assert.ok(only(/^Luigi Zampa’s film/).sources.includes('film-zampa'));
  for (const re of [/^Was the city really about to be sacked/, /^So who killed them/]) assert.equal(only(re).label, 'uncertain', String(re));
  // the informer's word is called his word, and he is not believed the second time either
  assert.match(only(/^Early in 1907/).text[0], /only his word/);
  assert.match(only(/^Early in 1907/).text[1], /只憑他一人之言/);
  assert.match(only(/^So who killed them/).text[0], /goes too far in clearing everyone/);
  // each figure keeps its source beside it
  for (const t of only(/^Silvio Spaventa/).text) assert.match(t, /Monnier[\s\S]*(hundred|約百人)[\s\S]*Fiore[\s\S]*(eleven|十一人)/);
  for (const t of only(/^The trial was held/).text) assert.match(t, /39[\s\S]*47/);
  for (const t of only(/^In April 1861/).text) assert.match(t, /1,029[\s\S]*(inflated|偏高)/);
  // the accused stay unnamed, and so does everything after them: no gang of today, no rite
  const shown = [card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /Alfano|Erricone|Rapi\b|Vitt?ozzi|De Marinis|Morra|Sortino|Cutolo|Casalesi|Secondigliano|Di Lauro|initiat|入會/);
});

test('the Sicily card: the lemon theory stays a theory, the studies that disagree stand side by side, and no suspect is named', () => {
  const { card, claims, only } = open('sicily-lemons');
  filmsProveNothing(claims);
  // the question in the title is never answered with a yes
  for (const re of [/^So did the mafia grow out of/, /^Did one grove owner’s complaint/]) assert.equal(only(re).label, 'uncertain', String(re));
  assert.match(only(/^So did the mafia grow out of/).text[0], /not where it was born/);
  assert.match(only(/^So did the mafia grow out of/).text[1], /而非約二十年前生於何處/);
  // the sect of avengers is a tale that the report repeats
  assert.deepEqual(claims.filter((c) => c.label === 'legend').map((c) => c.sources), [['report']]);
  // Franchetti is not made to say what the economists say
  assert.match(only(/^Did he say that lemons caused it/).text[0], /\? No\./);
  assert.deepEqual(only(/^Did he say that lemons caused it/).sources, ['franchetti']);
  // the study's own counter-example and the rival study stay, with their figures
  for (const t of only(/^Their own table/).text) assert.match(t, /54%[\s\S]*24%[\s\S]*40%[\s\S]*82%/);
  for (const t of only(/^They used an inquiry/).text) assert.match(t, /(51[\s\S]*143|143[\s\S]*51)[\s\S]*20[\s\S]*54/);
  assert.ok(only(/^Another team reached the opposite/).sources.includes('sulphur'));
  // the report came first, so it cannot be an answer to Franchetti
  assert.match(only(/^A parliamentary commission/).text[0], /September 1876[\s\S]*neither was written as a reply/);
  // no suspect, no gang of today, no rite
  const shown = [card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /Giammona|Carollo|Licata|Riina|Provenzano|Messina Denaro|Vizzini|Corleone|initiat|入會/);
});

test('the Calabria card: witnesses stay apart from the accused, each count and each first date keeps its teller, and the good old society stays a legend', () => {
  const { card, claims, only } = open('calabria-trials');
  filmsProveNothing(claims);
  // what the papers cannot settle stays open, and the honourable past is the one legend
  for (const re of [/^Which ruling came first/, /^Was it one society or many/, /^Why did insiders talk/, /^What would the women have said/, /^So when did it begin/]) assert.equal(only(re).label, 'uncertain', String(re));
  assert.deepEqual(claims.filter((c) => c.label === 'legend').map((c) => c.sources), [['name']]);
  // the legend is answered in the very next claim, by the trials
  const at = claims.findIndex((c) => c.label === 'legend');
  assert.match(claims[at + 1].text[0], /^The trials show nothing like it[\s\S]*no evidence of the organisation before the 19th century/);
  // figures and dates keep their places in both languages
  for (const t of only(/^The size of that one case/).text) assert.match(t, /1899[\s\S]*317[\s\S]*1900[\s\S]*248[\s\S]*230/);
  for (const t of only(/^Which ruling came first/).text) assert.match(t, /Sorgonà[\s\S]*1890[\s\S]*Truzzolillo[\s\S]*1890/);
  for (const t of only(/^These courts had no law/).text) assert.match(t, /Article 248[\s\S]*1889|1889[\s\S]*第 248 條/);
  // the murdered witness is named from a book seen only in excerpt, and the card says so
  assert.deepEqual(only(/^One witness has a name/).sources, ['blood']);
  assert.match(card.sources.blood[1], /read in excerpt/); assert.match(card.sources.blood[2], /僅讀節錄/);
  // the women are not made accomplices by the card
  assert.match(only(/^Living off prostitution/).text[0], /had not let themselves become accomplices/);
  assert.match(only(/^Living off prostitution/).text[1], /未曾淪為任何罪行之同謀/);
  // no accused, no victim of rape, no rite, no gang or place as it is today
  const shown = [card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /Auteri|Ricevuto|Albanese|Lemma|Muzzopapa|Testa\b|Giglietta|Sciarrone|Musolino|Rosarno|Taurianova|Piromalli|Pesce|initiat|blood come|入會儀式|歃血/);
});

test('the severed finger card: the sword story stays a story, each count keeps its year and its teller, and nothing says how it is done', () => {
  const { card, claims, only } = open('yubitsume');
  filmsProveNothing(claims);
  // the explanation everyone repeats is told once, and the lab result does not turn it into a cause
  assert.deepEqual(claims.filter((c) => c.label === 'oral').map((c) => c.text[0].slice(0, 21)), ['The usual explanation']);
  assert.match(only(/^The hand part holds up/).text[0], /whole finger, not one joint[\s\S]*not a sword/);
  for (const re of [/^Did women really do it/, /^But was that the reason/, /^Since when/, /^Did it then fall/, /^Did Bob ever get his finger/]) assert.equal(only(re).label, 'uncertain', String(re));
  // figures stay beside their years in both languages
  for (const t of only(/^Police researchers counted in 1971/).text) assert.match(t, /1971[\s\S]*42[\s\S]*45[\s\S]*30/);
  for (const t of only(/^Did it then fall/).text) assert.match(t, /1993[\s\S]*45[\s\S]*15[\s\S]*Hill[\s\S]*1994[\s\S]*33/);
  for (const t of only(/^One count shows regret/).text) assert.match(t, /1992[\s\S]*367[\s\S]*140[\s\S]*126/);
  for (const t of only(/^Hill remarks/).text) assert.match(t, /1989[\s\S]*1993[\s\S]*11\.7[\s\S]*13\.9/);
  // the law is quoted from the Act and aims at the others
  assert.deepEqual(only(/^In May 1993 parliament/).sources, ['law93']);
  assert.match(only(/^In May 1993 parliament/).text[0], /not at the man who loses the finger/);
  assert.match(only(/^In May 1993 parliament/).text[1], /所禁者是旁人，而非斷指者本人/);
  // a book seen only in excerpt says so
  assert.match(card.sources.okagami[1], /read in excerpt/); assert.match(card.sources.okagami[2], /僅讀節錄/);
  // no tool, no step, no gang of today
  const shown = [card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /knife|blade|chisel|cloth|an(a)?esthetic|tourniquet|菜刀|短刀|匕首|砧板|麻醉|白布|Yamaguchi|Inagawa|Sumiyoshi|山口組|稻川會|住吉會/i);
});

test('the Kobe docks card: the dead man and the overseer are not named, what the law says comes from its text, and open causes stay open', () => {
  const { card, claims, only } = open('kobe-docks');
  filmsProveNothing(claims);
  for (const re of [/^Is there a paper from 1915/, /^Who was he/, /^Did the law end the trade/, /^How much of the port/]) assert.equal(only(re).label, 'uncertain', String(re));
  // the Act is quoted from the Act, and its silence is part of the finding
  assert.deepEqual(only(/^The Port Labour Act was/).sources, ['law65']);
  assert.match(only(/^The Port Labour Act was/).text[0], /never mentions/);
  // figures stay beside their years in both languages
  for (const t of only(/^Did the law end/).text) assert.match(t, /30,710 day labourers in 1966, 5,070 in 1975 and 1,462 in 1984|1966 年為 30,710 人，1975 年為 5,070 人，1984 年為 1,462 人/);
  for (const t of only(/^Scholars of Kobe/).text) assert.match(t, /1961[\s\S]*12,000[\s\S]*8,000/);
  // the official's two answers stay apart, each with its own minutes
  assert.deepEqual(only(/^In May 1966/).sources, ['diet-66may']);
  assert.ok(only(/^Less than four weeks/).sources.includes('diet-66jun'));
  // books seen only in excerpt say so
  for (const k of ['kagawa', 'fukuri', 'taoka']) { assert.match(card.sources[k][1], /read in excerpt/); assert.match(card.sources[k][2], /僅讀節錄/); }
  // no accused or victim by name, nothing of today's gangs
  const shown = [card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /Hanamoto|Yoshimura|花本|吉村|姜寿晟|岡精義|Shinoda|篠田|司忍|Takayama|高山清司|弘道会|弘道會|Kobe Yamaguchi-gumi|神戶山口組/);
});

test('the Valachi card: what he was told stays apart from what he saw, each denial keeps its own words, and no first date is claimed', () => {
  const { card, claims, only } = open('valachi');
  filmsProveNothing(claims);
  for (const re of [/^How much of it all was first-hand/, /^So did the FBI deny/, /^Was 4 August the first/, /^Was it a name at all/]) assert.equal(only(re).label, 'uncertain', String(re));
  assert.equal(only(/^A story went round/).label, 'legend');
  // hearsay is marked with his own words, in both languages
  assert.match(only(/^He told the senators how/).text[0], /I wasn’t there, but I was told/);
  assert.match(only(/^He told the senators how/).text[1], /我不在場/);
  for (const t of only(/^On the murder of Albert Anastasia/).text) assert.match(t, /you have no proof of that\?” “No, sir|並無證據？」他答：「沒有/);
  // the sentence of 1962 is never cut before its second half, and the memo of 1961 stands beside it
  for (const t of only(/^In January 1962/).text) assert.match(t, /loose connections among controlling groups|確有鬆散聯繫/);
  assert.match(only(/^By then his own offices/).text[0], /3 November 1961/);
  // the name came to the FBI before it came from him
  for (const t of only(/^The FBI first had the name/).text) assert.match(t, /1961[\s\S]*La Causa Nostra/);
  // the chart was drawn before he was asked, or it checks nothing
  for (const t of only(/^Buffalo gave the best test/).text) assert.match(t, /before Valachi was consulted|其時無人徵詢過 Valachi/);
  // books and bulletins seen only in excerpt say so
  for (const k of ['bulletin62', 'gentry', 'haskins', 'informer', 'chicago']) { assert.match(card.sources[k][1], /read in excerpt/); assert.match(card.sources[k][2], /僅讀節錄/); }
  // no secret informant is named, and no rite is told
  const shown = [card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /Costanza|Santantonio|Scarpa|Ferrini|Piscopo|Riccobene|Maniaci|Scafidi|Farina|Teresa|\bknife\b|burn|blood|oath of|歃血|燒/i);
});

test('the kong-so card: no rank is given the talks, an unproved charge stays unproved, and nobody in the court cases is named', () => {
  const { card, claims, only } = open('kong-so');
  filmsProveNothing(claims);
  for (const re of [/^Did one grow out/, /^So did certain ranks/, /^How typical/, /^Is the talk, then/]) assert.equal(only(re).label, 'uncertain', String(re));
  // the police paper makes the Straw Sandal a messenger, and the card says that our draft had it wrong
  for (const t of only(/^Our first draft gave/).text) assert.match(t, /a messenger, not a spokesman|信差，並非發言人/);
  // the man in the hotpot restaurant was cleared on appeal, and presence alone proves nothing
  assert.match(only(/^In 2001 the Court of Appeal/).text[0], /not proved beyond reasonable doubt[\s\S]*not enough to prove membership/);
  assert.match(only(/^In 2001 the Court of Appeal/).text[1], /未能毫無疑點地證實[\s\S]*不足以證明某人屬該社團/);
  // what the officer said stays his evidence
  for (const t of only(/^Another was told at second hand/).text) assert.match(t, /An undercover officer said|臥底警員作供稱/);
  // a quiet ending is not called proof of peace
  for (const t of only(/^Nobody was reported hurt/).text) assert.match(t, /may well have been a coincidence|可能只是巧合/);
  // excerpts and partial judgments say so
  for (const k of ['yuhai', 'fcc']) { assert.match(card.sources[k][1], /read in excerpt/); assert.match(card.sources[k][2], /僅讀/); }
  for (const k of ['hc949', 'ca240']) { assert.match(card.sources[k][1], /the part vLex shows free/); assert.match(card.sources[k][2], /免費顯示部分/); }
  const shown = [card.title, card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /Liu Chi Fung|Lam Wing Sum|Ng Wing Ho|Wong Sing Chi|廖子鳳|林永森|伍偉浩|郭堅國|譚小明|羅文周|李嘉軒|蔡家輝|全一志|新義安|和勝和|14K|Sun Yee On|Wo Shing Wo/);
});

test('the oyabun-kobun card: first examples are not called origins, the judgment stays civil, and nobody in the court cases is named', () => {
  const { card, claims, only } = open('oyabun-kobun');
  filmsProveNothing(claims);
  for (const re of [/^Did the gamblers borrow/, /^Was it shelter or control/, /^So is the bond a family/]) assert.equal(only(re).label, 'uncertain', String(re));
  assert.equal(only(/^A yakuza saying/).label, 'oral');
  // each sense keeps its own year, in both languages
  assert.ok(only(/^The oldest example of/).text.every((t) => t.includes('1676')));
  for (const t of only(/^The boss comes later/).text) assert.match(t, /1765[\s\S]*1773/);
  // the survey keeps both answers, so "most" cannot become "all"
  for (const t of only(/^The police put it to the test/).text) assert.match(t, /392[\s\S]*64\.0[\s\S]*20\.9/);
  // the judgment is read from the judgment, and it is compensation, not a conviction
  for (const re of [/^In August 1995/, /^The bond became evidence/, /^The judgment is about money/]) assert.deepEqual(only(re).sources, ['sc2004']);
  assert.match(only(/^The judgment is about money/).text[0], /not guilt\. It did not find that the head had ordered/);
  assert.match(only(/^The judgment is about money/).text[1], /並非刑責。法院並未認定首領下令開槍/);
  for (const t of only(/^How often was it tried/).text) assert.match(t, /2008/);
  const shown = [card.title, card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /Watanabe|渡辺芳則|渡邊芳則|Nakano|中野会|中野會|Takumi|宅見|Yamaguchi-gumi|山口組|Aizu|会津|會津|Kyokury|旭琉|Sumiyoshi|住吉会|藤武/);
  // the cup is mentioned as evidence, never described as a ceremony
  assert.doesNotMatch(shown, /(?<!for the )\bsake\b|清酒|斟酒|three sips|sakazuki|six-four/i);
});

test('the undercover card: evidence is not guilt, thin research stays thin, and no officer, accused person or society is named', () => {
  const { card, claims, only } = open('undercover');
  filmsProveNothing(claims);
  for (const re of [/^How old is it, then/, /^How often does such evidence fail/, /^What of Hong Kong/, /^Who asked for the other ending/, /^So do the films tell/]) assert.equal(only(re).label, 'uncertain', String(re));
  // a novel's plot is fiction, even when it is the witness for a word
  for (const re of [/^The word for an undercover officer/, /^In the sequel/]) assert.equal(only(re).label, 'fiction', String(re));
  // the 2000 ruling let a trial go on, and the card says that we read a press release from the side that prosecuted
  assert.match(only(/^In June 2000/).text[0], /not a finding of guilt\. We read it in the press release of the ICAC/);
  assert.match(only(/^In June 2000/).text[1], /並非裁定有罪。本檔所據為廉政公署新聞稿/);
  // the man in the restaurant was cleared on appeal
  assert.match(only(/^An officer can be believed/).text[0], /had not been proved beyond doubt/);
  assert.match(only(/^An officer can be believed/).text[1], /未能在毫無疑點下證實/);
  // the review has no Hong Kong study in it
  for (const t of only(/^Psychologists have measured/).text) assert.match(t, /2025[\s\S]*365/);
  assert.match(only(/^What of Hong Kong/).text[0], /None of the six studies is from here/);
  // both accounts of the second ending stay
  assert.deepEqual(only(/^Who asked for the other ending/).sources, ['criterion', 'versions']);
  // partial readings say so
  for (const k of ['cfa10', 'ca240', 'star']) { assert.match(card.sources[k][1], /the part shown free/); assert.match(card.sources[k][2], /僅讀免費部分/); }
  const shown = [card.title, card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /Woo Lai|Lam Tat|Ng Sai|林達明|丘健良|郭堅國|譚小明|羅文周|Addy|Li Chi-kin|Wah Jai|華仔|全一志|福義興|Fuk Yee|新義安|和勝和|14K|Sun Yee On|Wo Shing Wo/);
  // how an officer is tested or placed is left out
  assert.doesNotMatch(shown, /\bsinging\b|\bsang to\b|唱歌|guardian|監護人|headmaster|校長/i);
});

test('the yakuza-screen card: partial readings say so, nobody is called guilty, and no society or family member is named', () => {
  const { card, claims, only } = open('yakuza-screen');
  filmsProveNothing(claims);
  for (const re of [/^So was it a cinema of rebels/, /^Did the film feed the gang/, /^Did the makers ask/, /^Is that a memory/]) assert.equal(only(re).label, 'uncertain', String(re));
  // a game is fiction like a film
  for (const re of [/^The pattern, in/, /^Yakuza, in Japanese/]) assert.equal(only(re).label, 'fiction', String(re));
  // the search was on a suspicion, and its outcome was not found
  assert.match(only(/^Two films about that boss/).text[0], /suspected offence/);
  assert.match(only(/^Did the film feed the gang/).text[0], /did not find how the case ended, so this card calls nobody guilty/);
  assert.match(only(/^Did the film feed the gang/).text[1], /未查得此案結果，故不指任何人有罪/);
  // the yearbooks disagree on the sum, and both figures stay
  assert.match(only(/^Behind the vouchers/).text[0], /100 million[\s\S]*120 million/);
  assert.match(only(/^Behind the vouchers/).text[1], /一億日圓[\s\S]*一億二千萬/);
  assert.match(only(/^In October 1978/).text[0], /He did not mention films/);
  for (const k of ['journal', 'kj73', 'asahi75', 'kj75', 'hyakka75', 'mainichi75', 'nikaido']) { assert.match(card.sources[k][1], /read in excerpt/); assert.match(card.sources[k][2], /僅讀節錄/); }
  const shown = [card.title, card.intro, card.description, ...claims.map((c) => c.text), ...Object.values(card.sources).map((s) => s.slice(1))].flat().join(' ');
  assert.doesNotMatch(shown, /Yamaguchi-gumi|山口組|Sumiyoshi|住吉|Taoka|田岡|Okada|岡田|Shund[oō]|俊藤|Japan Trade|ジャパン・トレード/i);
});

test('the tea-signals card: a copy is not a witness, missing eyewitnesses are admitted, and no pattern, verse or hand sign is shown', () => {
  const { card, claims, only } = open('tea-signals');
  filmsProveNothing(claims);
  for (const re of [/^Is that the tea code/, /^So how many witnesses/, /^Does that rest on memory/, /^We found no dated report/]) assert.equal(only(re).label, 'uncertain', String(re));
  for (const re of [/^The Alliance of Hung Sect/, /^Shenmue II/]) assert.equal(only(re).label, 'fiction', String(re));
  assert.equal(only(/^People say so/).label, 'oral');
  // the draft was wrong about Pickering, and the card says so in both languages
  assert.match(only(/^Our draft also named W\. A\. Pickering/).text[0], /that was wrong[\s\S]*never a code/);
  assert.match(only(/^Our draft also named/).text[1], /實誤[\s\S]*從未提及以茶為暗號/);
  // the copying rests on the historians who compared the books, not on our own guess
  assert.deepEqual(only(/^In November 1911/).sources, ['sunjiang', 'terhaar']);
  assert.match(only(/^We found no dated report/).text[0], /That proves little/);
  assert.match(only(/^We found no dated report/).text[1], /不足為反證/);
  for (const k of ['qing', 'zhuang', 'xiao', 'qin', 'terhaar', 'hirayama', 'advert']) { assert.match(card.sources[k][1], /read in excerpt/); assert.match(card.sources[k][2], /僅讀節錄/); }
  // nothing a reader could copy: no count of cups, no placing, no way to hold one, no answer
  const shown = [card.title, card.intro, card.description, ...claims.map((c) => c.text)].flat().join(' ');
  assert.doesNotMatch(shown, /\b(?:one|two|three|four|five|six|seven) (?:tea-?)?(?:cups|bowls)\b|spout|fingers?\b|thumb|half[- ]full|chop-?stick|[一二兩三四五六七八]指|拇指|壺嘴|壺口|[一二兩三四五六七](?:碗|杯|盃)(?!茶)|滿碗|半碗/i);
});

test('home counts every founding chapter that has a card, so a new chapter needs no new sentence', () => {
  const d = copy(), one = d.cards.find((c) => c.slug === 'america');
  const last = () => { const { en, zh } = table(build(d, index)['index.html']); return [en.statusBody, zh.statusBody]; };
  assert.match(last()[0], / and the America chapter has 5\. The rest/);
  assert.match(last()[1], /，美國章現有 5 張；/);
  d.chapters.atlantis = ['Atlantis', '亞特蘭蒂斯'];
  assert.doesNotMatch(last()[0], /Atlantis/);
  d.cards.push({ ...one, slug: 'atlantis', chapter: 'atlantis' });
  assert.match(last()[0], /, the America chapter has 5 and the Atlantis chapter has 1\. The rest/);
  assert.match(last()[1], /，美國章現有 5 張，亞特蘭蒂斯章現有 1 張；/);
});

const CHROME = [process.env.CHECK_SITE_CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && fs.existsSync(p));

for (const card of data.cards) test(`320 px phone: /${card.slug} fits, and 繁中 shows Chinese`, { skip: !CHROME && 'no Chrome' }, async (t) => {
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
    f.src = '/${card.slug}';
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
  assert.ok(got[0].h1.includes(card.title[1]), got[0].h1);
  assert.ok(got[1].h1.includes(card.title[0]), got[1].h1);
  for (const x of got) assert.ok(x.width <= 320, `content is ${x.width}px wide`);
});
