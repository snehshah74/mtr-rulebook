'use strict';
// The agent reads a buyer's purchase specification and proposes the acceptance rules it states: which base
// specifications apply, each extra limit, which orders it covers, what to leave out and what to ask. It runs check_plan
// (code checks every sample heat and compares with the quality team's past calls), fixes what was rejected, then
// submits. The server rebuilds the result from the submission through validate(), so a limit, scope, mill or line the
// specification does not state never reaches a verdict.
const { makeClient } = require('./llm'); const D = require('./domain'); const C = require('./catalog');

const RULE = { type: 'object', properties: {
  kind: { type: 'string', enum: C.KINDS }, field: { type: 'string', enum: C.FIELDS.map(f => f.id), description: 'For max and min' },
  value: { type: 'number', description: 'For max and min, exactly as written in the line' },
  hrc: { type: 'number' }, hv: { type: 'number' }, temp_c: { type: 'number' }, temp_f: { type: 'number' }, min_j: { type: 'number' },
  accepted: { type: 'array', items: { type: 'string' }, description: 'Certificate types such as 3.1' }, mills: { type: 'array', items: { type: 'string' } },
  applies: { type: 'string', enum: C.APPLIES, description: 'all, sour (orders marked sour service), or low_temp (orders designed below below_f)' },
  below_f: { type: 'number', description: 'For low_temp: the design temperature in F that the line names' },
  line: { type: 'integer', description: 'The specification line that states this rule' } }, required: ['kind', 'line'] };
const PLAN = {
  base_specs: { type: 'array', items: { type: 'object', properties: { spec: { type: 'string', enum: C.SPECS.map(s => s.id) }, line: { type: 'integer' } }, required: ['spec', 'line'] } },
  rules: { type: 'array', items: RULE },
  excluded: { type: 'array', items: { type: 'object', properties: { line: { type: 'integer' }, why: { type: 'string' } }, required: ['line', 'why'] }, description: 'Lines that read like a requirement but no longer apply' },
};
const TOOLS = [
  { name: 'get_spec', description: 'The purchase specification, one numbered line each, with a flag on lines that read like a requirement. Every rule must cite one.', input_schema: { type: 'object', properties: {} } },
  { name: 'get_orders', description: 'The purchase orders: service (sweet or sour), design minimum temperature in F, and the specification ordered (dual means the default).', input_schema: { type: 'object', properties: {} } },
  { name: 'get_certs', description: 'A summary of the sample mill certificates: mills, specifications printed, certificate types, strength units, which tests are reported, and the quality team\'s past calls.', input_schema: { type: 'object', properties: {} } },
  { name: 'get_library', description: 'Base specifications you can name, the fields a rule can limit (including computed ones such as ce_iiw, yt and nb_v_ti), and the rule kinds.', input_schema: { type: 'object', properties: {} } },
  { name: 'check_plan', description: 'Runs every sample heat through your draft. Returns the readiness call and blockers, how often it agrees with the quality team, the heats where it disagrees, what was rejected and why, and lines nothing covers yet.', input_schema: { type: 'object', properties: PLAN } },
  { name: 'submit_plan', description: 'Submit once, at the end. Same fields as check_plan plus "questions" for the quality manager, "assumptions" (cite a line when one applies) and a one-sentence "summary".', input_schema: { type: 'object', properties: Object.assign({}, PLAN, {
    questions: { type: 'array', items: { type: 'object', properties: { question: { type: 'string' }, line: { type: 'integer' } }, required: ['question'] } },
    assumptions: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, line: { type: 'integer' } }, required: ['text'] } },
    summary: { type: 'string' } }) } },
];

const SYSTEM = `You help a forward-deployed engineer set up mill certificate review for a new customer. You get the customer's purchase specification, their purchase orders, and sample mill certificates with the quality team's past accept or reject call on each.

Your job is to turn the specification into acceptance rules:
- base_specs: the specifications every heat is bought to, from the line that says so.
- rules: each extra limit the specification states, with the number exactly as written and the line it comes from. Use computed fields where the line names them (ce_iiw for carbon equivalent, yt for yield to tensile ratio, nb_v_ti for niobium plus vanadium plus titanium).
- applies: "sour" when the line limits a rule to sour service orders, "low_temp" with below_f when it limits it to orders designed below a temperature, otherwise "all".
- excluded: lines that read like a limit but say it was withdrawn or no longer applies, with why.
- questions: one plain sentence each for the quality manager, for anything that depends on an agreement or a record you cannot see, is ambiguous, or that a disagreement with the quality team's calls shows.
- assumptions: readings you chose where a line could be taken two ways.

Rules:
- Never add a limit, number, mill, scope or line the specification does not state. A limit that applies only "where agreed" is a question, not a rule.
- Code computes every value, unit conversion, rounding and verdict. Never state or change them yourself.
- Do not add rules to match the quality team's calls; a disagreement you cannot tie to a line becomes a question.
- Call check_plan before you submit, fix anything rejected, and look at uncovered lines. Finish by calling submit_plan once.
- Plain language, no exclamation marks.`;

