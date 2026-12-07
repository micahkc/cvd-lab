// Model assertions, gradient checks and the validation benchmark, run headless through the
// same @cognipilot/rumoca WebAssembly compiler the browser uses.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {simulate} from '../scripts/rumoca-node.mjs';
import {runBenchmark} from '../scripts/benchmark.mjs';
import {designRecipe} from '../scripts/design-recipe.mjs';

const recipe = await simulate('CVDLab.Examples.StandardRecipe', {tEnd: 9000, dt: 60});
const s = n => { const v = recipe.series[n]; assert.ok(v, `missing ${n}`); return v; };
const at = (n, t) => s(n)[recipe.time.findIndex(x => x >= t)];

test('energy balance of the furnace closes', () => {
  const worst = Math.max(...s('energyResidual').map(Math.abs));
  assert.ok(worst < 1e-6, `max |residual| = ${worst} W`);
});

test('coverage stays in [0, 1] and grows only while CH4 flows', () => {
  for (let j = 1; j <= 2; j++) for (const c of s(`growth.coverage[${j}]`)) assert.ok(c >= 0 && c <= 1);
  const tStart = recipe.series['recipe.tGrowthStart']?.[0] ?? 4831.5;
  assert.equal(at('coverage', tStart - 60), 0);
  assert.ok(s('coverage').at(-1) > 0.5, 'standard recipe should mostly cover the foil');
});

test('zone controllers reach the anneal setpoint', () => {
  const t = 4700; // late anneal
  for (let z = 1; z <= 3; z++) assert.ok(Math.abs(at(`Ttc[${z}]`, t) - at(`recipe.Tset[${z}]`, t)) < 1, `zone ${z}`);
});

test('gas mass balance: carbon taken up returns as two H2', async () => {
  const n = 10, last = recipe.time.length - 1 - 40; // a growth-phase sample
  let rC = 0; for (let i = 1; i <= n; i++) rC += s(`gas.rC[${i}]`)[last];
  const ch4in = s('gas.FCH4')[last] * 7.436e-7;
  assert.ok(Math.abs(ch4in - rC - s(`gas.nCH4[${n}]`)[last]) < 1e-15);
});

test('every reverse-mode pullback matches central differences', async () => {
  const g = await simulate('CVDLab.Validation.GradientCheck', {tEnd: 1, dt: 1});
  assert.ok(g.series.errRate.at(-1) < 1e-6, `rate loss ${g.series.errRate.at(-1)}`);
  assert.ok(g.series.errHybrid.at(-1) < 1e-6, `hybrid loss ${g.series.errHybrid.at(-1)}`);
  assert.ok(g.series.errRecipe.at(-1) < 1e-6, `recipe objective ${g.series.errRecipe.at(-1)}`);
});

test("the optimizer's growth march agrees with the continuous growth model", async () => {
  const r = await simulate('CVDLab.Validation.RolloutCheck', {tEnd: 7200, dt: 600});
  const L = n => r.series[n].at(-1);
  assert.ok(Math.abs(L('covMarch') - L('growth.coverage[1]')) < 0.01, `coverage ${L('covMarch')} vs ${L('growth.coverage[1]')}`);
  assert.ok(Math.abs(L('NMarch') / L('growth.N[1]') - 1) < 0.01, `density ${L('NMarch')} vs ${L('growth.N[1]')}`);
});

test('recipe design meets its goal in the full twin', async () => {
  const d = await designRecipe();
  assert.ok(d.met, JSON.stringify(d.passes.at(-1)));
  assert.ok(d.passes.length <= 3);
  const b = d.passes.at(-1).best;
  assert.ok(b.T <= 1333.15 + 1e-6 && b.FCH4 >= 0.05 - 1e-9 && b.tGrowth <= 240 + 1e-6, 'inside the bounds');
});

test('zero network output weights give pure physics', async () => {
  const r = await simulate('CVDLab.Validation.ValidateKinetics', {tEnd: 700, dt: 100, overrides: {itersHybrid: 0}});
  assert.equal(r.series.rmsHybridHeld.at(-1), r.series.rmsCalHeld.at(-1));
});

test('validation data file is the one the model package was generated from', async () => {
  const csv = await readFile(new URL('../data/rein2024_rate_vs_ratio.csv', import.meta.url));
  const mo = await readFile(new URL('../models/CVDLab/Validation/Rein2024.mo', import.meta.url), 'utf8');
  assert.ok(mo.includes(createHash('sha256').update(csv).digest('hex')));
});

test('validation benchmark stays inside its error band', async () => {
  const b = await runBenchmark({design: false});
  const [prior, cal, hyb] = b.rmsUmPerS;
  // Bands fixed when the benchmark was first recorded; a change that worsens held-out error fails.
  assert.ok(prior.held < 0.17, `prior held ${prior.held}`);
  assert.ok(cal.held < 0.12, `calibrated held ${cal.held}`);
  assert.ok(hyb.held < 0.125, `hybrid held ${hyb.held}`);
  assert.ok(cal.held < prior.held, 'calibration must improve held-out error');
  assert.ok(Math.abs(b.quantities[0].model - 1.9) < 0.3, 'E_gr within the reported uncertainty');
});
