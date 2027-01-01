#!/usr/bin/env node
// cards.json is the one source of the archive. This writes, from it:
//   <slug>.html   one page per card, in the shell of index.html (styles, header, footer, analytics)
//   index.html    the archive section, the STATUS text and their copy table (between the `archive` markers)
//   sitemap.xml
// Every count on the site is computed here. Texts are [English, 繁中] pairs and may hold inline HTML.
//   node scripts/build.mjs          write
//   node scripts/build.mjs check    exit 1 when a file differs from cards.json (tests/cards.test.mjs runs the same)
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const ORIGIN = 'https://opentriad.dawnstudio.app';
const attr = (s) => s.replace(/<[^>]+>/g, '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const json = (x) => JSON.stringify(x).replace(/</g, '\\u003c');

/** Replaces exactly one match, or stops: a shell that changed must not fail quietly. */
function swap(s, re, to) {
  const n = [...s.matchAll(new RegExp(re.source, 'g'))].length;
  if (n !== 1) throw new Error(`${re} matched ${n} times, expected 1`);
  return s.replace(re, () => to);
}

/** Collects copy under generated keys, and writes the English text in the HTML for readers without JavaScript. */
function copyTable(prefix) {
  const en = {}, zh = {};
  let n = 0;
  const el = (tag, pair, more = '', key = prefix + n++) => {
    if (pair.length !== 2 || !pair.every((t) => t?.trim())) throw new Error(`needs both languages: ${pair}`);
    [en[key], zh[key]] = pair;
    return `<${tag}${more} data-i18n="${key}">${pair[0]}</${tag}>`;
  };
  return { en, zh, el };
}

const original = (card) => `<span class="orig" lang="${card.originalLang}">${card.original}</span>`;

export function counts(data) {
  return { cards: data.cards.length, queue: data.queue.length, waiting: data.queue.filter((q) => !q.card).length };
}

/** What the home page says about the queue: [list, status]. An empty queue and a queue of one need their own words. */
function queueWords({ queue, waiting }) {
  if (!waiting) return [[`All ${queue} traditions on the list now have a card.`, `清單共 ${queue} 項，均已有卡片。`],
    [`All ${queue} entries in the excavation queue now have a card.`, `待發掘清單共 ${queue} 項，均已有卡片。`]];
  const be = waiting === 1 ? 'is' : 'are';
  return [[`${queue} traditions are on the list, and ${waiting} ${be} still to be researched. A name here is a plan, not a finding.`, `清單共 ${queue} 項，尚有 ${waiting} 項有待研究。列名僅屬計劃，並非結論。`],
    [`${waiting} of the ${queue} entries in the excavation queue ${be} still to be researched.`, `待發掘清單 ${queue} 項之中，尚有 ${waiting} 項有待研究。`]];
}

function home(html, data) {
  const c = counts(data), t = copyTable('a'), newest = data.cards.at(-1), [list, waiting] = queueWords(c);
  const section = ['<section class="block" id="archive">',
    t.el('h2', ['THE ARCHIVE', 'THE ARCHIVE 檔案庫']),
    t.el('p', [`Cards published: ${c.cards}. Every statement on a card says what kind of source stands behind it.`, `已發表卡片：${c.cards} 張。卡上每項陳述，均標明來源屬哪一類。`]),
    ...Object.entries(data.chapters).flatMap(([id, name]) => {
      const cards = data.cards.filter((k) => k.chapter === id);
      return cards.length ? [t.el('h3', name), ...cards.map((k) => `<a class="entry" href="/${k.slug}">${t.el('strong', k.title)} ${original(k)}${t.el('span', k.description, ' class="sum"')}</a>`)] : [];
    }),
    `<h3 id="queue" data-i18n="aq">${(t.en.aq = 'The excavation queue')}</h3>`,
    t.el('p', list, ' class="sub"'),
    '<ol class="road queue">',
    ...data.queue.map((q) => `<li>${q.card ? t.el('a', q.name, ` href="/${q.card}"`) : t.el('span', q.name)}</li>`),
    '</ol>', '</section>'].join('\n    ').replace(/\n {4}(?=<\/section>)/, '\n  ');
  t.zh.aq = '待發掘清單';
  const one = c.cards === 1;
  // every founding chapter that has a card, Hong Kong first; a new chapter needs no change here
  const [hk, ...others] = Object.entries(data.chapters).filter(([id]) => id !== 'queue')
    .map(([id, name]) => ({ name, n: data.cards.filter((k) => k.chapter === id).length })).filter((k) => k.n);
  const has = [`the ${hk.name[0]} chapter has ${hk.n} card${hk.n === 1 ? '' : 's'} so far`, ...others.map((k) => `the ${k.name[0]} chapter has ${k.n}`)];
  const chapters = [has.join(', ').replace(/, (?=[^,]*$)/, ' and ').replace(/^t/, 'T'), [`${hk.name[1]}旗艦章現有 ${hk.n} 張卡`, ...others.map((k) => `${k.name[1]}章現有 ${k.n} 張`)].join('，')];
  const status = {
    statusLine: [`The archive is open: ${c.cards} card${one ? '' : 's'} published (${newest.checked})`, `檔案庫已開：已發表 ${c.cards} 張卡（${newest.checked}）`],
    statusBody: [`Newest card: ${newest.title[0]}. ${waiting[0]} ${chapters[0]}. The rest of these chapters and the other founding chapters are drafted but not published here yet: each card is checked against its sources first. Fiction is never presented as fact.`,
      `最新卡片：${newest.title[1]}。${waiting[1]}${chapters[1]}；各章餘下卡片及其餘創始章節已有草稿，但尚未在此發表：每張卡須先核對來源。虛構絕不當作史實。`],
  };
  html = swap(html, /(?<=<!--archive-->)[\s\S]*?(?=<!--\/archive-->)/, `\n  ${section}\n  `);
  for (const [i, l] of ['en', 'zh'].entries()) {
    const copy = { ...t[l], ...Object.fromEntries(Object.entries(status).map(([k, v]) => [k, v[i]])) };
    html = swap(html, new RegExp(`(?<=/\\*archive:${l}\\*/)[\\s\\S]*?(?=/\\*/archive\\*/)`), Object.entries(copy).map(([k, v]) => `\n    ${k}:${json(v)},`).join('') + '\n    ');
  }
  for (const [k, v] of Object.entries(status)) html = swap(html, new RegExp(`(?<=data-i18n="${k}">)[^<]*`), v[0]);
  return html;
}

function cardPage(shell, card, data) {
  const t = copyTable('c'), url = `${ORIGIN}/${card.slug}`, image = `${ORIGIN}/og-${card.slug}.png`;
  const label = (k) => {
    if (!data.labels[k]) throw new Error(`unknown label: ${k}`);
    return t.el('span', data.labels[k].name, ` class="lbl lbl-${k}"`);
  };
  const source = (k) => {
    if (!card.sources[k]) throw new Error(`unknown source: ${k}`);
    const [href, ...name] = card.sources[k];
    return `<li>${t.el('a', name, ` href="${attr(href)}"`)}</li>`;
  };
  const claim = (c) => {
    if (!c.sources?.length) throw new Error(`a claim needs a source: ${c.text[0]}`);
    return `<div class="claim" data-label="${c.label}">${label(c.label)}${t.el('p', c.text)}<ul class="src">${c.sources.map(source).join('')}</ul></div>`;
  };
  const next = data.queue.find((q) => !q.card);
  const main = ['<main class="doc">',
    `<h1>${t.el('span', card.title)} ${original(card)}</h1>`,
    t.el('p', card.intro, ' class="promise"'),
    '<details class="legend">', t.el('summary', ['How to read the labels', '標籤說明']), '<dl>',
    ...Object.entries(data.labels).map(([k, v]) => `<div><dt>${label(k)}</dt>${t.el('dd', v.means)}</div>`), '</dl>', '</details>',
    ...card.sections.flatMap((s) => [`<section id="${s.id}">`, t.el('h2', s.title), ...s.claims.map(claim), '</section>']),
    '<section id="neighbours">', t.el('h2', ['Its neighbours', '相鄰卡片']), '<ul class="near">',
    ...data.cards.filter((c) => c !== card).map((c) => `<li>${t.el('a', c.title, ` href="/${c.slug}"`)}</li>`),
    ...(next ? [`<li>${t.el('a', [`Next in the excavation queue: ${next.name[0]}`, `待發掘清單下一項：${next.name[1]}`], ' href="/#queue"')}</li>`] : []),
    `<li>${t.el('a', ['Chapters still to come: see the roadmap', '其餘章節：見路線圖'], ' href="/#roadmap"')}</li>`, '</ul>',
    t.el('p', [`Sources last checked on ${card.checked}. This is history and culture, not a guide to joining or doing anything.`, `來源最後核對日期：${card.checked}。本卡只記歷史與文化，並非入會或行事指引。`], ' class="sub"'),
    '</section>', '</main>'].join('\n');
  const title = `${card.title[0]} (${card.original}) — OpenTriad`, desc = attr(card.description[0]);
  const ld = { '@context': 'https://schema.org', '@type': 'Article', headline: card.title[0], description: card.description[0], url, image,
    inLanguage: ['en', 'zh-Hant-HK'], datePublished: card.checked, isAccessibleForFree: true,
    author: { '@type': 'Organization', name: 'Dawn Studio', url: 'https://dawnstudio.app/' },
    isPartOf: { '@type': 'WebSite', name: 'OpenTriad', url: `${ORIGIN}/` }, citation: Object.values(card.sources).map((s) => new URL(s[0]).href) };
  let page = swap(shell, /(?<=<!--\/dawn-chrome:header-->)[\s\S]*(?=<!--dawn-chrome:footer-->)/, `\n${main}\n\n  `);
  page = swap(page, /<title>[^<]*<\/title>/, `<title>${title}</title>`);
  page = swap(page, /(?<=ld\+json">)[^<]*/, json(ld));
  page = swap(page, /(?<=<link rel="canonical" href=")[^"]*/, url);
  for (const [k, v] of Object.entries({ 'name="description"': desc, 'property="og:description"': desc, 'name="twitter:description"': desc,
    'property="og:title"': title, 'name="twitter:title"': title, 'property="og:url"': url, 'property="og:type"': 'article',
    'property="og:image"': image, 'name="twitter:image"': image, 'property="og:image:alt"': attr(`OpenTriad archive card. ${card.title[0]}`) })) {
    page = swap(page, new RegExp(`(?<=<meta ${k} content=")[^"]*`), v);
  }
  const hall = ['· Dawn Studio', '· Dawn Studio'];
  const table = { en: { hall: hall[0], ...t.en }, zh: { hall: hall[1], ...t.zh } };
  return swap(page, /(?<=var I18N = )\{[\s\S]*?\n\}(?=;)/, json(table).replace('"zh":{', '\n"zh":{').replace(/\}$/, '\n}'));
}

/** Every generated file, as { path: text }. */
export function build(data, index) {
  for (const q of data.queue) if (q.card && !data.cards.some((c) => c.slug === q.card)) throw new Error(`queue names a missing card: ${q.card}`);
  for (const c of data.cards) if (!data.chapters[c.chapter]) throw new Error(`unknown chapter: ${c.chapter}`);
  const shell = home(index, data);
  const urls = [['', data.cards.at(-1).checked], ...data.cards.map((c) => [c.slug, c.checked])];
  return { 'index.html': shell, ...Object.fromEntries(data.cards.map((c) => [`${c.slug}.html`, cardPage(shell, c, data)])),
    'sitemap.xml': `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([p, d]) => `  <url><loc>${ORIGIN}/${p}</loc><lastmod>${d}</lastmod></url>`).join('\n')}\n</urlset>\n` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const at = (p) => new URL(`../${p}`, import.meta.url);
  const files = build(JSON.parse(fs.readFileSync(at('cards.json'), 'utf8')), fs.readFileSync(at('index.html'), 'utf8'));
  const stale = Object.keys(files).filter((p) => !fs.existsSync(at(p)) || fs.readFileSync(at(p), 'utf8') !== files[p]);
  if (process.argv[2] === 'check') {
    console.log(stale.length ? `differs from cards.json, run node scripts/build.mjs: ${stale.join(', ')}` : 'pages match cards.json');
    process.exit(stale.length ? 1 : 0);
  }
  for (const p of stale) fs.writeFileSync(at(p), files[p]);
  console.log(stale.length ? `wrote ${stale.join(', ')}` : 'nothing to write');
}
