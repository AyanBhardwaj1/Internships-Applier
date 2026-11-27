// Scan sources for Summer 2027 internships, apply rules, de-dupe against the tracker.
// Sources:
//   speedyapply – speedyapply/2027-SWE-College-Jobs README tables (direct links, posting age)
//   simplify  – SimplifyJobs/Summer2027-Internships listings.json via raw.githubusercontent.com (works in the cloud today)
//   boards    – direct Greenhouse / Lever / Ashby public job-board APIs for companies in config/boards.json
//               (needs those hosts allowed in the environment's network settings)
import fs from 'node:fs';
import path from 'node:path';
import { P, ROOT, readJSON, writeJSON, urlKey, normTitle, normCompany, detectATS, today } from './util.mjs';
import { classify, quickScore, resumeFor, holdFor } from './rules.mjs';
import { rate } from './difficulty.mjs';

const SIMPLIFY_URL = 'https://raw.githubusercontent.com/SimplifyJobs/Summer2027-Internships/dev/.github/scripts/listings.json';

async function fetchJSON(url, { timeoutMs = 60000 } = {}) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: ac.signal, headers: { 'user-agent': 'internships-applier/1.0', accept: 'application/json' } });
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${url}`);
    return await r.json();
  } finally { clearTimeout(t); }
}

export async function fromSimplify({ maxAgeDays = 120 } = {}) {
  const cacheFile = path.join(P.cache, 'simplify-listings.json');
  let data;
  try { data = await fetchJSON(SIMPLIFY_URL, { timeoutMs: 120000 }); writeJSON(cacheFile, data); }
  catch (e) {
    console.error(`[simplify] fetch failed (${e.message}); using cache if present`);
    data = readJSON(cacheFile, []);
  }
  const cutoff = Date.now() / 1000 - maxAgeDays * 86400;
  return data
    .filter(x => x.active && x.is_visible !== false)
    .filter(x => (x.date_posted || x.date_updated || 0) >= cutoff)
    .map(x => ({
      source: 'simplify', sourceId: x.id, company: x.company_name, title: x.title, url: x.url.replace(/[?&]embed=true$/, ''),
      locations: x.locations || [], terms: x.terms || [], category: x.category || '', datePosted: x.date_posted,
      sponsorship: x.sponsorship, degrees: x.degrees || [],
    }));
}

// zshah101's auto-updated list (exact posting dates; many Workday links are filtered out later by the rules).
const ZSHAH_URL = 'https://raw.githubusercontent.com/zshah101/Automated-List-Of-Summer-2027-and-Fall-2026-Tech-Internships/main/docs/api/jobs.json';
export async function fromZshah() {
  const cacheFile = path.join(P.cache, 'zshah-jobs.json');
  let data;
  try { data = await fetchJSON(ZSHAH_URL, { timeoutMs: 120000 }); writeJSON(cacheFile, data); }
  catch (e) { console.error(`[zshah] fetch failed (${e.message}); using cache if present`); data = readJSON(cacheFile, { jobs: [] }); }
  return (data.jobs || []).filter(x => x.url && /summer 2027/i.test(`${x.season || ''} ${(x.seasons || []).join(' ')} ${x.title}`)).map(x => ({
    source: 'zshah', company: x.company, title: x.title, url: x.url, locations: [x.location].filter(Boolean), terms: [x.season].filter(Boolean),
    category: x.category || '', datePosted: Date.parse(x.posted_at || x.first_seen_at) / 1000 || undefined,
  }));
}

// speedyapply/2027-SWE-College-Jobs README tables (USA internships; direct posting links and an "Age" column).
const SPEEDY_URL = 'https://raw.githubusercontent.com/speedyapply/2027-SWE-College-Jobs/main/README.md';
export function parseSpeedy(md, now = Date.now() / 1000) {
  const out = [];
  const unit = { h: 3600, d: 86400, w: 7 * 86400, mo: 30 * 86400, y: 365 * 86400 };
  for (const line of md.split('\n')) {
    if (!line.startsWith('| <a') && !line.startsWith('| <strong')) continue;
    const cells = line.split('|').slice(1, -1).map(c => c.trim());
    if (cells.length < 5) continue;
    const company = (cells[0].match(/<strong>(.*?)<\/strong>/) || [, cells[0].replace(/<[^>]+>/g, '')])[1].trim();
    const href = [...line.matchAll(/href="([^"]+)"/g)].map(m => m[1]).find(u => !/imgur|^https?:\/\/(www\.)?[^/]+\/?$/.test(u));
    if (!company || !href) continue;
    const age = (cells[cells.length - 1].match(/^(\d+)\s*(h|d|w|mo|y)/) || []);
    out.push({ source: 'speedyapply', company, title: cells[1].replace(/<[^>]+>/g, '').trim(), url: href.replace(/&amp;/g, '&'),
      locations: cells[2].replace(/<\/?(br|details|summary)[^>]*>/g, ', ').replace(/<[^>]+>/g, '').split(/,\s*(?=[A-Z][^,]*,\s*[A-Z]{2}\b)|;\s*/).map(s => s.trim()).filter(Boolean),
      terms: ['Summer 2027'], category: '', datePosted: age[1] ? Math.round(now - Number(age[1]) * unit[age[2]]) : undefined });
  }
  return out;
}
export async function fromSpeedy() {
  const cacheFile = path.join(P.cache, 'speedyapply-readme.md');
  let md;
  try {
    const r = await fetch(SPEEDY_URL, { headers: { 'user-agent': 'internships-applier/1.0' } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`); md = await r.text(); fs.writeFileSync(cacheFile, md);
  } catch (e) { console.error(`[speedyapply] fetch failed (${e.message}); using cache if present`); md = fs.existsSync(cacheFile) ? fs.readFileSync(cacheFile, 'utf8') : ''; }
  return parseSpeedy(md);
}

