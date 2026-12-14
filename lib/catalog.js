'use strict';
// Base specification limits and the fields a rule can name. The limits follow public summaries of ASTM A106 Grade B
// and API 5L PSL2 X52 (L360N); they are illustrative and must be checked against the licensed standard before use.

// Fields a rule may name. "calc" fields are computed by code from the heat analysis or the tensile test.
const FIELDS = [
  { id: 'C', label: 'Carbon', unit: '%' }, { id: 'Mn', label: 'Manganese', unit: '%' }, { id: 'P', label: 'Phosphorus', unit: '%' },
  { id: 'S', label: 'Sulfur', unit: '%' }, { id: 'Si', label: 'Silicon', unit: '%' }, { id: 'Cu', label: 'Copper', unit: '%' },
  { id: 'Ni', label: 'Nickel', unit: '%' }, { id: 'Cr', label: 'Chromium', unit: '%' }, { id: 'Mo', label: 'Molybdenum', unit: '%' },
  { id: 'V', label: 'Vanadium', unit: '%' }, { id: 'Nb', label: 'Niobium', unit: '%' }, { id: 'Ti', label: 'Titanium', unit: '%' },
  { id: 'yield', label: 'Yield strength', unit: 'MPa' }, { id: 'tensile', label: 'Tensile strength', unit: 'MPa' },
  { id: 'ce_iiw', label: 'Carbon equivalent CE(IIW)', unit: '', calc: true }, { id: 'pcm', label: 'Carbon equivalent Pcm', unit: '', calc: true },
  { id: 'yt', label: 'Yield to tensile ratio', unit: '', calc: true }, { id: 'nb_v_ti', label: 'Nb + V + Ti', unit: '%', calc: true },
  { id: 'cr_cu_mo_ni_v', label: 'Cr + Cu + Mo + Ni + V', unit: '%', calc: true },
];
const FIELD = Object.fromEntries(FIELDS.map(f => [f.id, f]));

// Each base check: kind max | min | charpy | ce (CE(IIW) above 0.12% carbon, Pcm at or below).
const SPECS = [
  { id: 'A106B', name: 'ASTM A106 Grade B', aliases: ['A106 Grade B', 'A106 Gr B', 'A106 GR.B', 'A106B', 'A106-B', 'A106 B'], checks: [
    { kind: 'max', field: 'C', value: 0.30 }, { kind: 'min', field: 'Mn', value: 0.29 }, { kind: 'max', field: 'Mn', value: 1.06 },
    { kind: 'max', field: 'P', value: 0.035 }, { kind: 'max', field: 'S', value: 0.035 }, { kind: 'min', field: 'Si', value: 0.10 },
    { kind: 'max', field: 'Cr', value: 0.40 }, { kind: 'max', field: 'Cu', value: 0.40 }, { kind: 'max', field: 'Mo', value: 0.15 },
    { kind: 'max', field: 'Ni', value: 0.40 }, { kind: 'max', field: 'V', value: 0.08 }, { kind: 'max', field: 'cr_cu_mo_ni_v', value: 1.00 },
    { kind: 'min', field: 'yield', value: 240 }, { kind: 'min', field: 'tensile', value: 415 }] },
  { id: 'X52PSL2', name: 'API 5L PSL2 X52', aliases: ['5L PSL2 X52', '5L X52 PSL2', 'X52 PSL2', 'PSL2 X52', 'L360N', '5L-X52-PSL2', 'X52N'], checks: [
    { kind: 'max', field: 'C', value: 0.24 }, { kind: 'max', field: 'Si', value: 0.40 }, { kind: 'max', field: 'Mn', value: 1.40 },
    { kind: 'max', field: 'P', value: 0.025 }, { kind: 'max', field: 'S', value: 0.015 }, { kind: 'max', field: 'V', value: 0.10 },
    { kind: 'max', field: 'Nb', value: 0.05 }, { kind: 'max', field: 'Ti', value: 0.04 }, { kind: 'max', field: 'nb_v_ti', value: 0.15 },
    { kind: 'max', field: 'Cu', value: 0.50 }, { kind: 'max', field: 'Ni', value: 0.30 }, { kind: 'max', field: 'Cr', value: 0.30 }, { kind: 'max', field: 'Mo', value: 0.15 },
    { kind: 'ce', ce: 0.43, pcm: 0.25 },
    { kind: 'min', field: 'yield', value: 360 }, { kind: 'max', field: 'yield', value: 530 }, { kind: 'min', field: 'tensile', value: 460 }, { kind: 'max', field: 'tensile', value: 760 },
    { kind: 'max', field: 'yt', value: 0.93 }, { kind: 'charpy', temp_c: 0, min_j: 27 }] },
  { id: 'A53B', name: 'ASTM A53 Grade B', aliases: ['A53 Grade B', 'A53 Gr B', 'A53B', 'A53 B'], checks: [
    { kind: 'max', field: 'C', value: 0.30 }, { kind: 'max', field: 'Mn', value: 1.20 }, { kind: 'max', field: 'P', value: 0.05 }, { kind: 'max', field: 'S', value: 0.045 },
    { kind: 'max', field: 'Cu', value: 0.40 }, { kind: 'max', field: 'Ni', value: 0.40 }, { kind: 'max', field: 'Cr', value: 0.40 }, { kind: 'max', field: 'Mo', value: 0.15 }, { kind: 'max', field: 'V', value: 0.08 },
    { kind: 'min', field: 'yield', value: 240 }, { kind: 'min', field: 'tensile', value: 415 }] },
];
const SPEC = Object.fromEntries(SPECS.map(s => [s.id, s]));
const KSI = 6.895;

// Rule kinds the agent may submit.
const KINDS = ['max', 'min', 'hardness', 'charpy', 'cert_type', 'approved_mills'];
const APPLIES = ['all', 'sour', 'low_temp'];

module.exports = { FIELDS, FIELD, SPECS, SPEC, KSI, KINDS, APPLIES };
