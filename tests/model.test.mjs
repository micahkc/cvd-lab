// Model assertions, gradient checks, the validation and surrogate bands, run headless through the
// same @cognipilot/rumoca WebAssembly compiler the browser uses.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {simulate, workspaceSources} from '../scripts/rumoca-node.mjs';
import {runBenchmark} from '../scripts/benchmark.mjs';
import {designRecipe} from '../scripts/design-recipe.mjs';
import {surrogateAccuracy} from '../scripts/al-benchmark.mjs';
import {twinModelsSha} from '../scripts/generate-twin-runs.mjs';
import {ensemble, NP, NK} from '../src/mlp.js';

const sha = b => createHash('sha256').update(b).digest('hex');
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

test('every reverse-mode pullback and the network Jacobian match central differences', async () => {
  const g = await simulate('CVDLab.Validation.GradientCheck', {tEnd: 1, dt: 1});
  for (const k of ['errRate', 'errRecipe', 'errLi', 'errMlp', 'errMlpJacobian']) assert.ok(g.series[k].at(-1) < 1e-6, `${k} ${g.series[k].at(-1)}`);
  assert.equal(g.series.sizesAgree.at(-1), 1, 'Surrogate.nP / nK*nP agree with the literal sizes in the models and src/mlp.js');
});

test("the optimizer's growth march agrees with the continuous growth model", async () => {
  const r = await simulate('CVDLab.Validation.RolloutCheck', {tEnd: 7200, dt: 600});
  const L = n => r.series[n].at(-1);
  assert.ok(Math.abs(L('covMarch') - L('growth.coverage[1]')) < 0.01, `coverage ${L('covMarch')} vs ${L('growth.coverage[1]')}`);
  assert.ok(Math.abs(L('NMarch') / L('growth.N[1]') - 1) < 0.01, `density ${L('NMarch')} vs ${L('growth.N[1]')}`);
});

test('physics-march recipe design meets its goal in the full twin', async () => {
  const d = await designRecipe();
  assert.ok(d.met, JSON.stringify(d.passes.at(-1)));
  assert.ok(d.passes.length <= 3);
  const b = d.passes.at(-1).best;
  assert.ok(b.T <= 1333.15 + 1e-6 && b.FCH4 >= 0.05 - 1e-9 && b.tGrowth <= 240 + 1e-6, 'inside the bounds');
});

test('validation data files are the ones the model packages were generated from', async () => {
  for (const [csv, mo] of [['rein2024_rate_vs_ratio.csv', 'Rein2024.mo'], ['li2010_domain_vs_time.csv', 'Li2010.mo']]) {
    const c = await readFile(new URL(`../data/${csv}`, import.meta.url));
    const m = await readFile(new URL(`../models/CVDLab/Validation/${mo}`, import.meta.url), 'utf8');
    assert.ok(m.includes(sha(c)), mo);
  }
});

test('stored twin runs: data hash matches, and the twin has not changed since they were made', async () => {
  const csv = await readFile(new URL('../data/twin_runs.csv', import.meta.url));
  const mo = await readFile(new URL('../models/CVDLab/Surrogate/TwinRuns.mo', import.meta.url), 'utf8');
  assert.ok(mo.includes(sha(csv)), 'csv hash');
  assert.ok(mo.includes(await twinModelsSha(workspaceSources)), 'the twin packages changed: regenerate with node scripts/generate-twin-runs.mjs');
});

test('validation benchmark stays inside its error bands', async () => {
  const b = await runBenchmark({design: false});
  const [prior, cal, linear] = b.rmsUmPerS;
  // Bands fixed when the benchmark was recorded; a change that worsens an error fails.
  assert.ok(prior.held < 0.17, `prior held ${prior.held}`);
  assert.ok(cal.cal < 0.105, `calibrated cal ${cal.cal}`);
  assert.ok(cal.held < 0.13, `calibrated held ${cal.held}`);
  assert.ok(cal.held < prior.held, 'calibration must improve held-out error');
  assert.ok(cal.cal < linear.cal, 'the saturation term must improve the calibration fit');
  assert.ok(Math.abs(b.quantities[0].model - 1.9) < 0.3, 'E_gr within the reported uncertainty');
  assert.ok(Math.abs(b.quantities[1].model - 2.0) < 0.1, `E_et ${b.quantities[1].model} within the reported uncertainty`);
  for (const x of b.li2010.byPH2) {
    assert.ok(x.cal < 10, `Li calibration RMS ${x.cal} um at pH2 ${x.pH2}`);
    assert.ok(x.cal < x.priorCal, 'Li calibration improves on the prior');
  }
});

test('surrogate: held-out accuracy inside its band; the JS map mirror equals the Modelica network', async () => {
  const a = await surrogateAccuracy();
  assert.ok(a.heldOut.coverageRmsePoints < 3.5, `coverage RMSE ${a.heldOut.coverageRmsePoints} points`);
  assert.ok(a.heldOut.domainMedianRelErr < 0.05, `domain-size median error ${a.heldOut.domainMedianRelErr}`);
  assert.equal(a.weights.length, NK * NP);
  // The parity predictions are TrainEnsemble's ensemble means; the JS forward pass must reproduce them.
  const runs = a.parity;
  for (const i of [0, 7, 42, 200]) {
    const r = runs[i];
    const js = ensemble(a.weights, a.features[i]).mean;
    assert.ok(Math.abs(js[0] - r.yCovPred) < 1e-9 && Math.abs(js[1] - r.yDPred) < 1e-9, `run ${i}: JS ${js} vs Modelica ${r.yCovPred}, ${r.yDPred}`);
  }
});

test('active learning beats random sampling, and reusing stored runs beats a cold start (recorded benchmark)', async () => {
  assert.ok(existsSync('al-benchmark.json'), 'run node scripts/al-benchmark.mjs');
  const al = JSON.parse(await readFile('al-benchmark.json', 'utf8'));
  const med = a => { const s2 = a.map(v => v ?? Infinity).sort((x, y) => x - y); return s2[Math.floor((s2.length - 1) / 2)]; };
  const c = al.curves;
  assert.ok(med(c.cold.runsToGoal) < med(c.random.runsToGoal), `cold ${c.cold.runsToGoal} vs random ${c.random.runsToGoal}`);
  assert.ok(med(c.reuse.runsToGoal) <= med(c.cold.runsToGoal), `reuse ${c.reuse.runsToGoal} vs cold ${c.cold.runsToGoal}`);
  for (const s2 of al.searches.filter(x => x.final?.recipe)) assert.ok(s2.final.out.cov >= al.goal.covTarget - 1e-3 && s2.final.out.d >= 0.99 * al.goal.dTarget, 'final recipes are verified in the twin');
});