// vanshb03/Summer2027-Internships (Simplify format). Its links are go.vansh.nyc short links (allowed in the environment since
// Nov 27), so only recent, active, software-looking Summer rows are resolved to their real posting URL.
const VANSH_URL = 'https://raw.githubusercontent.com/vanshb03/Summer2027-Internships/dev/.github/scripts/listings.json';
const VANSH_SW = /software|swe\b|developer|\bdata\b|machine learning|\bml\b|\bai\b|full[- ]?stack|back[- ]?end|front[- ]?end|platform|cloud|devops|web|mobile/i;
export async function fromVansh({ maxAgeDays = 30, limit = 600 } = {}) {
  const cacheFile = path.join(P.cache, 'vansh-listings.json');
  let data;
  try { data = await fetchJSON(VANSH_URL, { timeoutMs: 120000 }); writeJSON(cacheFile, data); }
  catch (e) { console.error(`[vanshb03] fetch failed (${e.message}); using cache if present`); data = readJSON(cacheFile, []); }
  const cutoff = Date.now() / 1000 - maxAgeDays * 86400;
  const rows = data.filter(x => x.active && x.is_visible !== false && /summer/i.test(x.season || '') && (x.date_posted || 0) >= cutoff && VANSH_SW.test(x.title)).slice(-limit);
  const resolved = readJSON(path.join(P.cache, 'vansh-resolved.json'), {});
  const queue = rows.filter(x => !resolved[x.url]);
  const worker = async () => { for (let x; (x = queue.shift());) {
    try { const r = await fetch(x.url, { redirect: 'manual', signal: AbortSignal.timeout(12000) }); const loc = r.headers.get('location'); if (loc) resolved[x.url] = loc; } catch {}
  } };
  await Promise.all(Array.from({ length: 8 }, worker));
  writeJSON(path.join(P.cache, 'vansh-resolved.json'), resolved);
  return rows.filter(x => resolved[x.url]).map(x => ({ source: 'vanshb03', sourceId: x.id, company: x.company_name, title: x.title, url: resolved[x.url],
    locations: x.locations || [], terms: ['Summer 2027'], category: '', datePosted: x.date_posted, sponsorship: x.sponsorship }));
}

// Direct job-board APIs (blocked until network allowlist includes the ATS hosts).
export async function fromBoards() {
  const cfg = readJSON(path.join(ROOT, 'config', 'boards.json'), { greenhouse: [], lever: [], ashby: [] });
  const out = [];
  const intern = /\bintern(ship)?s?\b|\bco-?op\b/i;
  const tasks = [];
  for (const b of cfg.greenhouse) tasks.push(fetchJSON(`https://boards-api.greenhouse.io/v1/boards/${b}/jobs?content=false`).then(d =>
    (d.jobs || []).filter(j => intern.test(j.title)).forEach(j => out.push({ source: 'greenhouse', company: b, title: j.title,
      url: j.absolute_url, locations: [j.location?.name].filter(Boolean), terms: [], category: '', datePosted: Date.parse(j.updated_at) / 1000 }))).catch(e => ({ b, e })));
  for (const b of cfg.lever) tasks.push(fetchJSON(`https://api.lever.co/v0/postings/${b}?mode=json`).then(d =>
    d.filter(j => intern.test(j.text)).forEach(j => out.push({ source: 'lever', company: b, title: j.text, url: j.hostedUrl,
      locations: [j.categories?.location, ...(j.categories?.allLocations || [])].filter(Boolean), terms: [], category: j.categories?.team || '', datePosted: j.createdAt / 1000 }))).catch(e => ({ b, e })));
  for (const b of cfg.ashby) tasks.push(fetchJSON(`https://api.ashbyhq.com/posting-api/job-board/${b}`).then(d =>
    (d.jobs || []).filter(j => intern.test(j.title)).forEach(j => out.push({ source: 'ashby', company: b, title: j.title, url: j.jobUrl,
      locations: [j.location, ...(j.secondaryLocations || []).map(s => s.location)].filter(Boolean), terms: [], category: j.department || '', datePosted: Date.parse(j.publishedAt) / 1000 }))).catch(e => ({ b, e })));
  const res = await Promise.all(tasks);
  const failed = res.filter(r => r && r.e);
  if (failed.length) console.error(`[boards] ${failed.length}/${tasks.length} boards failed (first: ${failed[0].b}: ${failed[0].e.message})`);
  return out;
}

