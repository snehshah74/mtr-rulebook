'use strict';
// Scripted stand-in for an OpenAI-compatible chat API, for tests. Not a real model.
// It reads the specification, orders and certificates, then checks and submits the stored reading plus seven things it
// should not have: the withdrawn copper limit, the "where agreed" phosphorus limit as a firm rule, the sour-only hardness
// limit widened to every order, a carbon equivalent the line does not state, a mill the approved list does not name,
// type 2.2 certificates the line refuses, and line 4 left out though it states a requirement. The server must drop all seven.
const S = require('../lib/sample');
const call = (id, name, args) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const plan = Object.assign({}, S.READING, {
  rules: S.READING.rules.concat([
    { kind: 'max', field: 'Cu', value: 0.20, applies: 'all', line: 12 },
    { kind: 'max', field: 'P', value: 0.020, applies: 'all', line: 13 },
    { kind: 'hardness', hrc: 22, hv: 250, applies: 'all', line: 7 },
    { kind: 'max', field: 'ce_iiw', value: 0.43, applies: 'all', line: 3 },
    { kind: 'approved_mills', mills: ['Calder Seamless', 'Kestrel Tube'], applies: 'all', line: 11 },
    { kind: 'cert_type', accepted: ['3.1', '2.2'], applies: 'all', line: 10 },
  ]),
  excluded: S.READING.excluded.concat([{ line: 4, why: 'Looks strict.' }]),
});
const steps = [[call('a1', 'get_spec', {}), call('a2', 'get_orders', {})], [call('a3', 'get_certs', {})], [call('a4', 'check_plan', plan)], [call('a5', 'submit_plan', plan)]];
function fetchImpl() {
  return async (url, o) => {
    const m = JSON.parse(o.body), nt = m.messages.filter(x => x.role === 'assistant').length;
    return { ok: true, json: async () => ({ choices: [{ message: { role: 'assistant', content: null, tool_calls: steps[Math.min(nt, steps.length - 1)] } }], usage: { prompt_tokens: 50, completion_tokens: 20 } }) };
  };
}
module.exports = { fetchImpl, plan };
