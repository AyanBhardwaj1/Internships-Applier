#!/usr/bin/env node
// Rank roles on sign-in sites (Workday, iCIMS, Oracle...) that Ayan's no-account rule excludes, so he can decide.
// Writes plan.accountOnly (shown on the page in its own section). Nothing here is queued or filled.
import fs from 'node:fs';
import path from 'node:path';
import { P, PRIVATE, readJSON, writeJSON } from '../src/util.mjs';
import { rate, makeAppliedMatcher } from '../src/difficulty.mjs';
import { isQuant, isFinance } from '../src/rules.mjs';
const max = Number(process.argv[2] || 40);
const c = readJSON(P.candidates, { jobs: [] });
const names = new Set();
for (const f of ['exclude-live.txt', 'exclude-companies.txt']) { const p = path.join(P.cache, f); if (fs.existsSync(p)) fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).forEach(n => names.add(n)); }
for (const r of readJSON(P.tracker, { rows: [] }).rows) names.add(r.company);
for (const f of fs.readdirSync(P.queueDir)) names.add(readJSON(path.join(P.queueDir, f)).company);
const applied = makeAppliedMatcher(names);
const SW = /software|swe\b|sde\b|developer|\bdata\b|machine learning|\bml\b|\bai\b|full[- ]?stack|back[- ]?end|front[- ]?end|platform|cloud|devops|analytics|automation|computer science|web|mobile/i;
const NOT = /mechanical|electrical|hardware|firmware|embedded|marketing|sales|accounting|product manag|helpdesk|service desk|phd|master|mba|graduate student|graduate assistant|pharmacy|budgets|contracts/i;
const DEFENSE = /aerovironment|qinetiq|lockheed|raytheon|rtx|northrop|general dynamics|bae systems|l3harris|anduril|leidos|caci|booz allen/i;
// Brand-based estimates (not sourced) for well-known names; unknown companies stay 1.
const EST = { genentech: 3, roche: 3, amgen: 3, blizzard: 3, postman: 3, bose: 2, asml: 2, honeywell: 2, koch: 2, staples: 2, emerson: 2, 'advance auto': 2, valeo: 2, symbotic: 2, lumentum: 2, viavi: 2, 'carnegie mellon': 2, 'constellation brands': 2, vertiv: 2, ralliant: 2, 'jack henry': 2, 'plains all american': 2, 'camping world': 1, 'total quality logistics': 1, schnucks: 1, gorbel: 1, lifeway: 1, 'harvard companies': 1, 'amer sports': 2, 'compassion international': 1, astrazeneca: 3, moderna: 3, datarobot: 3, philips: 2, 'general motors': 2, motorola: 2, 'rockwell automation': 2, 'dow chemical': 2, 'stanley black': 2, 'bloom energy': 2, framatome: 2, 'light & wonder': 2, 'sri international': 2, 'dp world': 2, 'hub international': 2, 'white cap': 1, uhaul: 1, 'hunt oil': 1, 'apache industrial': 1, marmon: 1, ideas: 1, 'philadelphia gas': 1, 'piedmont airlines': 1, paypal: 3, walmart: 2, kla: 2, zebra: 2, trimble: 2, danaher: 2, labcorp: 2, entrust: 2, 'aerospace corporation': 2, signet: 1, markel: 1, 'sun life': 2, 'university of miami': 1 };
const blockers = /past year|non-summer|no us location|grad\/senior|not a swe|hardware|non-technical/i;
const now = Date.now() / 1000; const seen = new Set();
const out = c.jobs.filter(j => j.lane === 'account' && SW.test(j.title) && !NOT.test(j.title) && !isQuant(j.company, j.title) && !isFinance(j.company) && !DEFENSE.test(j.company) && !applied(j.company))
  .filter(j => !(j.reasons || []).some(r => blockers.test(r)))
  .filter(j => !/spring|fall|winter/i.test(j.url) || /summer/i.test(j.url))
  .filter(j => j.datePosted && now - j.datePosted < 45 * 86400)
  .filter(j => { const k = j.company.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
  .map(j => { const d = rate(j); const k = Object.keys(EST).find(k => j.company.toLowerCase().includes(k)); if (k && !/sourced/.test(d.why)) { d.level = EST[k]; d.label = ['', 'easy', 'easy-medium', 'medium'][EST[k]]; d.why = 'brand-based estimate (unsourced)'; } else if (!/sourced/.test(d.why)) d.why = 'estimate (unsourced): lesser-known company'; return { j, d }; }).filter(x => x.d.level <= 2)
  .sort((a, b) => a.d.level - b.d.level || b.j.datePosted - a.j.datePosted).slice(0, max)
  .map(({ j, d }) => ({ company: j.company, title: j.title, url: j.url, location: (j.locations || [])[0] || '', posted: new Date(j.datePosted * 1000).toISOString().slice(0, 10),
    level: d.level, diff: d.label, site: (() => { try { return new URL(j.url).hostname; } catch { return ''; } })(), why: d.why }));
const file = path.join(PRIVATE, 'plan', 'plan.json'); const plan = readJSON(file); plan.accountOnly = out; writeJSON(file, plan);
console.log(`${out.length} account-required roles shortlisted (${out.filter(x => x.level === 1).length} easy)`);
for (const x of out) console.log(`${x.diff.padEnd(11)} ${x.posted} ${x.company.slice(0, 30).padEnd(30)} ${x.title.slice(0, 50).padEnd(50)} ${x.site}`);
