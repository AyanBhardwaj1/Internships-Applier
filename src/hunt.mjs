// One-shot "find more internships" loop:
//   scan -> keep software/data/AI roles at companies not yet applied to or queued -> rate difficulty ->
//   read each posting for eligibility limits -> queue the best (easy and newest first) -> pre-fill (fill only, never submit)
//   -> merge into private/plan/plan.json (scripts/build-plan.mjs) -> render the batch page (scripts/apply-plan.mjs).
// Submitting stays manual: the Mac session opens these only when Ayan says "go".
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, P, PRIVATE, readJSON, writeJSON, slugify, applyUrl, nowISO } from './util.mjs';
import { rate, makeAppliedMatcher } from './difficulty.mjs';
import { isQuant } from './rules.mjs';
import { fetchDescription, checkEligibility } from './eligibility.mjs';

const SOFTWARE = /software|swe\b|sde\b|developer|\bdata\b|machine learning|\bml\b|\bai\b|full[- ]?stack|back[- ]?end|front[- ]?end|platform|cloud|devops|\bsre\b|site reliability|analytics|ai automation|software automation|test automation|computer science|web|mobile|ios|android/i;
const NOT_SOFTWARE = /mechanical|electrical|structural|materials|optical|photonics|aerodynamic|composite|thermal|manufacturing engineer|process engineer|quality engineer|test engineer|field engineer|architectural|civil|chemical|controls engineer|gnc|propulsion|hardware|project engineer|sourcing|service engineer|safety|plumbing|firmware|embedded|recruiting|marketing|sales|accounting|people|product manag|service desk|helpdesk|building automation|automation systems/i;

/** Names already applied to (tracker, Mac data) or queued. */
function appliedNames() {
  const names = new Set();
  for (const f of ['exclude-live.txt', 'exclude-companies.txt']) {
    const p = path.join(P.cache, f); if (fs.existsSync(p)) fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).forEach(n => names.add(n));
  }
  for (const r of readJSON(P.tracker, { rows: [] }).rows) names.add(r.company);
  for (const f of fs.readdirSync(P.queueDir)) { const q = readJSON(path.join(P.queueDir, f)); if (q.status !== 'closed') names.add(q.company); }
  return names;
}

export async function hunt({ maxNew = 14, freshDays = 45, scan = true, fill = true, log = console.log } = {}) {
  if (scan) { const { scan: doScan, DEFAULT_SOURCES } = await import('./scan.mjs'); const r = await doScan({ sources: [...DEFAULT_SOURCES, 'boards'] }); log(`scanned ${r.total} listings (lists + ${'company boards'})`); }
  const c = readJSON(P.candidates, { jobs: [] });
  const prof = readJSON(P.profile);
  const me = { gradYear: prof.education.graduation.year, gradMonth: prof.education.graduation.month, classYear: prof.education.classYear, classYears: prof.education.classYearsAllowed };
  const applied = makeAppliedMatcher(appliedNames());
  const now = Date.now() / 1000;
  const seen = new Set();
  const pool = c.jobs
    .filter(j => j.ok && !j.hold && !applied(j.company) && !isQuant(j.company, j.title))
    .filter(j => SOFTWARE.test(j.title) && !NOT_SOFTWARE.test(j.title))
    .filter(j => !j.datePosted || now - j.datePosted < freshDays * 86400)
    .filter(j => { const k = j.company.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
    .map(j => ({ ...j, diff: rate(j) })).filter(j => j.diff.level <= 3)
    .sort((a, b) => a.diff.level - b.diff.level || (b.datePosted || 0) - (a.datePosted || 0));
  log(`${pool.length} new companies with eligible-looking roles`);
  const picked = [];
  for (const j of pool) {
    if (picked.length >= maxNew) break;
    let e, text = null;
    try { text = await fetchDescription(j.url); e = checkEligibility(text, me); } catch { e = { ok: true, blockers: [] }; }
    if (text !== null && text.trim().length < 200) { log(`  skip ${j.company}: posting text is empty (likely closed)`); continue; }
    if (!e.ok) { log(`  skip ${j.company}: ${e.blockers.join('; ')}`); continue; }
    const slug = slugify(`${j.company}-${j.title}`).slice(0, 48) + '-' + j.id.split(':').pop().slice(-6);
    writeJSON(path.join(P.queueDir, `${slug}.json`), { slug, id: j.id, company: j.company, title: j.title, url: j.url, applyUrl: applyUrl(j.url), ats: j.ats,
      locations: j.locations, terms: j.terms, resume: j.resume, score: j.score, status: 'new', approved: false, overrides: {}, asks: [], notes: [], addedAt: nowISO(), history: [],
      origin: 'hunt', posted: j.datePosted ? new Date(j.datePosted * 1000).toISOString().slice(0, 10) : null });
    picked.push({ slug, level: j.diff.level, name: j.company, why: `Found by hunt; difficulty ${j.diff.label} (${j.diff.why})` });
    log(`  queued ${j.company} — ${j.title} [${j.diff.label}]`);
  }
  if (fill) for (const p of picked) {
    try { execFileSync(process.execPath, [path.join(ROOT, 'bin', 'apply.mjs'), 'fill', p.slug], { stdio: 'ignore', timeout: 300000, env: process.env }); }
    catch { log(`  fill failed for ${p.slug}`); }
  }
  const addFile = path.join(PRIVATE, 'plan', 'hunt-additions.json');
  writeJSON(addFile, picked);
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-plan.mjs'), addFile], { stdio: 'inherit' });
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'apply-plan.mjs')], { stdio: 'inherit' });
  return picked;
}
