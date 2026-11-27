#!/usr/bin/env node
// Build the "Apply Batches" page from private/plan/plan.json + the queue files.
// plan.json: { title, createdAt, note, batches: [{ name, why, items: [{ slug, diff, why }] }] }
// Output: private/plan/apply-batches.html (personal data: stays in private/, published only as a private artifact).
import fs from 'node:fs';
import path from 'node:path';
import { P, PRIVATE, readJSON } from '../src/util.mjs';

const planFile = process.argv[2] || path.join(PRIVATE, 'plan', 'plan.json');
const plan = readJSON(planFile);
const out = path.join(path.dirname(planFile), 'apply-batches.html');
const DLABEL = d => ({ easy: 'Easy', 'easy-medium': 'Easy-medium', medium: 'Medium' }[d] || 'Medium');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const RESUME = { swe: 'SWE resume (Ayan_Bhardwaj -- Resume.pdf)', ml: 'ML/AI resume (short-resume-ml-ai-engineering-may-2029.pdf)', pm: 'PM resume (short-resume-product-management-may-2029.pdf)' };
const STATUS = {
  ready: ['ready', 'Pre-filled. Every required question has an answer; give it a quick look and submit.'],
  needs_input: ['ask', 'Needs your answer on the flagged question.'],
  captcha: ['warn', 'CAPTCHA expected. Tick it yourself, then Submit.'],
  closed: ['bad', 'Posting closed. Skip it.'],
  no_form: ['warn', 'No form found in the cloud. Open the link and apply on the company page.'],
  new: ['ask', 'Not pre-filled yet. Fill from your profile.'],
};

let n = 0;
const card = (it, q) => {
  n++;
  // Personal details (address etc.) come from the profile at fill time; keep them off the page.
  const answers = Object.entries(q?.overrides || {}).filter(([k]) => !/address|street|zip|phone|legal name/i.test(k));
  const open = (q?.asks || []).filter(a => a.required && !(q.overrides || {})[a.q]);
  const raw = q?.status === 'handed_to_mac' ? (q.cloudStatus || 'ready') : q?.status;
  const st = raw === 'needs_input' && !open.length ? 'ready' : raw;
  const [cls, label] = STATUS[st] || ['ask', st || 'unknown'];
  return `<article class="job" data-diff="${esc(it.diff)}" id="j-${esc(it.slug)}">
  <header>
    <label class="done"><input type="checkbox" id="c-${esc(it.slug)}" data-slug="${esc(it.slug)}"><span class="num">${n}</span></label>
    <div class="head">
      <h3>${esc(it.name || q?.company || it.slug)}</h3>
      <p class="role">${esc(q?.title || '')}</p>
    </div>
    <span class="chip ${esc(it.diff)}">${DLABEL(it.diff)}</span>
  </header>
  <dl>
    <div><dt>Posted</dt><dd>${q?.posted ? `${esc(q.posted)}${(Date.now() - Date.parse(q.posted)) < 7 * 864e5 ? ' <span class="new">new this week</span>' : ''}` : 'date not listed'}</dd></div>
    <div><dt>Where</dt><dd>${esc((q?.locations || [])[0] || '—')}</dd></div>
    <div><dt>Form</dt><dd>${esc(q?.ats || '')}</dd></div>
    <div><dt>Resume</dt><dd>${esc(RESUME[q?.resume] || q?.resume || 'SWE')}</dd></div>
  </dl>
  <p class="why">${esc(it.why)}</p>
  ${it.evidence ? `<p class="evid"><b>Difficulty evidence:</b> ${esc(it.evidence)}</p>` : ''}
  <p class="state ${cls}">${esc(label)}</p>
  ${answers.length ? `<details><summary>${answers.length} prepared answer${answers.length > 1 ? 's' : ''}</summary>${answers.map(([k, v]) => `<div class="qa"><p class="q">${esc(k)}</p><p class="a">${esc(v)}</p><button type="button" class="copy" data-copy="${esc(v)}">Copy</button></div>`).join('')}</details>` : ''}
  ${open.length ? `<div class="open"><p class="q-label">Still needs you</p>${open.map(a => `<p class="q">${esc(a.q)}${a.options?.length ? ` <span class="opts">(${esc(a.options.slice(0, 6).join(' / '))})</span>` : ''}</p>`).join('')}</div>` : ''}
  <a class="go" href="${esc(q?.applyUrl || q?.url)}" target="_blank" rel="noopener">Open application</a>
</article>`;
};

