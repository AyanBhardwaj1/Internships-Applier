#!/usr/bin/env node
// Re-level plan items from config/difficulty-sourced.json (matched by display name or queue company).
import fs from 'node:fs';
import path from 'node:path';
import { PRIVATE, P, readJSON, writeJSON } from '../src/util.mjs';
import { sourced } from '../src/difficulty.mjs';
const file = path.join(PRIVATE, 'plan', 'plan.json'); const plan = readJSON(file);
let n = 0;
for (const b of plan.batches) for (const it of b.items) {
  const q = readJSON(path.join(P.queueDir, `${it.slug}.json`), {});
  const s = sourced(it.name.replace(/ \(.*\)$/, '')) || sourced(q.company || '');
  if (s && s.level !== it.level) { it.level = s.level; n++; }
  if (s) it.evidence = `${s.evidence} (${s.confidence} confidence)`;
}
writeJSON(file, plan); console.log(`re-leveled ${n} plan items from sourced ratings`);
