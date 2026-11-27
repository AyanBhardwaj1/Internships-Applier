// Recruiting difficulty, 1 (easy, like PNC) to 4 (hard, top tier). See config/difficulty.json.
import path from 'node:path';
import { ROOT, readJSON } from './util.mjs';

const cfg = readJSON(path.join(ROOT, 'config', 'difficulty.json'), { levels: {}, defaults: {} });
export const norm = s => String(s || '').toLowerCase().replace(/&#39;|'/g, '').replace(/,?\s*(inc\.?|llc|corp(oration)?|ltd|co)\.?$/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const LEVEL = new Map();
// Evidence-based ratings with sources (config/difficulty-sourced.json) win over the hand lists below.
const SOURCED = new Map((readJSON(path.join(ROOT, 'config', 'difficulty-sourced.json'), { ratings: [] }).ratings || []).map(r => [norm(r.company), r]));
export const sourced = company => SOURCED.get(norm(company)) || null;
for (const [lvl, names] of Object.entries(cfg.levels || {})) for (const n of names) LEVEL.set(norm(n), Number(lvl));
export const LABEL = { 1: 'easy', 2: 'easy-medium', 3: 'medium', 4: 'hard' };

/** @returns {{ level: 1|2|3|4, label: string, why: string }} */
export function rate(job) {
  const c = norm(job.company);
  const hit = LEVEL.get(c) ?? [...LEVEL.entries()].find(([k]) => k.length >= 5 && (c.startsWith(k + ' ') || k.startsWith(c + ' ')))?.[1];
  let level, why;
  const src = SOURCED.get(c);
  if (src) return { level: src.level, label: LABEL[src.level], why: `sourced (${src.confidence} confidence)`, sources: src.sources };
  if (hit) { level = hit; why = 'listed in config/difficulty.json'; }
  else if (/research|scientist|phd/i.test(job.title || '')) { level = cfg.defaults.researchTitle || 3; why = 'research-style title'; }
  else if (/ashby/.test(job.ats || '') && /san francisco|\bsf\b|new york|nyc|palo alto|bay area/i.test((job.locations || []).join(' '))) { level = cfg.defaults.ashbyStartup || 2; why = 'SF/NYC startup on Ashby'; }
  else { level = cfg.defaults.unknown || 1; why = 'lesser-known company'; }
  return { level, label: LABEL[level], why };
}

/** Loose company match against a set of names already applied to or queued. */
export function makeAppliedMatcher(names) {
  const keys = [...new Set([...names].map(norm).filter(k => k.length >= 3))];
  const squash = s => s.replace(/ /g, '');
  const sq = keys.map(squash);
  return company => {
    const c = norm(company), cs = squash(c);
    if (!cs) return false;
    return keys.includes(c) || sq.some(k => k.length >= 4 && (cs === k || cs.startsWith(k) || (k.startsWith(cs) && cs.length >= 4)));
  };
}