export function trackerIndex(tracker) {
  const keys = new Set(), titles = new Set();
  for (const r of tracker.rows || []) {
    if (r.url) keys.add(urlKey(r.url));
    titles.add(`${normCompany(r.company)}|${normTitle(r.role)}`);
  }
  return { keys, titles, has: j => keys.has(urlKey(j.url)) || titles.has(`${normCompany(j.company)}|${normTitle(j.title)}`) };
}

export const DEFAULT_SOURCES = ['simplify', 'zshah', 'speedyapply', 'vanshb03', 'zero2sudo'];

export async function scan({ sources = DEFAULT_SOURCES, maxAgeDays = 120 } = {}) {
  const tracker = readJSON(P.tracker, { rows: [] });
  const idx = trackerIndex(tracker);
  let jobs = [];
  if (sources.includes('simplify')) jobs.push(...await fromSimplify({ maxAgeDays }));
  if (sources.includes('boards')) jobs.push(...await fromBoards());
  if (sources.includes('vanshb03')) jobs.push(...await fromVansh().catch(e => (console.error(`[vanshb03] ${e.message}`), [])));
  if (sources.includes('speedyapply')) jobs.push(...await fromSpeedy().catch(e => (console.error(`[speedyapply] ${e.message}`), [])));
  if (sources.includes('zshah')) jobs.push(...await fromZshah().catch(e => (console.error(`[zshah] ${e.message}`), [])));
  if (sources.includes('zero2sudo')) {
    // zero2sudo's public Notion job table (docs/SOURCES.md). Instagram stories are not scraped.
    try { const z = await import('./zero2sudo.mjs'); jobs.push(...z.notionToJobs(await z.fromNotion())); }
    catch (e) { console.error(`[zero2sudo] ${e.message}`); }
  }
  // Company-site links like stripe.com/jobs?gh_jid=123 -> the real Greenhouse board form.
  const boards = readJSON(path.join(ROOT, 'config', 'boards.json'), { greenhouseByCompany: {} });
  for (const j of jobs) {
    const d = detectATS(j.url);
    if (d.ats === 'greenhouse-embed') {
      const b = boards.greenhouseByCompany[String(j.company).toLowerCase()];
      if (b) { j.originalUrl = j.url; j.url = `https://job-boards.greenhouse.io/${b}/jobs/${d.jobId}`; }
    }
  }
  // de-dupe within the scan
  const seen = new Set();
  jobs = jobs.filter(j => { const k = urlKey(j.url); if (seen.has(k)) return false; seen.add(k); return true; });

  const prev = readJSON(P.candidates, { jobs: [] });
  const prevById = new Map(prev.jobs.map(j => [j.id, j]));
  const out = [];
  for (const j of jobs) {
    const id = urlKey(j.url);
    const c = classify(j);
    const tracked = idx.has(j);
    const hold = holdFor(j.company);
    const p = prevById.get(id);
    out.push({
      id, ...j, ats: detectATS(j.url).ats, lane: tracked ? 'tracked' : c.lane, ok: c.ok && !tracked,
      reasons: c.reasons, hold: hold ? (hold.why || hold.note) : null, score: quickScore(j), resume: resumeFor(j.title), difficulty: rate({ ...j, ats: detectATS(j.url).ats }).level,
      firstSeen: p?.firstSeen || today(),
    });
  }
  out.sort((a, b) => (b.ok - a.ok) || (b.score - a.score) || ((b.datePosted || 0) - (a.datePosted || 0)));
  const result = { scannedAt: new Date().toISOString(), sources, total: out.length, jobs: out };
  writeJSON(P.candidates, result);
  return result;
}