const queue = new Map(fs.readdirSync(P.queueDir).filter(f => f.endsWith('.json')).map(f => { const q = readJSON(path.join(P.queueDir, f)); return [q.slug, q]; }));
const total = plan.batches.reduce((a, b) => a + b.items.length, 0);
const all = plan.batches.flatMap(b => b.items);
const easy = all.filter(i => i.diff === 'easy').length, easyMed = all.filter(i => i.diff === 'easy-medium').length;
const body = plan.batches.map((b, i) => `<section class="batch" id="batch-${i + 1}">
  <div class="bhead"><h2>Batch ${i + 1}</h2><p>${esc(b.why)}</p><span class="prog" data-batch="${i + 1}"></span></div>
  <div class="grid">${b.items.map(it => card(it, queue.get(it.slug))).join('\n')}</div>
</section>`).join('\n');

const backup = (plan.backup || []).length ? `<section class="batch" id="backup">
  <div class="bhead"><h2>Backup list</h2><p>Verified open, not pre-filled. Use these after the batches, still 7 at a time.</p></div>
  <div class="grid">${plan.backup.map(b => `<article class="job" data-diff="${esc(b.diff)}"><header><div class="head"><h3>${esc(b.company)}</h3><p class="role">${esc(b.title)}</p></div><span class="chip ${esc(b.diff)}">${DLABEL(b.diff)}</span></header><p class="why">${esc(b.why)}</p><a class="go" href="${esc(b.url)}" target="_blank" rel="noopener">Open posting</a></article>`).join('\n')}</div>
</section>` : '';
const fresh = d => d && (Date.now() - Date.parse(d)) < 7 * 864e5 ? ' <span class="new">new this week</span>' : '';
const macOnly = (plan.macOnly || []).length ? `<section class="batch" id="mac-only">
  <div class="bhead"><h2>Mac-only roles</h2><p>The cloud can't open these forms (company career sites), so nothing is pre-filled. Easy and newest first; still 7 tabs at a time. Skip any that force you to create an account.</p></div>
  <div class="grid">${plan.macOnly.map(b => `<article class="job" data-diff="${esc(b.diff)}"><header><div class="head"><h3>${esc(b.company)}</h3><p class="role">${esc(b.title)}</p></div><span class="chip ${esc(b.diff)}">${DLABEL(b.diff)}</span></header><dl><div><dt>Posted</dt><dd>${esc(b.posted || 'date not listed')}${fresh(b.posted)}</dd></div><div><dt>Where</dt><dd>${esc(b.location || '—')}</dd></div><div><dt>Site</dt><dd>${esc(b.host || '')}</dd></div></dl><p class="why">${esc(b.account || '')}</p>${b.evidence ? `<p class="evid"><b>Difficulty evidence:</b> ${esc(b.evidence)}</p>` : ''}<a class="go" href="${esc(b.url)}" target="_blank" rel="noopener">Open posting</a></article>`).join('\n')}</div>
</section>` : '';
const accountOnly = (plan.accountOnly || []).length ? `<section class="batch" id="account-only">
  <div class="bhead"><h2>Needs an account (your call)</h2><p>Your rules skip sites that make you create an account (Workday, iCIMS, Oracle, Avature, Eightfold). These are the best ones of that kind, easy and newest first; difficulty here is an estimate, not sourced. Nothing is filled. Tell the Mac "account ones OK" if you want them.</p></div>
  <div class="grid">${plan.accountOnly.map(b => `<article class="job" data-diff="${esc(b.diff)}"><header><div class="head"><h3>${esc(b.company)}</h3><p class="role">${esc(b.title)}</p></div><span class="chip ${esc(b.diff)}">${DLABEL(b.diff)}</span></header><dl><div><dt>Posted</dt><dd>${esc(b.posted)}${fresh(b.posted)}</dd></div><div><dt>Where</dt><dd>${esc(b.location || '—')}</dd></div><div><dt>Site</dt><dd>${esc(b.site)}</dd></div></dl><p class="evid">${esc(b.why)}</p><a class="go" href="${esc(b.url)}" target="_blank" rel="noopener">Open posting</a></article>`).join('\n')}</div>
</section>` : '';
const html = `<title>Apply Batches</title>
<meta name="claude:viewport-fit-sides" content="cover">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@500&display=swap">
<style>
/* Layout: a single column of numbered batches, each a grid of job tickets you tick off as you submit. */
:root{
  --bg:#f3f5f7; --surface:#ffffff; --fg:#17202a; --muted:#5b6876; --line:#d9dfe5; --accent:#1f6f8b;
  --easy:#2f7d4f; --easy-bg:#e3f2e8; --med:#9a6412; --med-bg:#fbefd9; --bad:#a83a32; --bad-bg:#f8e3e1; --ask-bg:#e6eff4;
  --sans:"IBM Plex Sans",system-ui,-apple-system,"Segoe UI",sans-serif; --mono:"IBM Plex Mono",ui-monospace,Menlo,monospace;
}
@media (prefers-color-scheme: dark){:root:not([data-theme="light"]){
  --bg:#11161b; --surface:#19212a; --fg:#e7edf2; --muted:#9aa8b5; --line:#2b3641; --accent:#5fb3d0;
  --easy:#7fd19e; --easy-bg:#183325; --med:#f0bd6a; --med-bg:#3a2a12; --bad:#f09a92; --bad-bg:#3a1c1a; --ask-bg:#1c2c37; color-scheme:dark}}
:root[data-theme="dark"]{
  --bg:#11161b; --surface:#19212a; --fg:#e7edf2; --muted:#9aa8b5; --line:#2b3641; --accent:#5fb3d0;
  --easy:#7fd19e; --easy-bg:#183325; --med:#f0bd6a; --med-bg:#3a2a12; --bad:#f09a92; --bad-bg:#3a1c1a; --ask-bg:#1c2c37; color-scheme:dark}
body{background:var(--bg);color:var(--fg);font:15px/1.5 var(--sans);padding-left:max(16px,env(safe-area-inset-left,0px));padding-right:max(16px,env(safe-area-inset-right,0px));padding-block:24px 48px}
.wrap{max-width:1080px;margin:0 auto;display:grid;gap:28px}
h1{font-size:1.7rem;margin:0;text-wrap:balance;font-weight:600}
.lede{margin:6px 0 0;color:var(--muted);max-width:68ch}
.rules{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;padding:0;list-style:none}
.rules li{font-size:.8rem;border:1px solid var(--line);border-radius:999px;padding:3px 10px;color:var(--muted);background:var(--surface)}
.filters{display:flex;gap:8px;flex-wrap:wrap}
.filters button{font:500 .85rem var(--sans);border:1px solid var(--line);background:var(--surface);color:var(--fg);padding:6px 12px;border-radius:8px;cursor:pointer}
.filters button[aria-pressed="true"]{border-color:var(--accent);color:var(--accent)}
.batch{display:grid;gap:12px}
.bhead{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;border-bottom:2px solid var(--fg);padding-bottom:6px}
.bhead h2{margin:0;font-size:1.15rem;letter-spacing:.02em}
.bhead p{margin:0;color:var(--muted);font-size:.9rem;flex:1;min-width:0}
.prog{font:500 .8rem var(--mono);color:var(--accent)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px}
.job{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:14px;display:grid;gap:8px;align-content:start;min-width:0}
.job.is-done{opacity:.55}
.job header{display:flex;gap:10px;align-items:flex-start}
.head{flex:1;min-width:0}
.job h3{margin:0;font-size:1rem}
.role{margin:0;color:var(--muted);font-size:.88rem}
.done{display:flex;align-items:center;gap:6px;cursor:pointer}
.done input{width:18px;height:18px;accent-color:var(--accent)}
.num{font:500 .8rem var(--mono);color:var(--muted);font-variant-numeric:tabular-nums}
.new{font-size:.7rem;font-weight:600;color:var(--easy);background:var(--easy-bg);padding:1px 6px;border-radius:999px;margin-left:4px}
.chip{font-size:.72rem;font-weight:600;letter-spacing:.04em;text-transform:uppercase;padding:2px 8px;border-radius:999px}
.chip.easy{background:var(--easy-bg);color:var(--easy)} .chip.easy-medium{background:var(--ask-bg);color:var(--accent)} .chip.medium{background:var(--med-bg);color:var(--med)}
dl{margin:0;display:grid;gap:2px}
dl div{display:flex;gap:8px;font-size:.84rem} dt{color:var(--muted);width:56px;flex:none} dd{margin:0;min-width:0;overflow-wrap:anywhere}
.why{margin:0;font-size:.84rem}
.evid{margin:0;font-size:.78rem;color:var(--muted)}
.state{margin:0;font-size:.82rem;padding:6px 8px;border-radius:6px;background:var(--ask-bg)}
.state.ready{background:var(--easy-bg);color:var(--easy)} .state.warn{background:var(--med-bg);color:var(--med)} .state.bad{background:var(--bad-bg);color:var(--bad)}
details summary{cursor:pointer;font-size:.85rem;color:var(--accent)}
.qa{border-top:1px solid var(--line);padding-top:8px;margin-top:8px;display:grid;gap:4px}
.q{margin:0;font-size:.82rem;color:var(--muted)} .a{margin:0;font-size:.86rem;white-space:pre-wrap}
.opts{color:var(--muted)}
.open{border:1px dashed var(--med);border-radius:6px;padding:8px;display:grid;gap:4px}
.q-label{margin:0;font-size:.72rem;text-transform:uppercase;letter-spacing:.06em;color:var(--med);font-weight:600}
.copy{justify-self:start;font:500 .78rem var(--sans);border:1px solid var(--line);background:transparent;color:var(--fg);border-radius:6px;padding:2px 8px;cursor:pointer}
.go{justify-self:start;text-decoration:none;background:var(--accent);color:var(--surface);font-weight:600;font-size:.88rem;padding:7px 12px;border-radius:8px}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
@media (max-width:420px){.grid{grid-template-columns:1fr}}
</style>
<div class="wrap">
  <header>
    <h1>${esc(plan.title)}</h1>
    <p class="lede">${esc(plan.note)} ${total} applications in ${plan.batches.length} batches of at most 7: ${easy} easy (PNC-level), ${easyMed} easy-medium, ${total - easy - easyMed} medium (Expedia-level). Work top to bottom; tick each one after you submit.</p>
    <ul class="rules"><li>Max 7 tabs at a time</li><li>Grad date: May 2029</li><li>Class year: first-year or junior by credits</li><li>Sponsorship: No</li><li>Never solve a CAPTCHA for you; you tick it</li><li>Checked against everything you and your Mac applied to</li></ul>
  </header>
  <div class="filters" role="group" aria-label="Filter by difficulty">
    <button type="button" data-f="all" aria-pressed="true">All</button>
    <button type="button" data-f="easy" aria-pressed="false">Easy</button>
    <button type="button" data-f="easy-medium" aria-pressed="false">Easy-medium</button>
    <button type="button" data-f="medium" aria-pressed="false">Medium</button>
  </div>
  ${body}
  ${macOnly}
  ${accountOnly}
  ${backup}
</div>
<script>
(function(){
  var KEY='apply-batches-done';var done={};try{done=JSON.parse(localStorage.getItem(KEY)||'{}')}catch(e){}
  function save(){try{localStorage.setItem(KEY,JSON.stringify(done))}catch(e){}}
  function prog(){document.querySelectorAll('.batch').forEach(function(b){var all=b.querySelectorAll('input[type=checkbox]');var c=0;all.forEach(function(x){if(x.checked)c++});b.querySelector('.prog').textContent=c+' / '+all.length+' sent'})}
  document.querySelectorAll('.job input[type=checkbox]').forEach(function(x){x.checked=!!done[x.dataset.slug];x.closest('.job').classList.toggle('is-done',x.checked);
    x.addEventListener('change',function(){done[x.dataset.slug]=x.checked;x.closest('.job').classList.toggle('is-done',x.checked);save();prog()})});
  prog();
  document.querySelectorAll('.filters button').forEach(function(b){b.addEventListener('click',function(){var f=b.dataset.f;
    document.querySelectorAll('.filters button').forEach(function(o){o.setAttribute('aria-pressed',o===b?'true':'false')});
    document.querySelectorAll('.job').forEach(function(j){j.hidden=!(f==='all'||j.dataset.diff===f)})})});
  document.querySelectorAll('.copy').forEach(function(b){b.addEventListener('click',function(){var t=b.dataset.copy;
    var ok=function(){b.textContent='Copied';setTimeout(function(){b.textContent='Copy'},1200)};
    if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(ok,function(){sel(b)})}else sel(b)})});
  function sel(b){var a=b.previousElementSibling;var r=document.createRange();r.selectNodeContents(a);var s=getSelection();s.removeAllRanges();s.addRange(r)}
})();
</script>`;
fs.writeFileSync(out, html);
console.log(`wrote ${out} (${total} applications)`);
