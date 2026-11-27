// Posting-text eligibility check, using real snippets from Nov 2026 postings.
import assert from 'node:assert/strict';
import { checkEligibility } from '../src/eligibility.mjs';
import { rate, makeAppliedMatcher } from '../src/difficulty.mjs';
const me = { gradYear: 2029, gradMonth: 5, classYear: 'Freshman' };
const blocked = s => !checkEligibility(s, me).ok;
let n = 0; const t = (name, fn) => { fn(); n++; };
t('grad windows that end before May 2029 block; ones that include it pass', () => {
  assert.ok(blocked('Bachelor’s in Computer Science with an expected graduation date between winter 2027 – summer 2028 (or equivalent experience).'));
  assert.ok(blocked('undergraduate (or graduate) student with an expected graduation date of December 2027 or Spring 2028 to join'));
  assert.ok(blocked('Current undergraduates with expected graduation dates in December 2027 - May 2028 who will be seeking full-time work'));
  assert.ok(blocked("Currently enrolled in a full-time Bachelor's or Master's degree-seeking program with an expected graduation date in Winter 2026/Spring 2027."));
  assert.ok(!blocked('Pursuing a degree in Computer Science or a related field, graduating 2027 to 2029.'));
});
t('class year, grad-only, PhD-only, senior-only form questions', () => {
  assert.ok(blocked('Must be a currently-enrolled sophomore, junior or senior at an undergraduate college or university'));
  assert.ok(blocked('Solidigm is seeking talented and motivated graduate students for our Software, Firmware & AI Engineering Internships.'));
  assert.ok(blocked('Only PhD students will be considered for this position.'));
  assert.ok(blocked('Are you a Senior? Will you be able to work full time starting in the fall?'));
  assert.ok(!blocked('Currently enrolled in an undergraduate program at an accredited university.'));
});
t('non-summer start blocks; interview timelines do not', () => {
  assert.ok(blocked('Work full-time, on-site for a minimum of 12 consecutive weeks beginning January, February, or March 2027.'));
  assert.ok(!blocked('Accepting applications online from now to mid-November 2026. Interviews starting in September 2026. Offers out by end of November 2026.'));
});
t('flexible standing (first-year or junior by credits) opens sophomore/junior/senior roles, not senior-only', () => {
  const flex = { gradYear: 2029, gradMonth: 5, classYear: 'Freshman', classYears: ['Freshman', 'Sophomore', 'Junior'] };
  assert.ok(checkEligibility('Must be a currently-enrolled sophomore, junior or senior at an undergraduate college', flex).ok);
  assert.ok(!checkEligibility('Are you a Senior? Will you be able to work full time starting in the fall?', flex).ok);
  assert.ok(!checkEligibility('Expected graduation date between winter 2027 – summer 2028.', flex).ok);
});
t('difficulty levels and loose applied-company matching', () => {
  assert.equal(rate({ company: 'Stripe', title: 'Software Engineer Intern' }).level, 4);
  assert.equal(rate({ company: 'Samsara', title: 'Software Engineering Intern' }).level, 3);
  assert.equal(rate({ company: 'Some Regional Utility', title: 'IT Intern' }).level, 1);
  assert.equal(rate({ company: 'tiny-ai', title: 'Software Engineer Intern', ats: 'ashby', locations: ['San Francisco'] }).level, 2);
  const m = makeAppliedMatcher(['SharkNinja', 'HP IQ', 'Red Wing Shoe']);
  assert.ok(m('sharkninjaoperatingllc') && m('hpiq') && m('Red Wing Shoe Company') && !m('Arcesium'));
});
t('off-cycle terms and early start dates are blocked; summer stays open', () => {
  const me = { gradYear: 2029, gradMonth: 5, classYear: 'Freshman', classYears: ['Freshman', 'Sophomore', 'Junior'] };
  assert.ok(!checkEligibility('We are looking for interns for Fall or Winter (September 2026 - December 2026).', me).ok);
  assert.ok(!checkEligibility('Spring 2027 co-op in Erie, PA.', me).ok);
  assert.ok(!checkEligibility('The internship is 12 weeks, starting no later than May 3, 2027.', me).ok);
  assert.ok(checkEligibility('Summer interns start by May 26. Fall 2026 co-op roles are posted separately.', me).ok);
  assert.ok(checkEligibility('This is a Summer 2027 internship for 12 weeks.', me).ok);
});
console.log(`eligibility tests: ${n} passed`);
