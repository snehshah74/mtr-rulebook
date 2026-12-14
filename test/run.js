'use strict';
// Checks for the rule engine: parsing, units, computed fields, rounding, the citation checks, the comparison with
// quality's calls, boundary tests and the readiness call. No model needed.
const assert = require('assert'); const D = require('../lib/domain'); const S = require('../lib/sample'); const C = require('../lib/catalog');
let n = 0; const t = (name, f) => { f(); n++; console.log('ok  ' + name); };
const CTX = D.prepare({}).ctx; const R = D.base(CTX);
const withPlan = extra => D.build(CTX, Object.assign({}, S.READING, extra), 'agent');
const heat = (r, cert) => r.heats.find(h => h.cert === cert);
const cert = no => CTX.certs.find(c => c.cert_no === no);

t('parsing: quoted CSV, numbers as written, rounding to the limit\'s decimals', () => {
  assert.deepEqual(D.parseCSV('a,b\n"x, y","he said ""hi"""\n'), [['a', 'b'], ['x, y', 'he said "hi"']]);
  assert.deepEqual(D.numbersIn('shall not exceed 0.40 at -46 C').map(x => [x.value, x.dp]), [[0.4, 2], [-46, 0]]);
  assert.equal(D.round(0.4087, 2), 0.41); assert.equal(D.round(0.4049, 2), 0.40); assert.equal(D.round(455.07, 0), 455); });
t('the sample: 16 lines, 10 orders, 46 heats, all with a quality call and a known order', () => {
  assert.equal(CTX.lines.length, 16); assert.equal(Object.keys(CTX.orders).length, 10); assert.equal(CTX.certs.length, 46);
  assert.ok(CTX.certs.every(c => c.qa && c.order)); assert.equal(CTX.certs.filter(c => c.qa === 'reject').length, 22); });
t('printed specifications are read from many spellings', () => {
  assert.deepEqual(D.specsIn('A106 GR.B / 5L PSL2 X52'), ['A106B', 'X52PSL2']); assert.deepEqual(D.specsIn('A106B / X52N PSL2'), ['A106B', 'X52PSL2']);
  assert.deepEqual(D.specsIn('ASTM A106 Grade B'), ['A106B']); assert.deepEqual(D.specsIn('carbon steel'), []); });
t('ksi is converted to MPa, and ratios and carbon equivalents are computed in code', () => {
  const g = cert('GULF-2681'); assert.equal(g.unit, 'ksi'); assert.equal(Math.round(g.tensile), 455);
  const ce = D.metric(cert('GULF-2601'), 'ce_iiw'); assert.ok(ce > 0.415 && ce < 0.425, String(ce));
  assert.equal(D.round(D.metric(cert('NOR-2623'), 'yt'), 2), 0.92); });
t('the stored reading passes every check and covers every requirement line', () => {
  assert.equal(R.source, 'sample'); assert.deepEqual(R.rejected, []); assert.equal(R.rules.length, 9); assert.equal(R.call, 'READY TO CONFIGURE');
  assert.equal(R.lines.filter(l => l.status === 'not covered').length, 0); assert.equal(R.lines.find(l => l.line === 12).status, 'left out'); assert.equal(R.lines.find(l => l.line === 13).status, 'question'); });
t('the comparison: the printed spec misses 19 rejects, keywords reject 22 good heats, the rules agree on 45 of 46', () => {
  const [cl, kw, ag] = R.compare;
  assert.deepEqual([cl.rejects, cl.agree, cl.missed, cl.false_rejects], [3, 27, 19, 0]);
  assert.deepEqual([kw.rejects, kw.agree, kw.missed, kw.false_rejects], [44, 24, 0, 22]);
  assert.deepEqual([ag.rejects, ag.agree, ag.missed, ag.false_rejects], [21, 45, 1, 0]); });
t('the one disagreement is the heat whose order agreed the 0.020% phosphorus limit, and it becomes a question', () => {
  assert.equal(R.disagreements.length, 1); assert.equal(R.disagreements[0].cert, 'NOR-2691');
  assert.ok(R.questions.some(q => q.line === 13)); assert.ok(R.questions.some(q => /NOR-2691/.test(q.question))); });
t('sour and low temperature rules apply only to their orders', () => {
  assert.equal(heat(R, 'BRI-2673').verdict, 'accept');   // sulfur 0.012 on a sweet order
  assert.match(heat(R, 'CAL-2612').reasons.join(), /Sulfur 0.011% over 0.008% \(line 8\)/);
  assert.match(heat(R, 'NOR-2621').reasons.join(), /tested at 0 C, needs -46 C/); assert.equal(heat(R, 'GULF-2600').verdict, 'accept');
  assert.match(heat(R, 'BRI-2631').reasons.join(), /262 HV10 over 250/); assert.match(heat(R, 'CAL-2613').reasons.join(), /Hardness not reported/); });
t('a dual order certified to one spec is still checked to both; an A106-only order is not', () => {
  assert.equal(heat(R, 'BRI-2671').printed_verdict, 'accept'); assert.equal(heat(R, 'BRI-2671').verdict, 'reject'); assert.match(heat(R, 'BRI-2671').reasons.join(), /Sulfur 0.020% over 0.015%/);
  assert.deepEqual(heat(R, 'GULF-2640').specs, ['A106B']); assert.equal(heat(R, 'GULF-2640').verdict, 'accept'); });
