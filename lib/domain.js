'use strict';
// Everything numeric happens here, in code: unit conversion, carbon equivalents, ratios, rounding, every check on every
// heat, the agreement with the quality team's past calls, the boundary tests and the readiness call. The model only
// proposes which rules a purchase specification states; validate() keeps a rule only when its cited line says so.
const C = require('./catalog'); const S = require('./sample');

function parseCSV(text) {
  const rows = []; let row = [], f = '', q = false; const s = String(text || '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; } else f += c;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim() !== ''));
}
const num = v => { const s = String(v == null ? '' : v).replace(/[%,\s]/g, ''); if (s === '' || !/^-?\d*\.?\d+$/.test(s)) return null; return +s; };
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9.]+/g, ' ').trim();
const decs = v => { const s = String(v); const i = s.indexOf('.'); return i < 0 ? 0 : s.length - i - 1; };
// Numbers written in a line, with the decimals as written (0.40 keeps two).
const numbersIn = t => (String(t).match(/-?\d+(?:\.\d+)?/g) || []).map(x => ({ value: +x, dp: decs(x), raw: x }));
const findNum = (t, v) => numbersIn(t).find(n => Math.abs(n.value - v) < 1e-9);
const round = (v, dp) => Math.round(v * Math.pow(10, dp) + 1e-9) / Math.pow(10, dp);
const uniq = a => [...new Set(a)];
// One line per failure; where a buyer rule and a base check fail the same way, keep the buyer's line number.
const why = fails => { const m = new Map(); fails.forEach(f => { const ln = f.source === 'buyer' && f.line ? f.line : null; if (!m.has(f.reason) || ln) m.set(f.reason, ln || m.get(f.reason) || null); }); return [...m].map(([r, l]) => r + (l ? ' (line ' + l + ')' : '')); };
const fmt = (v, dp) => v == null ? 'n/a' : (+v).toFixed(dp);

const ELEMENTS = ['C', 'Mn', 'P', 'S', 'Si', 'Cu', 'Ni', 'Cr', 'Mo', 'V', 'Nb', 'Ti'];
const ALIAS = { cert: 'cert_no', certificate: 'cert_no', 'cert no': 'cert_no', 'certificate no': 'cert_no', 'heat no': 'heat', 'heat number': 'heat', spec: 'specs', specification: 'specs', specifications: 'specs',
  'certificate type': 'cert_type', type: 'cert_type', ys: 'yield', 'yield strength': 'yield', uts: 'tensile', 'tensile strength': 'tensile', unit: 'strength_unit', units: 'strength_unit',
  scale: 'hardness_scale', 'cvn temp': 'cvn_temp_c', 'cvn temp c': 'cvn_temp_c', cvn: 'cvn_avg_j', 'cvn avg': 'cvn_avg_j', 'charpy avg j': 'cvn_avg_j', qa: 'qa_disposition', disposition: 'qa_disposition', 'qa disposition': 'qa_disposition' };
function colKey(h) {
  const raw = String(h).trim(); const el = ELEMENTS.find(e => e.toLowerCase() === raw.toLowerCase()); if (el) return el;
  const n = norm(raw).replace(/\./g, ''); return ALIAS[n] || n.replace(/ /g, '_');
}
const specsIn = text => { const t = ' ' + norm(text) + ' '; return C.SPECS.filter(s => s.aliases.some(a => t.includes(' ' + norm(a) + ' '))).map(s => s.id); };

