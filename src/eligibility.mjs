// Read a posting's description for limits the application form often doesn't ask about:
// graduation windows, class-year requirements, grad-student/PhD-only roles, and non-summer co-op dates.
// Ayan: first-year, graduating May 2029 (profile.education). Never misstate either to get past a gate.
import { detectATS } from './util.mjs';

const strip = h => String(h || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
  .replace(/&#39;|&#x27;/g, "'").replace(/&#xa0;|&nbsp;/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

export async function fetchDescription(url) {
  const d = detectATS(url);
  const get = async u => { const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
  if (d.ats === 'greenhouse' && d.board && d.jobId) return strip((await get(`https://boards-api.greenhouse.io/v1/boards/${d.board}/jobs/${d.jobId}`)).content);
  if (d.ats === 'lever' && d.board && d.jobId) { const j = await get(`https://api.lever.co/v0/postings/${d.board}/${d.jobId}`); return strip([j.descriptionPlain, ...(j.lists || []).map(l => `${l.text}: ${strip(l.content)}`), j.additionalPlain].join(' ')); }
  if (d.ats === 'ashby' && d.board && d.jobId) { const b = await get(`https://api.ashbyhq.com/posting-api/job-board/${d.board}`); const j = (b.jobs || []).find(x => x.id === d.jobId || (x.jobUrl || '').includes(d.jobId)); return strip(j?.descriptionPlain || j?.descriptionHtml || ''); }
  if (d.ats === 'smartrecruiters' && d.board && d.jobId) { const j = await get(`https://api.smartrecruiters.com/v1/companies/${d.board}/postings/${String(d.jobId).split('-')[0]}`); return strip(Object.values(j.jobAd?.sections || {}).map(x => x.text || '').join(' ')); }
  return '';
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12, spring: 5, summer: 8, fall: 12, autumn: 12, winter: 12 };
const ym = (mon, yr) => Number(yr) * 100 + (MONTHS[String(mon || '').slice(0, 3).toLowerCase()] || MONTHS[String(mon || '').toLowerCase()] || 6);

/**
 * @param text posting description
 * @param me { gradYear: 2029, gradMonth: 5, classYear: 'Freshman' }
 * @returns {{ ok: boolean, blockers: string[], notes: string[] }}
 */
export function checkEligibility(text, me = { gradYear: 2029, gradMonth: 5, classYear: 'Freshman' }) {
  const t = ` ${text} `;
  const blockers = [], notes = [];
  const mine = me.gradYear * 100 + me.gradMonth;
  const W = '(spring|summer|fall|autumn|winter|jan\\w*|feb\\w*|mar\\w*|apr\\w*|may|jun\\w*|jul\\w*|aug\\w*|sep\\w*|oct\\w*|nov\\w*|dec\\w*)?\\s*';
  // "graduation date between December 2027 and May 2028", "graduating 2027 to 2029", "expected graduation in Winter 2026/Spring 2027"
  const range = new RegExp(`graduat\\w*[^.]{0,60}?(?:between|from|of|in|date)?\\s*${W}(20\\d\\d)\\s*(?:-|–|—|to|and|through|or|/)\\s*${W}(20\\d\\d)`, 'gi');
  for (const m of t.matchAll(range)) {
    const lo = ym(m[1], m[2]), hi = ym(m[3], m[4]);
    if (hi < lo) continue;
    if (mine > hi) blockers.push(`Grad window ends ${m[3] || ''} ${m[4]}`.replace(/\s+/g, ' ') + ` ("${m[0].trim().slice(0, 90)}")`);
    else notes.push(`Grad window ${m[2]}–${m[4]} includes ${me.gradYear}`);
  }
  if (/\b(only|exclusively)\b[^.]{0,40}\b(ph\.?d|doctoral)\b|\bph\.?d\.? students? (only|will be considered)|only ph\.?d/i.test(t)) blockers.push('PhD students only');
  if (/\b(seeking|for|ideal for)\b[^.]{0,30}\bgraduate students\b|\b(master'?s|graduate) students only\b/i.test(t) && !/undergraduate (or|and) graduate|bachelor'?s,? (or|and) master/i.test(t)) blockers.push('Graduate students only');
  const yearReq = t.match(/\b(must be|should be|currently)\b[^.]{0,30}\b((rising )?(sophomore|junior|senior)s?(,? (or|and) (rising )?(junior|senior)s?)*(,? (or|and) (rising )?(junior|senior)s?)?)\b/i)
    || t.match(/\b(rising (junior|senior)s?|junior or senior|juniors? and seniors?|completed (your|their)? ?junior year|entering (your|their)? ?senior year)\b/i);
  if (yearReq) {
    const s = yearReq[0].toLowerCase();
    // Standing is flexible (first-year by enrollment, junior by credits): any allowed standing that the role accepts counts.
    const years = me.classYears || [me.classYear];
    const ok = { Freshman: /freshm|first[- ]year/, Sophomore: /sophomore/, Junior: /junior/, Senior: /\bsenior/ };
    const allowsMe = /rising senior|completed (your|their)? ?junior year|entering (your|their)? ?senior year/.test(s) ? years.includes('Senior') : years.some(y => ok[y]?.test(s));
    if (!allowsMe) blockers.push(`Class year: "${yearReq[0].trim().slice(0, 80)}"`);
  }
  if (/\b(may|spring) 20(2[0-8])\b[^.]{0,40}\b(graduates?|grads?)\b[^.]{0,20}\b(not|in)eligible/i.test(t)) notes.push('Some grad years excluded; check');
  // A non-summer start date for the job itself (ignore interview/application/offer timelines).
  for (const sent of t.split(/(?<=[.!?])\s+/)) {
    const coop = sent.match(/\b(beginning|starting|start)\b[^.]{0,30}\b(january|february|march|september|fall|spring)\b[^.]{0,20}20\d\d/i);
    if (coop && !/summer|may|june/i.test(coop[0]) && !/interview|application|offer|recruit/i.test(sent)) { blockers.push(`Starts ${coop[0].trim().slice(0, 60)} (not summer)`); break; }
  }
  // "looking for interns for Fall or Winter", "Spring 2027 co-op" with no summer option anywhere in the posting.
  const offTerm = t.match(/\b(interns?|internships?|co-?ops?)\b[^.]{0,25}\bfor (the )?(fall|winter|spring)( or (fall|winter|spring))?\b|\b(fall|winter|spring) 20(2[6-9])\b[^.]{0,15}\b(internship|intern|co-?op|cohort|term)\b/i);
  if (offTerm && !/\bsummer\b/i.test(t)) blockers.push(`Term is ${offTerm[0].trim().slice(0, 60)} (no summer option)`);
  // "start no later than May 3": before a UT Austin spring term ends (mid-May), a start-date clash.
  const early = t.match(/\bstart(ing)?\b[^.]{0,25}\b(no later than|by|before)\s+(april|may)\s+(\d{1,2})\b/i);
  if (early && (/april/i.test(early[3]) || Number(early[4]) < 15)) blockers.push(`Must start ${early[0].trim().slice(0, 50)} (before his spring term ends)`);
  // "strong interest in a full-time role in 2027 or 2028" points at a 2027/2028 graduation.
  if (/full[- ]time (software engineering |engineering )?(role|position|opportunit\w+)[^.]{0,20}\bin 20(2[6-8])( or 20(2[6-8]))?\b/i.test(t)) notes.push('Wants a full-time hire in 2027/2028 (graduation likely expected by then); check');
  if (/\bare you (currently )?a (rising )?senior\b|have you completed your junior year|entering your senior year/i.test(t) && !(me.classYears || [me.classYear]).includes('Senior')) blockers.push('Form asks for seniors / completed junior year');
  if (/close[sd]?|deadline|accepting applications[^.]{0,40}until/i.test(t)) {
    const m = t.match(/(accepting applications|applications? (are )?(open|accepted|reviewed))[^.]{0,80}\b(until|through|by|between|close|deadline)\b[^.]{0,40}/i); if (m) notes.push(m[0].trim().slice(0, 110));
  }
  if (/only us citizens|u\.?s\.? citizens? only|must be a u\.?s\.? citizen|us citizenship (is )?required/i.test(t)) notes.push('US citizens only (he qualifies)');
  return { ok: blockers.length === 0, blockers: [...new Set(blockers)], notes: [...new Set(notes)] };
}