t('the withdrawn copper limit is never applied by the checked rules', () => { ['GULF-2602', 'BRI-2633', 'CAL-2663', 'NOR-2692'].forEach(c => { assert.equal(heat(R, c).verdict, 'accept', c); assert.match(heat(R, c).keyword_reasons.join(), /Copper/); }); });
t('citation checks: a withdrawn, conditional, widened, unstated, unlisted or refused item is rejected', () => {
  const add = [{ kind: 'max', field: 'Cu', value: 0.20, line: 12 }, { kind: 'max', field: 'P', value: 0.020, line: 13 }, { kind: 'hardness', hrc: 22, applies: 'all', line: 7 }, { kind: 'max', field: 'ce_iiw', value: 0.43, line: 3 },
    { kind: 'approved_mills', mills: ['Kestrel Tube'], line: 11 }, { kind: 'cert_type', accepted: ['2.2'], line: 10 }, { kind: 'max', field: 'C', value: 0.40, line: 3 }, { kind: 'max', field: 'S', value: 0.008, applies: 'all', line: 8 },
    { kind: 'charpy', temp_c: -46, min_j: 27, applies: 'all', line: 9 }, { kind: 'charpy', temp_c: -46, min_j: 27, applies: 'low_temp', below_f: -30, line: 9 }, { kind: 'max', field: 'S', value: 0.008, applies: 'sour', line: 4 }, { kind: 'max', field: 'C', value: 0.22, line: 99 }];
  const x = withPlan({ rules: S.READING.rules.concat(add) }); assert.equal(x.rejected.length, add.length); assert.equal(x.rules.length, 9);
  assert.ok(x.rejected.some(r => /no longer applies/.test(r.why))); assert.ok(x.rejected.some(r => /Ask instead/.test(r.why))); assert.ok(x.rejected.some(r => /not about carbon/.test(r.why))); });
t('a line can only be left out when it says it no longer applies, and base specs must be named in their line', () => {
  const x = withPlan({ excluded: [{ line: 4, why: 'x' }, { line: 12, why: 'withdrawn' }], base_specs: [{ spec: 'A106B', line: 2 }, { spec: 'A53B', line: 2 }, { spec: 'X52PSL2', line: 3 }] });
  assert.equal(x.excluded.length, 1); assert.equal(x.base_specs.length, 1); assert.equal(x.rejected.length, 3); });
t('dropping a rule leaves its line uncovered and holds the setup', () => {
  const x = withPlan({ rules: S.READING.rules.filter(r => r.line !== 8) }); assert.equal(x.call, 'HOLD'); assert.match(x.blockers[0].text, /Line 8 /);
  assert.ok(x.compare[2].missed > R.compare[2].missed); });
t('boundary tests: code writes and runs them for a rule no sample trips', () => {
  const r4 = R.rules.find(r => r.field === 'nb_v_ti'); assert.equal(r4.tested.fails, 0); assert.equal(r4.tested.boundary, 2);
  const b = R.tests.filter(x => x.kind === 'boundary'); assert.deepEqual(b.map(x => x.expected), ['accept', 'reject']); assert.match(b[1].input, /0\.16%/);
  assert.equal(R.tests.length, 20); assert.ok(R.rules.every(r => r.tested.fails || r.tested.boundary)); });
t('a rule with no sample order to test on holds the setup', () => {
  const c = D.prepare({ spec: S.SPEC, orders: S.ORDERS.split('\n').filter(l => !/sour/.test(l)).join('\n'), certs: S.CERTS }).ctx;
  const r = D.build(c, S.READING, 'agent'); assert.equal(r.call, 'HOLD'); assert.ok(r.blockers.some(b => b.type === 'samples')); assert.ok(r.questions.some(q => /order list does not have/.test(q.question))); });
t('no model on other input: the keyword reading, with withdrawn, conditional and scoped lines dropped', () => {
  const c = D.prepare({ spec: S.SPEC + '\nOne more line.', orders: S.ORDERS, certs: S.CERTS }).ctx; const r = D.base(c);
  assert.equal(r.source, 'rules'); assert.ok(!r.rules.some(x => x.field === 'Cu' || x.field === 'P')); assert.equal(r.call, 'HOLD');
  assert.deepEqual(r.lines.filter(l => l.status === 'not covered').map(l => l.line), [7, 8, 9, 10, 13]); assert.equal(r.lines.find(l => l.line === 12).status, 'left out'); });
t('outputs: rulebook JSON, acceptance tests and heat calls carry every row', () => {
  const j = JSON.parse(D.rulebook(R)); assert.equal(j.rules.length, 9); assert.equal(j.left_out.length, 1);
  assert.equal(D.testsCSV(R).trim().split('\n').length, R.tests.length + 1); assert.equal(D.heatsCSV(R).trim().split('\n').length, 47); });
t('bad input is refused with a reason', () => { assert.ok(D.prepare({ certs: 'heat\n' }).error); assert.ok(D.prepare({ spec: ' ', certs: 'x,y\n1,2' }).error); assert.ok(!D.prepare({}).error); });
t('the library has unique ids and every base check names a known field', () => {
  assert.equal(new Set(C.SPECS.map(s => s.id)).size, C.SPECS.length);
  C.SPECS.forEach(s => s.checks.forEach(k => assert.ok(!k.field || C.FIELD[k.field], s.id + ' ' + k.field))); });
console.log(n + ' rule tests passed');