function runTool(name, input, ctx) {
  input = input || {};
  if (name === 'get_spec') return { lines: ctx.lines.map(l => ({ line: l.line, text: l.text, reads_like_requirement: D.REQ.test(l.text) })) };
  if (name === 'get_orders') return { orders: Object.values(ctx.orders).map(o => ({ po: o.po, service: o.service, design_min_temp_f: o.temp_f, spec: o.spec_raw || 'dual' })) };
  if (name === 'get_library') return { base_specs: C.SPECS.map(s => ({ id: s.id, name: s.name })), fields: C.FIELDS.map(f => ({ id: f.id, label: f.label, unit: f.unit || null, computed: !!f.calc })), kinds: {
    max: 'field and value', min: 'field and value', hardness: 'hrc and/or hv', charpy: 'temp_c (or temp_f) and min_j', cert_type: 'accepted, e.g. ["3.1"]', approved_mills: 'mills, names as written' } };
  if (name === 'get_certs') {
    const cs = ctx.certs, count = f => { const m = {}; cs.forEach(c => { const k = f(c) || '(blank)'; m[k] = (m[k] || 0) + 1; }); return m; };
    return { heats: cs.length, mills: count(c => c.mill), printed_specs: count(c => c.specs_raw), cert_types: count(c => c.cert_type), strength_units: count(c => c.unit),
      hardness_reported: cs.filter(c => c.hardness != null).length, hardness_scales: count(c => c.hardness != null ? c.scale : ''), charpy_reported: cs.filter(c => c.cvn_temp != null).length,
      charpy_temps_c: count(c => c.cvn_temp != null ? String(c.cvn_temp) : ''), quality_calls: count(c => c.qa), orders_missing: cs.filter(c => !c.order).length };
  }
  if (name === 'check_plan') {
    const o = D.build(ctx, input, 'check'), ag = o.compare[2];
    return { call: o.call, blockers: o.blockers.map(b => b.text), rules_kept: o.rules.map(r => r.id + ' ' + r.label + ' (' + r.applies_label + ', line ' + r.line + ')'),
      agreement: { agree: ag.agree, of: ag.with_qa, you_accept_quality_rejected: ag.missed, you_reject_quality_accepted: ag.false_rejects },
      disagreements: o.disagreements.slice(0, 12).map(d => d.cert + ' (order ' + d.po + '): quality ' + d.qa + 's, rules ' + d.rules + (d.reasons.length ? ' because ' + d.reasons.join('; ') : '')),
      rejected: o.rejected, uncovered_lines: o.lines.filter(l => l.status === 'not covered').map(l => l.line), tests: o.tests.length };
  }
  return { error: 'Unknown tool.' };
}
const describe = (n, i, o) => o && o.error ? n + ': ' + o.error
  : n === 'get_spec' ? 'Read ' + o.lines.length + ' specification lines'
  : n === 'get_orders' ? 'Read ' + o.orders.length + ' orders'
  : n === 'get_certs' ? 'Looked over ' + o.heats + ' sample certificates'
  : n === 'get_library' ? 'Read the specification library'
  : n === 'check_plan' ? 'Checked a draft: ' + o.call + ', ' + o.rules_kept.length + ' rules kept, ' + o.rejected.length + ' rejected, agrees with quality on ' + o.agreement.agree + ' of ' + o.agreement.of : n;

async function runAgent(o) {
  const ctx = o.ctx, client = o.client || makeClient(o.llm, { fetchImpl: o.fetchImpl, sleep: o.sleep }), maxTurns = o.maxTurns || 12;
  client.start(SYSTEM, TOOLS, 'New customer: ' + ctx.lines.length + ' specification lines, ' + Object.keys(ctx.orders).length + ' orders, ' + ctx.certs.length + ' sample certificates.\n\nRead the specification, the orders and the certificate summary, check your rules, then submit them.');
  const trace = [], usage = { input: 0, output: 0 }; let sub = null;
  for (let t = 0; t < maxTurns && !sub; t++) {
    if (t === maxTurns - 2) client.nudge('You are almost out of turns. Call submit_plan now with your best plan.');
    const x = await client.step(); usage.input += x.usage.input; usage.output += x.usage.output;
    if (!x.calls.length) { client.nudge('Call a tool. When you are done, call submit_plan.'); continue; }
    const results = [];
    for (const c of x.calls) {
      if (c.name === 'submit_plan') { sub = c.input || {}; trace.push({ tool: 'submit_plan', note: 'Rules submitted' }); results.push({ id: c.id, content: 'Received.' }); continue; }
      const out = runTool(c.name, c.input || {}, ctx); trace.push({ tool: c.name, note: describe(c.name, c.input || {}, out) }); results.push({ id: c.id, content: JSON.stringify(out).slice(0, 14000) });
    }
    client.addResults(results);
  }
  if (!sub) { const b = D.base(ctx); b.note = 'The agent did not finish, so this is the result without it.'; return { result: b, trace, usage }; }
  return { result: D.build(ctx, sub, 'agent'), trace, usage, model: client.label };
}
module.exports = { TOOLS, SYSTEM, runTool, runAgent };
