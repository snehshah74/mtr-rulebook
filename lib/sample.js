'use strict';
// The made-up demo: Redline Midstream Supply, a pipe distributor, sends its purchase specification, ten purchase orders
// and 46 mill certificates its quality team has already dispositioned. Mill names are invented. Certificates are
// generated from a fixed seed with a few heats edited on purpose; the comments at PLANT say what each edit tests.

const SPEC = [
  'Purchase specification PS-014 revision 6 for seamless line pipe and process pipe, effective 2026-09-01. It covers every purchase order placed with a mill.',
  'Pipe is ordered dual certified to ASTM A106 Grade B and API 5L PSL2 X52 unless the order says otherwise, and every heat must meet both.',
  'Carbon equivalent CE(IIW) shall not exceed 0.40 on the heat analysis.',
  'Carbon shall not exceed 0.22% on the heat analysis.',
  'The yield to tensile ratio shall not exceed 0.90.',
  'Niobium plus vanadium plus titanium shall not exceed 0.15% combined.',
  'On orders marked sour service, hardness shall not exceed 22 HRC (250 HV10) anywhere tested, per NACE MR0175 / ISO 15156-2.',
  'On orders marked sour service, sulfur shall not exceed 0.008%.',
  'On orders with a design minimum temperature below -20 F, Charpy impact tests are required at -50 F (-46 C) with a minimum average of 27 J, full size.',
  'Certificates must be EN 10204 type 3.1 or 3.2. Type 2.2 certificates are not accepted.',
  'Pipe is accepted only from mills on the approved list: Calder Seamless, Gulfmark Tube, Brightwater Pipe Works, Northline Steel.',
  'The 0.20% maximum on copper in revision 5 was withdrawn in revision 6 and no longer applies.',
  'A phosphorus maximum of 0.020% may be applied where agreed with the mill at order entry.',
  'Mills may report strength in ksi or MPa; 1 ksi = 6.895 MPa.',
  'Elongation and hydrostatic testing follow the base specification, with no additional requirement.',
  'Send questions on this specification to the quality manager.',
].join('\n');

const MILLS = { cal: ['Calder Seamless', 'MPa', 'ASTM A106 Gr B / API 5L X52 PSL2'], gulf: ['Gulfmark Tube', 'ksi', 'A106 GR.B / 5L PSL2 X52'], bri: ['Brightwater Pipe Works', 'MPa', 'ASTM A106 Grade B, API 5L PSL2 X52'], nor: ['Northline Steel', 'ksi', 'A106B / X52N PSL2'], kes: ['Kestrel Tube', 'MPa', 'ASTM A106 B / API 5L X52 PSL2'] };
// po, job, service, design minimum temperature (F), spec ordered, mill, heats
const ORDERS_ROWS = [
  ['4500-1101', 'Permian gathering loop', 'sweet', 20, 'dual', 'gulf', 5],
  ['4500-1102', 'Delaware sour gas tie-in', 'sour', 20, 'dual', 'cal', 5],
  ['4500-1103', 'North Dakota compressor station', 'sweet', -40, 'dual', 'nor', 5],
  ['4500-1104', 'Alberta sour header', 'sour', -30, 'dual', 'bri', 5],
  ['4500-1105', 'Refinery utility rack', 'sweet', 40, 'A106B', 'gulf', 4],
  ['4500-1106', 'Eagle Ford flowlines', 'sweet', 20, 'dual', 'kes', 2],
  ['4500-1107', 'Haynesville sour lateral', 'sour', 10, 'dual', 'cal', 5],
  ['4500-1108', 'Marcellus meter run', 'sweet', 0, 'dual', 'bri', 5],
  ['4500-1109', 'Wyoming plant inlet', 'sweet', -25, 'dual', 'gulf', 5],
  ['4500-1110', 'Gulf Coast sour line', 'sour', 20, 'dual', 'nor', 5],
];
const ORDERS = 'po,project,service,design_min_temp_f,spec\n' + ORDERS_ROWS.map(o => [o[0], o[1], o[2], o[3], o[4]].join(',')).join('\n') + '\n';

