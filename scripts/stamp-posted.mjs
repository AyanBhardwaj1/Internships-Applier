#!/usr/bin/env node
// Copy each queued posting's date (from the latest scan or research files) onto its queue item as `posted` (YYYY-MM-DD).
import fs from 'node:fs';
import path from 'node:path';
import { P, readJSON, writeJSON, urlKey } from '../src/util.mjs';
const c = readJSON(P.candidates, { jobs: [] });
const byId = new Map(c.jobs.map(j => [j.id, j]));
const research = fs.readdirSync(P.cache).filter(f => /^research.*\.json$/.test(f)).flatMap(f => readJSON(path.join(P.cache, f), []));
const rByKey = new Map(research.filter(r => r.url && r.posted).map(r => [urlKey(r.url), r.posted]));
let n = 0;
for (const f of fs.readdirSync(P.queueDir)) {
  const file = path.join(P.queueDir, f); const q = readJSON(file);
  const j = byId.get(q.id);
  const posted = j?.datePosted ? new Date(j.datePosted * 1000).toISOString().slice(0, 10) : rByKey.get(q.id) || null;
  if (posted && q.posted !== posted) { q.posted = posted; writeJSON(file, q); n++; }
}
console.log(`stamped ${n} queue items with a posting date`);
