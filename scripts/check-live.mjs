#!/usr/bin/env node
// After a ship: is every page, link image, sitemap.xml and sw.js on the live site byte for byte what this checkout holds?
//   node scripts/check-live.mjs     exit 1 when a file differs or cannot be fetched
import { createHash } from 'node:crypto';
import fs from 'node:fs';

const ORIGIN = 'https://opentriad.dawnstudio.app';
const root = new URL('../', import.meta.url);
const md5 = (bytes) => createHash('md5').update(bytes).digest('hex');
const files = fs.readdirSync(root).filter((f) => (f.endsWith('.html') && f !== '404.html') || /^og.*\.png$/.test(f) || ['sitemap.xml', 'sw.js'].includes(f));

const rows = await Promise.all(files.map(async (f) => {
  const want = md5(fs.readFileSync(new URL(f, root)));
  const got = await fetch(`${ORIGIN}/${f === 'index.html' ? '' : f.replace(/\.html$/, '')}`, { signal: AbortSignal.timeout(20000) })
    .then(async (r) => (r.ok ? md5(Buffer.from(await r.arrayBuffer())) : `status ${r.status}`), (e) => e.message);
  return { f, want, got };
}));
for (const { f, want, got } of rows) console.log(got === want ? `same ${f} ${want}` : `DIFF ${f} repo ${want} live ${got}`);
const bad = rows.filter((r) => r.got !== r.want).length;
console.log(`${rows.length} files compared, ${bad} differ`);
process.exitCode = bad ? 1 : 0;