function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const r = rng(20261214); const u = (a, b, d) => +(a + (b - a) * r()).toFixed(d);

// Edits by po index and heat index. Each says what it tests.
const PLANT = {
  '0.1': { C: 0.19, Mn: 1.05, Cr: 0.12, Mo: 0.03, V: 0.04, Ni: 0.08, Cu: 0.18 },  // CE(IIW) 0.42: passes the base 0.43, fails the buyer's 0.40
  '0.2': { Cu: 0.26 },                                         // copper over the withdrawn 0.20 limit: fine
  '0.3': { P: 0.022 },                                         // phosphorus over the "where agreed" 0.020, not agreed on this order: fine
  '1.1': { hardness: 23 },                                     // sour: 23 HRC over 22
  '1.2': { S: 0.011 },                                         // sour: sulfur over 0.008, under the base 0.015
  '1.3': { hardness: '', hardness_scale: '' },                 // sour: no hardness on the certificate
  '2.1': { cvn_temp_c: 0, cvn_avg_j: 95 },                     // low temperature order tested only at 0 C
  '2.2': { cvn_avg_j: 22 },                                    // low temperature order: 22 J at -46 C
  '2.3': { yield: 72.0, tensile: 78.3 },                       // yield to tensile 0.92: under the base 0.93, over 0.90
  '3.1': { hardness: 262, hardness_scale: 'HV10' },            // sour, reported in Vickers: 262 HV10 over 250
  '3.2': { cvn_temp_c: -29, cvn_avg_j: 45 },                   // tested at -29 C (-20 F), not -46 C
  '3.3': { Cu: 0.24 },                                         // copper over the withdrawn limit: fine
  '4.1': { C: 0.23, Mn: 0.80 },                                // carbon 0.23 over the buyer's 0.22, under A106's 0.30
  '4.2': { Si: 0.08 },                                         // silicon under A106's 0.10 minimum: the base check catches it
  '4.3': { cert_type: 'EN 10204 2.2' },                        // type 2.2 certificate
  '6.1': { yield: 470, tensile: 515 },                         // yield to tensile 0.91
  '6.2': { S: 0.009 },                                         // sour: sulfur 0.009
  '6.3': { Cu: 0.29 },                                         // copper over the withdrawn limit: fine
  '7.1': { specs: 'ASTM A106 Grade B', S: 0.020, yield: 290, tensile: 450 }, // dual order, certified to A106 only, fails X52
  '7.2': { C: 0.23, Mn: 0.85 },                                // carbon over 0.22
  '7.3': { S: 0.012 },                                         // sulfur 0.012 on a sweet order: fine
  '8.1': { tensile: 66.0, yield: 52.5 },                       // 66.0 ksi = 455 MPa, under X52's 460
  '8.2': { C: 0.19, Mn: 1.04, Cr: 0.10, Mo: 0.02, V: 0.04, Ni: 0.06, Cu: 0.14 }, // CE(IIW) 0.41
  '9.1': { P: 0.022 },                                         // phosphorus 0.022, and on this order 0.020 was agreed: QA rejected it
  '9.2': { Cu: 0.21 },                                         // copper over the withdrawn limit: fine
  '9.3': { C: 0.19, Mn: 1.05, Cr: 0.11, Mo: 0.02, V: 0.04, Ni: 0.07, Cu: 0.16 }, // CE(IIW) 0.41
};
// What the buyer's quality team decided on each heat. Everything planted above is a reject unless marked fine.
const QA_ACCEPT = new Set(['0.2', '0.3', '3.3', '6.3', '7.3', '9.2']);