function prepare(body) {
  body = body || {};
  const has = k => body[k] != null && String(body[k]).trim() !== '';
  const own = has('certs') || has('spec') || has('orders');
  const specText = has('spec') ? body.spec : own ? '' : S.SPEC, ordersText = has('orders') ? body.orders : own ? '' : S.ORDERS, certsText = has('certs') ? body.certs : own ? '' : S.CERTS;
  const isSample = String(specText).trim() === S.SPEC.trim() && String(ordersText).trim() === S.ORDERS.trim() && String(certsText).trim() === S.CERTS.trim();
  const lines = String(specText).split(/\r?\n/).map(t => t.trim().replace(/^\d{1,2}[.)]\s+/, '')).filter(Boolean).slice(0, 120).map((text, i) => ({ line: i + 1, text: text.slice(0, 500) }));
  if (!lines.length) return { error: 'Paste the purchase specification, one requirement per line.' };
  const og = parseCSV(ordersText), oh = (og[0] || []).map(colKey), orders = {};
  og.slice(1).forEach(r => { const o = Object.fromEntries(oh.map((k, i) => [k, String(r[i] == null ? '' : r[i]).trim()])); if (!o.po) return;
    const spRaw = o.specs || o.spec || '', sp = norm(spRaw); orders[o.po] = { po: o.po, project: o.project || '', sour: /sour/i.test(o.service || ''), service: o.service || '', temp_f: num(o.design_min_temp_f != null ? o.design_min_temp_f : o.design_min_temp), spec: !sp || /dual|default|both/.test(sp) ? null : (specsIn(spRaw)[0] || null), spec_raw: spRaw }; });
  const cg = parseCSV(certsText); if (cg.length < 2) return { error: 'The certificates need a header row and at least one heat.' };
  if (cg.length > 5001) return { error: 'Send up to 5,000 heats at a time.' };
  const ch = cg[0].map(colKey);
  if (!ch.includes('heat') && !ch.includes('cert_no')) return { error: 'The certificate table needs a heat or cert_no column.' };
  const certs = cg.slice(1).map((r, i) => {
    const g = Object.fromEntries(ch.map((k, j) => [k, String(r[j] == null ? '' : r[j]).trim()]));
    let unit = /ksi/i.test(g.strength_unit) ? 'ksi' : /psi/i.test(g.strength_unit) ? 'psi' : /mpa/i.test(g.strength_unit) ? 'MPa' : '';
    const ys = num(g.yield), ts = num(g.tensile); if (!unit && ts != null) unit = ts < 250 ? 'ksi' : ts > 10000 ? 'psi' : 'MPa';
    const mpa = v => v == null ? null : unit === 'ksi' ? v * C.KSI : unit === 'psi' ? v * C.KSI / 1000 : v;
    const qa = /rej|fail|hold|nc/i.test(g.qa_disposition) ? 'reject' : /acc|pass|ok|release/i.test(g.qa_disposition) ? 'accept' : null;
    const ct = (String(g.cert_type || '').match(/\d\.\d/) || [''])[0];
    return { i, cert_no: g.cert_no || ('row ' + (i + 2)), mill: g.mill || '', po: g.po || '', heat: g.heat || '', specs_raw: g.specs || '', claimed: specsIn(g.specs), cert_type: ct, cert_type_raw: g.cert_type || '',
      chem: Object.fromEntries(ELEMENTS.map(e => [e, num(g[e])])), yield: mpa(ys), tensile: mpa(ts), unit, yield_raw: ys, tensile_raw: ts,
      hardness: num(g.hardness), scale: String(g.hardness_scale || (num(g.hardness) != null ? 'HRC' : '')).toUpperCase().replace(/\s/g, ''), cvn_temp: num(g.cvn_temp_c), cvn_j: num(g.cvn_avg_j), qa, order: orders[g.po] || null };
  });
  return { ctx: { lines, orders, certs, isSample } };
}

// A value for a field on one heat, in MPa and weight percent. Overrides let a boundary test set any field.
function metric(c, f, ov) {
  if (ov && ov[f] != null) return ov[f];
  const e = k => (ov && ov[k] != null) ? ov[k] : c.chem[k];
  const all = ks => ks.every(k => e(k) != null);
  if (ELEMENTS.includes(f)) return e(f);
  if (f === 'yield') return c.yield; if (f === 'tensile') return c.tensile;
  if (f === 'yt') return c.yield != null && c.tensile ? c.yield / c.tensile : null;
  if (f === 'ce_iiw') return all(['C', 'Mn', 'Cr', 'Mo', 'V', 'Ni', 'Cu']) ? e('C') + e('Mn') / 6 + (e('Cr') + e('Mo') + e('V')) / 5 + (e('Ni') + e('Cu')) / 15 : null;
  if (f === 'pcm') return all(['C', 'Si', 'Mn', 'Cu', 'Ni', 'Cr', 'Mo', 'V']) ? e('C') + e('Si') / 30 + e('Mn') / 20 + e('Cu') / 20 + e('Ni') / 60 + e('Cr') / 20 + e('Mo') / 15 + e('V') / 10 : null;
  if (f === 'nb_v_ti') return all(['Nb', 'V', 'Ti']) ? e('Nb') + e('V') + e('Ti') : null;
  if (f === 'cr_cu_mo_ni_v') return all(['Cr', 'Cu', 'Mo', 'Ni', 'V']) ? e('Cr') + e('Cu') + e('Mo') + e('Ni') + e('V') : null;
  return null;
}
const dpFor = (f, v) => (f === 'yield' || f === 'tensile') ? 0 : Math.max(2, decs(v));
const lab = f => (C.FIELD[f] || { label: f }).label;
const unitOf = f => { const u = (C.FIELD[f] || {}).unit; return u === '%' ? '%' : u ? ' ' + u : ''; };

