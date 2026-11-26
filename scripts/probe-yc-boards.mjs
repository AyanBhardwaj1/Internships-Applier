#!/usr/bin/env node
// Find job boards (Ashby / Greenhouse / Lever) for hiring YC companies and list their intern postings.
// Saves boards that exist to config/boards.json (so `scan --boards` checks them) and intern hits to private/cache/yc-intern-hits.json.
// Usage: NODE_USE_ENV_PROXY=1 node scripts/probe-yc-boards.mjs [--limit N]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, P, readJSON, writeJSON } from '../src/util.mjs';

const lim = Number(process.argv[process.argv.indexOf('--limit') + 1]) || Infinity;
const yc = readJSON(path.join(ROOT, 'private', 'outreach', 'yc-all.json'), []);
const list = (Array.isArray(yc) ? yc : yc.companies || []).filter(c => c.isHiring && c.status !== 'Inactive').slice(0, lim);
const boardsFile = path.join(ROOT, 'config', 'boards.json');
const boards = readJSON(boardsFile, { greenhouse: [], lever: [], ashby: [] });
const known = { greenhouse: new Set(boards.greenhouse), lever: new Set(boards.lever), ashby: new Set(boards.ashby) };
const INTERN = /\bintern(ship)?s?\b|\bco-?op\b/i;
const get = async u => { try { const r = await fetch(u, { signal: AbortSignal.timeout(15000) }); return r.ok ? r.json() : null; } catch { return null; } };
const hits = [];
let found = 0, done = 0;
async function probe(c) {
  const slugs = [...new Set([c.slug, String(c.name || '').toLowerCase().replace(/[^a-z0-9]/g, ''), String(c.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-')].filter(Boolean))];
  for (const s of slugs) {
    if (!known.ashby.has(s)) { const a = await get(`https://api.ashbyhq.com/posting-api/job-board/${s}`); if (a?.jobs) { known.ashby.add(s); boards.ashby.push(s); found++;
      for (const j of a.jobs) if (INTERN.test(j.title)) hits.push({ company: c.name, yc: c.slug, batch: c.batch, ats: 'ashby', board: s, title: j.title, url: j.jobUrl, location: j.location, posted: j.publishedAt }); return; } }
    if (!known.greenhouse.has(s)) { const g = await get(`https://boards-api.greenhouse.io/v1/boards/${s}/jobs`); if (g?.jobs) { known.greenhouse.add(s); boards.greenhouse.push(s); found++;
      for (const j of g.jobs) if (INTERN.test(j.title)) hits.push({ company: c.name, yc: c.slug, batch: c.batch, ats: 'greenhouse', board: s, title: j.title, url: j.absolute_url, location: j.location?.name, posted: j.updated_at }); return; } }
    if (!known.lever.has(s)) { const l = await get(`https://api.lever.co/v0/postings/${s}?mode=json`); if (Array.isArray(l) && l.length) { known.lever.add(s); boards.lever.push(s); found++;
      for (const j of l) if (INTERN.test(j.text)) hits.push({ company: c.name, yc: c.slug, batch: c.batch, ats: 'lever', board: s, title: j.text, url: j.hostedUrl, location: j.categories?.location, posted: new Date(j.createdAt).toISOString() }); return; } }
  }
}
const queue = [...list];
await Promise.all(Array.from({ length: 10 }, async () => { while (queue.length) { await probe(queue.shift()); if (++done % 100 === 0) console.error(`${done}/${list.length} probed, ${found} new boards, ${hits.length} intern postings`); } }));
writeJSON(boardsFile, boards);
writeJSON(path.join(P.cache, 'yc-intern-hits.json'), hits);
console.log(`probed ${list.length} hiring YC companies: ${found} new boards saved, ${hits.length} intern postings`);