const COLS = ['cert_no', 'mill', 'po', 'heat', 'specs', 'cert_type', 'C', 'Mn', 'P', 'S', 'Si', 'Cu', 'Ni', 'Cr', 'Mo', 'V', 'Nb', 'Ti', 'yield', 'tensile', 'strength_unit', 'hardness', 'hardness_scale', 'cvn_temp_c', 'cvn_avg_j', 'qa_disposition'];
const certs = [];
ORDERS_ROWS.forEach((o, oi) => {
  const [mill, unit, specs] = MILLS[o[5]], sour = o[2] === 'sour', cold = o[3] < -20;
  for (let h = 0; h < o[6]; h++) {
    const ys = u(385, 440, 0), ts = Math.round(ys / u(0.76, 0.85, 3));
    const c = { cert_no: (o[5].toUpperCase() + '-' + (2600 + oi * 10 + h)), mill, po: o[0], heat: (o[5][0].toUpperCase() + (71400 + oi * 37 + h * 3)), specs: o[4] === 'A106B' ? 'ASTM A106 Gr B' : specs, cert_type: h === 4 && oi === 2 ? 'EN 10204 3.2' : 'EN 10204 3.1',
      C: u(0.14, 0.18, 2), Mn: u(0.92, 1.02, 2), P: u(0.008, 0.016, 3), S: u(0.002, 0.006, 3), Si: u(0.20, 0.30, 2), Cu: u(0.05, 0.15, 2), Ni: u(0.03, 0.08, 2), Cr: u(0.03, 0.09, 2), Mo: u(0.005, 0.02, 3), V: u(0.02, 0.045, 3), Nb: u(0.010, 0.030, 3), Ti: u(0.002, 0.015, 3),
      yield: unit === 'ksi' ? +(ys / 6.895).toFixed(1) : ys, tensile: unit === 'ksi' ? +(ts / 6.895).toFixed(1) : ts, strength_unit: unit,
      hardness: sour ? u(15, 19, 0) : '', hardness_scale: sour ? 'HRC' : '', cvn_temp_c: o[4] === 'A106B' ? '' : cold ? -46 : 0, cvn_avg_j: o[4] === 'A106B' ? '' : cold ? u(48, 90, 0) : u(70, 130, 0) };
    const p = PLANT[oi + '.' + h]; if (p) Object.assign(c, p);
    c.qa_disposition = (p && !QA_ACCEPT.has(oi + '.' + h)) || o[5] === 'kes' ? 'reject' : 'accept';
    certs.push(c);
  }
});
const q = v => /[",]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v);
const CERTS = COLS.join(',') + '\n' + certs.map(c => COLS.map(k => q(c[k])).join(',')).join('\n') + '\n';

// The reading a careful engineer would make of SPEC. Used for the sample when no model key is set, and by the tests.
const READING = {
  base_specs: [{ spec: 'A106B', line: 2 }, { spec: 'X52PSL2', line: 2 }],
  rules: [
    { kind: 'max', field: 'ce_iiw', value: 0.40, applies: 'all', line: 3 },
    { kind: 'max', field: 'C', value: 0.22, applies: 'all', line: 4 },
    { kind: 'max', field: 'yt', value: 0.90, applies: 'all', line: 5 },
    { kind: 'max', field: 'nb_v_ti', value: 0.15, applies: 'all', line: 6 },
    { kind: 'hardness', hrc: 22, hv: 250, applies: 'sour', line: 7 },
    { kind: 'max', field: 'S', value: 0.008, applies: 'sour', line: 8 },
    { kind: 'charpy', temp_c: -46, min_j: 27, applies: 'low_temp', below_f: -20, line: 9 },
    { kind: 'cert_type', accepted: ['3.1', '3.2'], applies: 'all', line: 10 },
    { kind: 'approved_mills', mills: ['Calder Seamless', 'Gulfmark Tube', 'Brightwater Pipe Works', 'Northline Steel'], applies: 'all', line: 11 },
  ],
  excluded: [{ line: 12, why: 'The copper limit was withdrawn in revision 6.' }],
  questions: [
    { question: 'Which orders were placed with the 0.020% phosphorus maximum agreed with the mill, and where is that written on the order?', line: 13 },
    { question: 'Line 9 gives -50 F and -46 C, and -50 F is -45.6 C. Should a Charpy test run at -45 C be accepted?', line: 9 },
  ],
  assumptions: [{ text: 'An order whose spec column names one specification is checked to that specification only, as line 2 allows.', line: 2 }],
  summary: 'Nine buyer rules on top of both base specifications, with the copper limit left out as withdrawn and the phosphorus limit held as a question.',
};

module.exports = { SPEC, ORDERS, CERTS, READING, COLS };