// One check of one heat. Returns { ok, missing, value text, reason }.
function runCheck(k, c, ov) {
  const o = ov || {};
  if (k.kind === 'max' || k.kind === 'min') {
    const v = metric(c, k.field, o); const dp = k.dp != null ? k.dp : dpFor(k.field, k.value);
    if (v == null) return { ok: false, missing: true, reason: lab(k.field) + ' not reported' };
    const rv = round(v, dp), ok = k.kind === 'max' ? rv <= k.value : rv >= k.value;
    return { ok, value: fmt(rv, dp), reason: ok ? '' : lab(k.field) + ' ' + fmt(rv, dp) + unitOf(k.field) + (k.kind === 'max' ? ' over ' : ' under ') + fmt(k.value, dp) + unitOf(k.field) };
  }
  if (k.kind === 'ce') { const low = (metric(c, 'C', o) || 0) <= 0.12; return runCheck({ kind: 'max', field: low ? 'pcm' : 'ce_iiw', value: low ? k.pcm : k.ce, dp: 2 }, c, o); }
  if (k.kind === 'hardness') {
    const h = o.hardness != null ? o.hardness : c.hardness, sc = o.scale || c.scale;
    if (h == null) return { ok: false, missing: true, reason: 'Hardness not reported' };
    const lim = /^HRC/.test(sc) ? k.hrc : /^HV/.test(sc) ? k.hv : null;
    if (lim == null) return { ok: false, missing: true, reason: 'Hardness reported in ' + (sc || 'an unknown scale') + ', which the rule does not give a limit for' };
    return { ok: h <= lim, value: h + ' ' + sc, reason: h <= lim ? '' : 'Hardness ' + h + ' ' + sc + ' over ' + lim };
  }
  if (k.kind === 'charpy') {
    const t = o.cvn_temp != null ? o.cvn_temp : c.cvn_temp, j = o.cvn_j != null ? o.cvn_j : c.cvn_j;
    if (t == null || j == null) return { ok: false, missing: true, reason: 'No Charpy result' };
    if (t > k.temp_c) return { ok: false, value: j + ' J at ' + t + ' C', reason: 'Charpy tested at ' + t + ' C, needs ' + k.temp_c + ' C or colder' };
    return { ok: j >= k.min_j, value: j + ' J at ' + t + ' C', reason: j >= k.min_j ? '' : 'Charpy average ' + j + ' J under ' + k.min_j + ' J' };
  }
  if (k.kind === 'cert_type') { const t = o.cert_type || c.cert_type; return { ok: k.accepted.includes(t), value: t || 'none', reason: k.accepted.includes(t) ? '' : 'Certificate type ' + (t || 'not stated') + ' not accepted' }; }
  if (k.kind === 'approved_mills') { const m = norm(o.mill || c.mill); const ok = k.mills.some(x => norm(x) === m); return { ok, value: o.mill || c.mill, reason: ok ? '' : (o.mill || c.mill || 'The mill') + ' is not on the approved list' }; }
  return { ok: false, missing: true, reason: 'Unknown check' };
}

function baseChecks(specId) {
  const s = C.SPEC[specId]; return s.checks.map(k => Object.assign({}, k, { id: s.id + ' ' + (k.kind === 'ce' ? 'CE' : k.kind === 'charpy' ? 'Charpy' : k.field + ' ' + k.kind), source: 'base', spec: s.id, label: s.name + ': ' + checkLabel(k) }));
}
function checkLabel(k) {
  if (k.kind === 'max' || k.kind === 'min') return lab(k.field) + (k.kind === 'max' ? ' at most ' : ' at least ') + fmt(k.value, k.dp != null ? k.dp : dpFor(k.field, k.value)) + unitOf(k.field);
  if (k.kind === 'ce') return 'CE(IIW) at most ' + k.ce.toFixed(2) + ', or Pcm at most ' + k.pcm.toFixed(2) + ' at 0.12% carbon or less';
  if (k.kind === 'hardness') return 'Hardness at most ' + [k.hrc != null ? k.hrc + ' HRC' : '', k.hv != null ? k.hv + ' HV10' : ''].filter(Boolean).join(' / ');
  if (k.kind === 'charpy') return 'Charpy average at least ' + k.min_j + ' J at ' + k.temp_c + ' C or colder';
  if (k.kind === 'cert_type') return 'Certificate type ' + k.accepted.join(' or ');
  if (k.kind === 'approved_mills') return 'Mill on the approved list (' + k.mills.length + ')';
  return k.kind;
}
const appliesLabel = r => r.applies === 'sour' ? 'sour service orders' : r.applies === 'low_temp' ? 'orders designed below ' + r.below_f + ' F' : 'every order';
function applies(r, c) { if (r.applies === 'sour') return !!(c.order && c.order.sour); if (r.applies === 'low_temp') return !!(c.order && c.order.temp_f != null && c.order.temp_f < r.below_f); return true; }

