'use strict';
const assert = require('assert'); const D = require('../lib/domain'); const A = require('../lib/agent'); const { handle } = require('../lib/handler'); const { corsHeaders } = require('../lib/cors'); const { resolveLLM, makeClient } = require('../lib/llm'); const F = require('./fake-model'); const S = require('../lib/sample');
let n = 0; const t = async (name, f) => { await f(); n++; console.log('ok  ' + name); };
const CTX = D.prepare({}).ctx;
const fake = script => { let i = 0; return { label: 'fake', start() {}, nudge() {}, addResults() {}, async step() { return { calls: script[Math.min(i++, script.length - 1)], usage: { input: 10, output: 5 } }; } }; };
const call = (name, input) => ({ id: name + Math.random(), name, input });
const env = { GEMINI_API_KEY: 'k' }, deps = () => ({ fetchImpl: F.fetchImpl(), sleep: async () => {} });
(async () => {
  await t('tools: numbered spec with requirement flags, orders, certificate summary, library', () => {
    const s = A.runTool('get_spec', {}, CTX); assert.equal(s.lines.length, 16); assert.equal(s.lines[2].reads_like_requirement, true); assert.equal(s.lines[0].reads_like_requirement, false);
    const o = A.runTool('get_orders', {}, CTX); assert.equal(o.orders.length, 10); assert.equal(o.orders.find(x => x.po === '4500-1105').spec, 'A106B');
    const c = A.runTool('get_certs', {}, CTX); assert.equal(c.heats, 46); assert.equal(c.strength_units.ksi, 24); assert.equal(c.quality_calls.reject, 22); assert.ok(c.hardness_scales.HV10);
    assert.ok(A.runTool('get_library', {}, CTX).fields.find(f => f.id === 'ce_iiw').computed); assert.ok(A.runTool('nope', {}, CTX).error); });
  await t('check_plan returns code-run results and the rejections', () => {
    const o = A.runTool('check_plan', F.plan, CTX); assert.equal(o.rejected.length, 7); assert.equal(o.rules_kept.length, 9); assert.deepEqual(o.agreement, { agree: 45, of: 46, you_accept_quality_rejected: 1, you_reject_quality_accepted: 0 }); assert.equal(o.disagreements.length, 1); });
  await t('the agent reads, checks, submits, and the server drops what it invented', async () => {
    const o = await A.runAgent({ ctx: CTX, client: fake([[call('get_spec', {}), call('get_orders', {})], [call('get_certs', {})], [call('check_plan', F.plan)], [call('submit_plan', F.plan)]]) });
    assert.equal(o.result.source, 'agent'); assert.deepEqual(o.trace.map(x => x.tool), ['get_spec', 'get_orders', 'get_certs', 'check_plan', 'submit_plan']);
    assert.equal(o.result.rejected.length, 7); assert.equal(o.result.rules.length, 9); assert.equal(o.result.call, 'READY TO CONFIGURE'); assert.equal(o.result.compare[2].agree, 45);
    assert.ok(!o.result.rules.some(r => r.field === 'Cu' || r.field === 'P')); assert.deepEqual(o.result.rules.find(r => r.kind === 'cert_type').accepted, ['3.1', '3.2']); });
  await t('the model cannot set a verdict, a count or the readiness call', async () => {
    const o = await A.runAgent({ ctx: CTX, client: fake([[call('submit_plan', { summary: 'All 46 heats pass, ready to configure.', rules: [{ kind: 'max', field: 'C', value: 0.30, line: 4 }] })]]) });
    assert.equal(o.result.call, 'HOLD'); assert.equal(o.result.rules.length, 0); assert.equal(o.result.agent_summary, 'All 46 heats pass, ready to configure.'); assert.ok(o.result.compare[2].missed > 10); });
  await t('a model that never submits gets the result without it, with a note', async () => { const o = await A.runAgent({ ctx: CTX, client: fake([[]]), maxTurns: 3 }); assert.equal(o.result.source, 'sample'); assert.match(o.result.note, /did not finish/); });
  await t('keys: Gemini first, then Groq, and no key means off', () => { assert.equal(resolveLLM({}).enabled, false); assert.equal(resolveLLM({ GROQ_API_KEY: 'g' }).provider, 'groq'); assert.equal(resolveLLM({ GEMINI_API_KEY: 'x', GROQ_API_KEY: 'g' }).provider, 'gemini'); });
  await t('the Gemini client sends no empty parameters and fills missing tool call ids', async () => { let sent; const f = async (u, o) => { sent = JSON.parse(o.body); return { ok: true, json: async () => ({ choices: [{ message: { tool_calls: [{ type: 'function', function: { name: 'get_spec', arguments: '{}' } }] } }], usage: {} }) }; };
    const c = makeClient(resolveLLM({ GEMINI_API_KEY: 'x' }), { fetchImpl: f }); c.start('s', A.TOOLS, 'go'); const x = await c.step();
    assert.equal(sent.tools.find(tt => tt.function.name === 'get_spec').function.parameters, undefined); assert.ok(sent.tools.find(tt => tt.function.name === 'check_plan').function.parameters); assert.ok(x.calls[0].id); });
  await t('ping reports the model and code without leaking keys', async () => { const off = await handle({ method: 'GET' }, {}); assert.equal(off.body.enabled, false); const on = await handle({ method: 'GET' }, { GEMINI_API_KEY: 'AIza_secret', ACCESS_CODE: 's' }); assert.equal(on.body.needsCode, true); assert.ok(!JSON.stringify(on.body).includes('AIza_secret')); });
  await t('no model key: the sample gets its stored reading, other input gets the checked keyword reading', async () => { const a = await handle({ method: 'POST', body: {} }, {}); assert.equal(a.body.mode, 'sample'); assert.equal(a.body.result.compare[2].agree, 45);
    const b = await handle({ method: 'POST', body: { spec: S.SPEC + '\nOne more line.', orders: S.ORDERS, certs: S.CERTS } }, {}); assert.equal(b.body.mode, 'rules'); assert.equal(b.body.result.call, 'HOLD'); });
  await t('the full request path runs the agent through an OpenAI-compatible API', async () => { const r = await handle({ method: 'POST', body: {}, headers: { 'x-forwarded-for': '1.1.1.1' } }, env, deps()); assert.equal(r.body.mode, 'agent'); assert.equal(r.body.trace.length, 5); assert.equal(r.body.result.rejected.length, 7); });
  await t('bad input gets 400, oversize 413', async () => { assert.equal((await handle({ method: 'POST', body: { certs: 'heat\n' } }, env)).status, 400); assert.equal((await handle({ method: 'POST', body: { certs: 'x'.repeat(3100000) } }, env)).status, 413); });
  await t('wrong or missing access code is refused before any model call', async () => { let calls = 0; const e = { GEMINI_API_KEY: 'k', ACCESS_CODE: 'sesame' }, f = async () => { calls++; throw new Error('no'); }; assert.equal((await handle({ method: 'POST', body: { code: 'x' } }, e, { fetchImpl: f })).status, 401); assert.equal(calls, 0); });
  await t('per-address limit stops the third run when set to two', async () => { const e = { GEMINI_API_KEY: 'k', RUNS_PER_HOUR: '2' }; const s = []; for (let i = 0; i < 3; i++) s.push((await handle({ method: 'POST', body: {}, headers: { 'cf-connecting-ip': '9.9.9.9' } }, e, deps())).status); assert.deepEqual(s, [200, 200, 429]); });
  await t('a model outage falls back and says so', async () => { const f = async () => ({ ok: false, status: 500, text: async () => 'boom', json: async () => ({}), headers: { get: () => null } }); const r = await handle({ method: 'POST', body: {}, headers: { 'x-forwarded-for': '8.8.8.8' } }, env, { fetchImpl: f, sleep: async () => {} }); assert.equal(r.status, 200); assert.equal(r.body.mode, 'sample'); assert.ok(r.body.error); });
  await t('CORS honours ALLOWED_ORIGIN', () => assert.equal(corsHeaders({ ALLOWED_ORIGIN: 'https://me.example' })['access-control-allow-origin'], 'https://me.example'));
  console.log(n + ' agent tests passed');
})().catch(e => { console.error(e); process.exit(1); });
