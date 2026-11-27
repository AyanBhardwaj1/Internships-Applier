#!/usr/bin/env node
// Merge items into private/plan/plan.json and order them: easy first, newer postings first within a level,
// complete forms first on ties; then cut into batches of 7.
// Usage: node scripts/build-plan.mjs [additions.json]   additions = [{ slug, level, name, why }]
import fs from 'node:fs';
import path from 'node:path';
import { PRIVATE, P, readJSON, writeJSON } from '../src/util.mjs';

const planFile = path.join(PRIVATE, 'plan', 'plan.json');
const plan = readJSON(planFile, { title: 'Apply Batches', batches: [], backup: [] });
const LV = { easy: 1, 'easy-medium': 2, medium: 3 };
const items = new Map(plan.batches.flatMap(b => b.items).map(i => [i.slug, { ...i, level: i.level || LV[i.diff] || 3 }]));
for (const a of process.argv[2] ? readJSON(process.argv[2], []) : []) items.set(a.slug, { ...items.get(a.slug), ...a });
const q = s => readJSON(path.join(P.queueDir, `${s}.json`), null);
const live = [...items.values()].filter(i => { const x = q(i.slug); return x && !['submitted', 'skipped', 'closed'].includes(x.status); });
const now = Date.now();
const key = i => {
  const x = q(i.slug); const age = x.posted ? (now - Date.parse(x.posted)) / 864e5 : 60;
  const fresh = age <= 7 ? 8 : age <= 14 ? 4 : 0;
  const openAsks = (x.asks || []).filter(a => a.required && !(x.overrides || {})[a.q]);
  const heavy = openAsks.some(a => /youtube|video|cover letter|transcript|writing|essay|challenge|portfolio/i.test(a.q)) ? 4 : 0;
  const open = heavy + openAsks.length + (/no_form/.test(x.cloudStatus || x.status) ? 1 : 0);
  // Nov 25 retro (Ayan + Mac): SWE, data and AI first; PM, IT-helpdesk and finance roles go last.
  const offFit = /product manag|product strategy|\bpm\b|service desk|helpdesk|network operations|servicenow|finance|consulting/i.test(x.title || '') ? 30 : 0;
  return offFit + i.level * 10 - fresh + Math.min(open, 3) * 2 + age / 1000;
};
live.sort((a, b) => key(a) - key(b));
const L = { 1: 'easy', 2: 'easy-medium', 3: 'medium' };
const batches = [];
for (let k = 0; k < live.length; k += 7) {
  const chunk = live.slice(k, k + 7).map(i => ({ ...i, diff: L[i.level] }));
  const lv = [...new Set(chunk.map(c => c.diff))];
  const fresh = chunk.filter(c => { const x = q(c.slug); return x.posted && now - Date.parse(x.posted) < 7 * 864e5; }).length;
  batches.push({ name: `Batch ${batches.length + 1}`, why: `${lv.join(' and ').replace(/^./, c => c.toUpperCase())} roles${fresh ? `; ${fresh} posted this week` : ''}.`, items: chunk });
}
plan.batches = batches;
plan.createdAt = new Date().toISOString();
writeJSON(planFile, plan);
console.log(`${live.length} applications in ${batches.length} batches: ${[1, 2, 3].map(l => `${live.filter(i => i.level === l).length} ${L[l]}`).join(', ')}`);