// Checks one heat against a rule set. set.base: 'claimed' (the specs printed on the certificate) or a list of spec ids.
function evaluate(c, set, ov) {
  const specs = set.base === 'claimed' ? c.claimed : (c.order && c.order.spec ? [c.order.spec] : set.base);
  const checks = specs.flatMap(baseChecks).concat(set.rules.filter(r => applies(r, c)));
  const res = checks.map(k => Object.assign({ id: k.id, source: k.source || 'buyer', line: k.line }, runCheck(k, c, ov)));
  const fails = res.filter(x => !x.ok);
  return { verdict: fails.length ? 'reject' : 'accept', fails, specs, checked: res.length };
}

// ---- Reading the specification ----
const NEG = /withdrawn|no longer appl|do(?:es)? not apply|no additional requirement|not required/i;
const TENT = /where agreed|if agreed|by agreement|when agreed|may be applied|at the buyer's option/i;
const SOUR = /\bsour\b/i, COLD = /design minimum temperature|minimum design temperature|below\s+-?\d+\s*°?\s*F\b/i;
const REQ = /\b(shall|must|maximum|minimum|max|min|not exceed|required|only|not accepted)\b/i;
const WORDS = { C: /\bcarbon\b(?!\s+equivalent)/i, Mn: /manganese/i, P: /phosphorus/i, S: /sulfur|sulphur/i, Si: /silicon/i, Cu: /copper/i, Ni: /nickel/i, Cr: /chromium/i, Mo: /molybdenum/i, V: /vanadium/i, Nb: /niobium|columbium/i, Ti: /titanium/i,
  yield: /yield/i, tensile: /tensile/i, ce_iiw: /CE\s*\(?IIW|carbon equivalent/i, pcm: /pcm/i, yt: /yield\s*(to|\/)\s*tensile|Y\s*\/\s*T/i, nb_v_ti: /(niobium|nb).*(vanadium|\bv\b).*(titanium|ti)/i, cr_cu_mo_ni_v: /chromium.*copper.*molybdenum/i };

function validate(ctx, plan) {
  plan = plan || {}; const rej = [], rules = [], base = [], excluded = [], questions = [], assumptions = [];
  const L = n => ctx.lines.find(l => l.line === +n);
  (plan.base_specs || []).forEach(b => {
    const l = L(b.line), s = C.SPEC[b.spec];
    if (!s) return rej.push({ what: 'Base specification ' + b.spec, why: 'Not in the specification library.' });
    if (!l) return rej.push({ what: s.name, why: 'Cites no line of the specification.' });
    if (!specsIn(l.text).includes(s.id)) return rej.push({ what: s.name, why: 'Line ' + l.line + ' does not name it.' });
    if (!base.find(x => x.spec === s.id)) base.push({ spec: s.id, name: s.name, line: l.line });
  });
  (plan.rules || []).forEach(p => {
    const l = L(p.line), r = Object.assign({}, p, { applies: p.applies || 'all' }); const what = checkLabelSafe(r);
    const no = why => rej.push({ what, why, line: l ? l.line : null });
    if (!l) return no('Cites no line of the specification.');
    if (!C.KINDS.includes(r.kind)) return no('Unknown rule kind.');
    if (!C.APPLIES.includes(r.applies)) return no('Unknown scope ' + r.applies + '.');
    if (NEG.test(l.text)) return no('Line ' + l.line + ' says this no longer applies.');
    if (TENT.test(l.text)) return no('Line ' + l.line + ' makes this depend on an agreement the orders do not show. Ask instead.');
    if (SOUR.test(l.text) && r.applies !== 'sour') return no('Line ' + l.line + ' limits this to sour service orders.');
    if (r.applies === 'sour' && !SOUR.test(l.text)) return no('Line ' + l.line + ' does not limit this to sour service.');
    if (COLD.test(l.text) && r.applies !== 'low_temp') return no('Line ' + l.line + ' limits this to low temperature orders.');
    if (r.applies === 'low_temp') { if (r.below_f == null || !findNum(l.text, +r.below_f) || !COLD.test(l.text)) return no('Line ' + l.line + ' does not give that design temperature.'); r.below_f = +r.below_f; }
    if (r.kind === 'max' || r.kind === 'min') {
      if (!C.FIELD[r.field]) return no('Unknown field ' + r.field + '.');
      if (!WORDS[r.field] || !WORDS[r.field].test(l.text)) return no('Line ' + l.line + ' is not about ' + lab(r.field).toLowerCase() + '.');
      const n = findNum(l.text, +r.value); if (!n) return no('Line ' + l.line + ' does not state ' + r.value + '.');
      r.value = +r.value; r.dp = Math.max(n.dp, (r.field === 'yield' || r.field === 'tensile') ? 0 : 2);
    } else if (r.kind === 'hardness') {
      if (!/hardness/i.test(l.text)) return no('Line ' + l.line + ' is not about hardness.');
      if (r.hrc == null && r.hv == null) return no('No hardness limit given.');
      if ((r.hrc != null && !findNum(l.text, +r.hrc)) || (r.hv != null && !findNum(l.text, +r.hv))) return no('Line ' + l.line + ' does not state that hardness limit.');
      r.hrc = r.hrc != null ? +r.hrc : null; r.hv = r.hv != null ? +r.hv : null;
    } else if (r.kind === 'charpy') {
      if (!/charpy|impact/i.test(l.text)) return no('Line ' + l.line + ' is not about impact testing.');
      if (r.temp_c == null && r.temp_f != null) r.temp_c = Math.round((r.temp_f - 32) * 5 / 9);
      const tOk = (r.temp_c != null && findNum(l.text, +r.temp_c)) || (r.temp_f != null && findNum(l.text, +r.temp_f));
      if (!tOk) return no('Line ' + l.line + ' does not state that test temperature.');
      if (r.min_j == null || !findNum(l.text, +r.min_j)) return no('Line ' + l.line + ' does not state that energy.');
      r.temp_c = +r.temp_c; r.min_j = +r.min_j;
    } else if (r.kind === 'cert_type') {
      const acc = (r.accepted || []).map(String).filter(x => /^\d\.\d$/.test(x));
      if (!acc.length) return no('No certificate types given.');
      const bad = acc.filter(x => !findNum(l.text, +x) || new RegExp(x.replace('.', '\\.') + '[^.]*\\bnot accepted').test(l.text) || new RegExp(x.replace('.', '\\.') + '[^.]*\\b(?:are|is) rejected').test(l.text));
      if (bad.length) return no('Line ' + l.line + ' does not accept type ' + bad.join(', ') + '.');
      r.accepted = acc;
    } else if (r.kind === 'approved_mills') {
      if (!/approved|only from|accepted only/i.test(l.text)) return no('Line ' + l.line + ' is not an approved mill list.');
      const ms = (r.mills || []).map(String).filter(Boolean), miss = ms.filter(m => !norm(l.text).includes(norm(m)));
      if (!ms.length) return no('No mills given.'); if (miss.length) return no('Line ' + l.line + ' does not list ' + miss.join(', ') + '.');
      r.mills = ms;
    }
    r.line = l.line; r.source = 'buyer'; r.id = 'R' + (rules.length + 1); r.label = checkLabel(r); r.applies_label = appliesLabel(r);
    ['raw', 'why'].forEach(k => delete r[k]); rules.push(r);
  });
  (plan.excluded || []).forEach(x => { const l = L(x.line); if (!l) return rej.push({ what: 'Leaving out a line', why: 'Cites no line.' });
    if (!NEG.test(l.text)) return rej.push({ what: 'Leaving out line ' + l.line, why: 'The line states a requirement. Encode it or ask about it.', line: l.line });
    excluded.push({ line: l.line, why: String(x.why || '').slice(0, 300) }); });
  (plan.questions || []).forEach(q => { const t = String(q.question || q.text || '').trim(); if (!t) return; const l = q.line != null ? L(q.line) : null; if (q.line != null && !l) return rej.push({ what: 'Question', why: 'Cites a line that does not exist.' }); questions.push({ question: t.slice(0, 400), line: l ? l.line : null, from: 'agent' }); });
  (plan.assumptions || []).forEach(a => { const t = String(typeof a === 'string' ? a : a.text || '').trim(); if (t) assumptions.push(t.slice(0, 300)); });
  return { base, rules, excluded, questions, assumptions, rejected: rej, summary: plan.summary ? String(plan.summary).slice(0, 400) : '' };
}
function checkLabelSafe(r) { try { return checkLabel(r); } catch (e) { return String(r.kind); } }

// A keyword reader: a field name and the first number after it on each line, applied to every order. This is what a
// plain rules engine gets from the text, and the page shows it against the agent's reading.
function readKeyword(ctx) {
  const base = [], rules = [];
  ctx.lines.forEach(l => {
    const t = l.text; specsIn(t).forEach(s => base.push({ spec: s, line: l.line }));
    if (/charpy|impact/i.test(t)) { const tc = t.match(/(-?\d+)\s*°?\s*C\b/), j = t.match(/(\d+)\s*J\b/); if (tc && j) rules.push({ kind: 'charpy', temp_c: +tc[1], min_j: +j[1], applies: 'all', line: l.line }); return; }
    if (/hardness/i.test(t)) { const hr = t.match(/(\d+)\s*HRC/i), hv = t.match(/(\d+)\s*HV/i); if (hr || hv) rules.push({ kind: 'hardness', hrc: hr ? +hr[1] : null, hv: hv ? +hv[1] : null, applies: 'all', line: l.line }); return; }
    if (/approved list|only from|accepted only/i.test(t) && t.includes(':')) { rules.push({ kind: 'approved_mills', mills: t.split(':').slice(1).join(':').replace(/\.$/, '').split(/,|\band\b/).map(s => s.trim()).filter(Boolean), applies: 'all', line: l.line }); return; }
    if (/10204|certificate/i.test(t) && /type/i.test(t)) { const acc = (t.match(/\b\d\.\d\b/g) || []); if (acc.length) rules.push({ kind: 'cert_type', accepted: acc, applies: 'all', line: l.line }); return; }
    if (!/not exceed|maximum|\bmax\b|at most/i.test(t)) return;
    const f = ['ce_iiw', 'yt', 'nb_v_ti', 'C', 'Mn', 'P', 'S', 'Si', 'Cu', 'Ni', 'Cr', 'Mo', 'V', 'Nb', 'Ti'].find(k => WORDS[k].test(t)); if (!f) return;
    const n = numbersIn(t).find(x => x.dp > 0 && x.value > 0 && x.value < 5); if (n) rules.push({ kind: 'max', field: f, value: n.value, applies: 'all', line: l.line, text: t });
  });
  return { base_specs: base, rules, excluded: ctx.lines.filter(l => NEG.test(l.text) && REQ.test(l.text)).map(l => ({ line: l.line, why: 'The line says it no longer applies.' })) };
}
// The keyword reading as written, without the checks, for the comparison.
function rawSet(plan) { return { base: [...new Set(plan.base_specs.map(b => b.spec))], rules: plan.rules.map((r, i) => { const x = Object.assign({}, r, { id: 'K' + (i + 1), source: 'buyer' }); if (x.field) { const n = x.text ? findNum(x.text, x.value) : null; x.dp = Math.max(n ? n.dp : 0, dpFor(x.field, x.value)); } x.label = checkLabel(x); return x; }) }; }

// ---- Building the result ----
function build(ctx, plan, source) {
  const v = validate(ctx, plan);
  const set = { base: v.base.map(b => b.spec), rules: v.rules };
  const certs = ctx.certs.map(c => { const e = evaluate(c, set); const cl = evaluate(c, { base: 'claimed', rules: [] }); return { c, e, cl }; });
  const kw = rawSet(readKeyword(ctx)); const kwv = ctx.certs.map(c => evaluate(c, kw));
  // Per rule: which sample heats it applies to and fails, then boundary tests where no sample trips it.
  const tests = [];
  v.rules.forEach(r => {
    const app = certs.filter(x => applies(r, x.c)); const fails = app.filter(x => x.e.fails.some(f => f.id === r.id));
    r.tested = { applicable: app.length, fails: fails.length, boundary: 0 };
    fails.forEach(x => tests.push({ case: x.c.cert_no + ' heat ' + x.c.heat, po: x.c.po, rule: r.id, kind: 'sample', input: x.e.fails.find(f => f.id === r.id).reason, expected: 'reject', qa: x.c.qa || '' }));
    if (!fails.length) {
      const host = app.find(x => x.e.verdict === 'accept'); if (!host) { r.tested.no_host = true; return; }
      boundary(r).forEach(b => { const got = evaluate(host.c, set, b.ov); const hit = got.fails.some(f => f.id === r.id);
        if ((b.expected === 'reject') === hit) { r.tested.boundary++; tests.push({ case: 'Boundary: ' + host.c.cert_no + ' with ' + b.note, po: host.c.po, rule: r.id, kind: 'boundary', input: b.note, expected: b.expected, qa: '' }); } });
    }
  });
  const withQA = certs.filter(x => x.c.qa);
  const score = (name, verdicts) => { const pick = withQA.map(x => ({ qa: x.c.qa, v: verdicts[x.c.i] }));
    return { name, rejects: ctx.certs.filter(c => verdicts[c.i] === 'reject').length, of: ctx.certs.length, with_qa: pick.length, agree: pick.filter(p => p.qa === p.v).length, missed: pick.filter(p => p.qa === 'reject' && p.v === 'accept').length, false_rejects: pick.filter(p => p.qa === 'accept' && p.v === 'reject').length }; };
  const compare = [score('The spec printed on each certificate', certs.map(x => x.cl.verdict)), score('Keyword reading of the purchase spec', kwv.map(x => x.verdict)), score(source === 'agent' ? 'The agent\'s reading' : source === 'sample' ? 'Checked reading' : 'Checked keyword reading', certs.map(x => x.e.verdict))];
  // Line accounting.
  const lines = ctx.lines.map(l => {
    const rs = v.rules.filter(r => r.line === l.line).map(r => r.id).concat(v.base.filter(b => b.line === l.line).map(b => b.spec));
    const ex = v.excluded.find(x => x.line === l.line), qs = v.questions.filter(q => q.line === l.line), req = REQ.test(l.text);
    const status = rs.length ? 'encoded' : ex ? 'left out' : qs.length ? 'question' : req ? 'not covered' : 'information';
    return { line: l.line, text: l.text, status, rules: rs, why: ex ? ex.why : '' };
  });
  const disagreements = certs.filter(x => x.c.qa && x.c.qa !== x.e.verdict).map(x => ({ cert: x.c.cert_no, heat: x.c.heat, po: x.c.po, qa: x.c.qa, rules: x.e.verdict, reasons: x.e.fails.map(f => f.reason) }));
  const questions = v.questions.slice();
  disagreements.forEach(d => questions.push({ question: d.qa === 'reject' ? 'Quality rejected heat ' + d.heat + ' (' + d.cert + ', order ' + d.po + '), and it passes every encoded rule. Which requirement did it fail?' : 'Quality accepted heat ' + d.heat + ' (' + d.cert + '), which fails: ' + d.reasons.join('; ') + '. Was it released on a deviation?', line: null, from: 'check' }));
  const noOrder = ctx.certs.filter(c => !c.order).length; if (noOrder) questions.push({ question: noOrder + ' certificate' + (noOrder === 1 ? ' names an order' : 's name orders') + ' that the order list does not have, so sour service and low temperature rules could not be applied to them. Which orders are they?', line: null, from: 'check' });
  const blockers = [];
  const uncovered = lines.filter(l => l.status === 'not covered'); if (uncovered.length) blockers.push({ type: 'spec', text: 'Line' + (uncovered.length > 1 ? 's ' : ' ') + uncovered.map(l => l.line).join(', ') + (uncovered.length > 1 ? ' state requirements' : ' states a requirement') + ' that no rule, exclusion or question covers.', fix: 'Encode each one or ask the quality manager about it.' });
  if (!v.base.length) blockers.push({ type: 'base', text: 'No base specification is set.', fix: 'Name the specification the pipe is bought to.' });
  const nohost = v.rules.filter(r => r.tested.no_host); if (nohost.length) blockers.push({ type: 'samples', text: nohost.map(r => r.id).join(', ') + ' cannot be tested: no sample heat it applies to passes everything else.', fix: 'Ask for a certificate from an order the rule covers.' });
  const call = blockers.length ? 'HOLD' : 'READY TO CONFIGURE';
  const ag = compare[2], cl = compare[0];
  const summary = call + ': ' + v.rules.length + ' buyer rule' + (v.rules.length === 1 ? '' : 's') + ' on top of ' + (v.base.map(b => b.name).join(' and ') || 'no base specification') + ', each tied to its line, and ' + tests.length + ' acceptance tests. On the ' + ag.with_qa + ' heats quality has already decided, the rules agree on ' + ag.agree + '; the spec printed on each certificate agrees on ' + cl.agree + '.' + (questions.length ? ' ' + questions.length + ' question' + (questions.length === 1 ? '' : 's') + ' to settle at kickoff.' : '');
  return { source, note: '', call, blockers, summary, agent_summary: source === 'agent' ? v.summary : '',
    base_specs: v.base, rules: v.rules, excluded: v.excluded, lines, compare, disagreements, questions, assumptions: v.assumptions, rejected: v.rejected, tests,
    heats: certs.map((x, k) => ({ cert: x.c.cert_no, heat: x.c.heat, po: x.c.po, mill: x.c.mill, service: x.c.order ? x.c.order.service : '', temp_f: x.c.order ? x.c.order.temp_f : null, claimed: x.c.claimed, specs: x.e.specs, verdict: x.e.verdict, reasons: why(x.e.fails), printed_verdict: x.cl.verdict, printed_reasons: uniq(x.cl.fails.map(f => f.reason)), keyword_verdict: kwv[k].verdict, keyword_reasons: uniq(kwv[k].fails.map(f => f.reason)), qa: x.c.qa })),
    keyword: kw.rules.map(r => ({ id: r.id, label: r.label, line: r.line })),
    counts: { heats: ctx.certs.length, orders: Object.keys(ctx.orders).length, lines: ctx.lines.length, rules: v.rules.length, tests: tests.length } };
}
// Two boundary cases per rule: at the limit (accept) and one step past it (reject).
function boundary(r) {
  if (r.kind === 'max' || r.kind === 'min') { const step = Math.pow(10, -r.dp) * (r.kind === 'max' ? 1 : -1), over = +(r.value + step).toFixed(r.dp + 1), u = unitOf(r.field);
    return [{ ov: { [r.field]: r.value }, note: lab(r.field) + ' at ' + fmt(r.value, r.dp) + u, expected: 'accept' }, { ov: { [r.field]: over }, note: lab(r.field) + ' at ' + fmt(over, r.dp) + u, expected: 'reject' }]; }
  if (r.kind === 'hardness') { const sc = r.hrc != null ? 'HRC' : 'HV10', lim = r.hrc != null ? r.hrc : r.hv; return [{ ov: { hardness: lim, scale: sc }, note: 'hardness ' + lim + ' ' + sc, expected: 'accept' }, { ov: { hardness: lim + 1, scale: sc }, note: 'hardness ' + (lim + 1) + ' ' + sc, expected: 'reject' }]; }
  if (r.kind === 'charpy') return [{ ov: { cvn_temp: r.temp_c, cvn_j: r.min_j }, note: r.min_j + ' J at ' + r.temp_c + ' C', expected: 'accept' }, { ov: { cvn_temp: r.temp_c, cvn_j: r.min_j - 1 }, note: (r.min_j - 1) + ' J at ' + r.temp_c + ' C', expected: 'reject' }];
  if (r.kind === 'cert_type') return [{ ov: { cert_type: r.accepted[0] }, note: 'a type ' + r.accepted[0] + ' certificate', expected: 'accept' }, { ov: { cert_type: '2.2' === r.accepted[0] ? '2.1' : '2.2' }, note: 'a type ' + ('2.2' === r.accepted[0] ? '2.1' : '2.2') + ' certificate', expected: 'reject' }];
  if (r.kind === 'approved_mills') return [{ ov: { mill: r.mills[0] }, note: 'mill ' + r.mills[0], expected: 'accept' }, { ov: { mill: 'Unlisted Mill' }, note: 'a mill not on the list', expected: 'reject' }];
  return [];
}
function base(ctx) {
  if (ctx.isSample) { const r = build(ctx, S.READING, 'sample'); r.note = 'No model is connected, so this shows a stored reading of the sample specification. It passed the same checks an agent reading must pass.'; return r; }
  const r = build(ctx, readKeyword(ctx), 'rules'); r.note = 'No model is connected, so this is the keyword reading after the checks: rules from withdrawn, conditional or "where agreed" lines are dropped, so those lines need a person or the agent.'; return r;
}
const q = v => /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
function testsCSV(r) { return 'case,po,rule,kind,input,expected,qa_disposition\n' + r.tests.map(t => [t.case, t.po, t.rule, t.kind, t.input, t.expected, t.qa].map(q).join(',')).join('\n') + '\n'; }
function heatsCSV(r) { return 'cert,heat,po,mill,verdict,reasons,qa_disposition,printed_spec_verdict\n' + r.heats.map(h => [h.cert, h.heat, h.po, h.mill, h.verdict, h.reasons.join('; '), h.qa || '', h.printed_verdict].map(q).join(',')).join('\n') + '\n'; }
function rulebook(r) { return JSON.stringify({ base_specifications: r.base_specs, rules: r.rules.map(x => { const o = Object.assign({}, x); delete o.tested; delete o.source; return o; }), left_out: r.excluded, open_questions: r.questions.map(x => x.question), rounding: 'Values are rounded to the decimals of the limit before comparing.', units: 'Strength converted to MPa at 1 ksi = 6.895 MPa.' }, null, 2); }

module.exports = { parseCSV, numbersIn, findNum, round, prepare, metric, runCheck, evaluate, validate, readKeyword, build, base, boundary, testsCSV, heatsCSV, rulebook, specsIn, REQ };
