#!/usr/bin/env node
// Add every Greenhouse/Lever/Ashby board seen in the SimplifyJobs and zshah caches to config/boards.json.
import path from 'node:path';
import { ROOT, P, readJSON, writeJSON, detectATS } from '../src/util.mjs';
const file = path.join(ROOT, 'config', 'boards.json');
const b = readJSON(file, { greenhouse: [], lever: [], ashby: [] });
const sets = { greenhouse: new Set(b.greenhouse), lever: new Set(b.lever), ashby: new Set(b.ashby) };
const before = Object.values(sets).reduce((a, s) => a + s.size, 0);
const urls = [
  ...readJSON(path.join(P.cache, 'simplify-listings.json'), []).map(x => x.url),
  ...(readJSON(path.join(P.cache, 'zshah-jobs.json'), { jobs: [] }).jobs || []).map(x => x.url),
];
for (const u of urls) {
  const d = detectATS(u); if (!d.board || d.eu) continue;
  const k = d.ats === 'greenhouse' ? 'greenhouse' : d.ats === 'lever' ? 'lever' : d.ats === 'ashby' ? 'ashby' : null;
  if (k && /^[A-Za-z0-9._-]+$/.test(d.board)) sets[k].add(d.board);
}
for (const k of Object.keys(sets)) b[k] = [...sets[k]];
writeJSON(file, b);
const after = Object.values(sets).reduce((a, s) => a + s.size, 0);
console.log(`boards: ${before} -> ${after} (+${after - before})`);
