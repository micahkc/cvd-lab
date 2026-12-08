// Headless Twin vs. Reality benchmark. Runs the same Modelica models, through the same
// @cognipilot/rumoca WebAssembly build, as the browser page, and writes a reproducible report.
// The surrogate / active-learning section is read from al-benchmark.json (scripts/al-benchmark.mjs).
// Usage: node scripts/benchmark.mjs [--json out.json] [--md out.md]
import {readFile, writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {simulate, loadCompiler, workspaceSources} from './rumoca-node.mjs';
import {designRecipe} from './design-recipe.mjs';

const sha = b => createHash('sha256').update(b).digest('hex');
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const LI_H2 = [0.3, 1.5, 2.7];

export async function runBenchmark({design = true} = {}) {
  const r = await loadCompiler();
  const sources = await workspaceSources();
  const csv = await readFile(new URL('../data/rein2024_rate_vs_ratio.csv', import.meta.url));
  const liCsv = await readFile(new URL('../data/li2010_domain_vs_time.csv', import.meta.url));
  const res = await simulate('CVDLab.Validation.ValidateKinetics', {tEnd: 400, dt: 100});
  const L = n => res.series[n].at(-1);
  // Ablation: the same fit with the saturation ratio pinned far above the data (the linear law).
  const ws = await workspaceSources();
  const f = 'CVDLab/Validation/package.mo';
  ws[f] = ws[f].replace('parameter Real logRsFixed = 0 ', 'parameter Real logRsFixed = 3 ');
  const lin = await simulate('CVDLab.Validation.ValidateKinetics', {tEnd: 400, dt: 100, extraSources: ws});
  const Ll = n => lin.series[n].at(-1);
  const grad = await simulate('CVDLab.Validation.GradientCheck', {tEnd: 1, dt: 1});
  const li = [];
  for (const pH2 of LI_H2) {
    const x = await simulate('CVDLab.Validation.ReplayLi2010', {tEnd: 600, dt: 600, overrides: {pH2}});
    const v = n => x.series[n].at(-1);
    li.push({pH2, priorCal: v('rmsPriorCal'), priorHeld: v('rmsPriorHeld'), cal: v('rmsCalCal'), held: v('rmsCalHeld'), vEdge: v('vEdge'), Nsat: v('Nsat'),
      theta: Array.from({length: 12}, (_, i) => v(`theta[${i + 1}]`))});
  }
  const rows = [
    {variant: 'DFT prior', note: 'DFT/ML-potential barriers (Rein SI Table S3); 1 anchor point + reported zero-growth ratio; no saturation', cal: L('rmsPriorCal'), held: L('rmsPriorHeld')},
    {variant: 'Calibrated', note: 'Two energies, two prefactors and the saturation ratio fitted by Adam (pullback gradient) at 1368/1416/1456 K', cal: L('rmsCalCal'), held: L('rmsCalHeld')},
    {variant: 'Calibrated, linear law (ablation)', note: 'Same fit with the saturation ratio pinned at 1000 (no saturation)', cal: Ll('rmsCalCal'), held: Ll('rmsCalHeld')},
  ];
  const quantities = [
    {quantity: 'Growth activation energy E_gr [eV]', model: L('Ev'), experiment: 1.9, expUnc: 0.3, role: 'derived from the calibrated fit; the paper value is its own fit to the same data'},
    {quantity: 'Etching activation energy E_et [eV]', model: L('Eet'), experiment: 2.0, expUnc: 0.1, role: 'derived (Ev + Eeq); not a fit target'},
  ];
  const al = existsSync('al-benchmark.json') ? JSON.parse(await readFile('al-benchmark.json', 'utf8')) : null;
  const tuning = existsSync('surrogate-tuning.json') ? JSON.parse(await readFile('surrogate-tuning.json', 'utf8')) : null;
  return {
    compiler: {package: '@cognipilot/rumoca', version: r.get_version(), commit: r.get_git_commit()},
    inputs: {
      'data/rein2024_rate_vs_ratio.csv': sha(csv),
      'data/li2010_domain_vs_time.csv': sha(liCsv),
      models: sha(JSON.stringify(Object.entries(sources).sort())),
    },
    dataset: 'Rein et al., ACS Nano 18, 12503 (2024): lateral growth rate vs pCH4/pH2, Fig. 4 + Fig. S10, digitized',
    split: {calibration: '1368, 1416, 1456 K (38 points)', heldOut: '1399, 1433 K (24 points)'},
    rmsUmPerS: rows,
    quantities,
    saturationRatio: L('rs'),
    li2010: {conditions: '1035 C, P_CH4 = 30 mTorr; pH2 not stated, swept within the total-pressure bound (< 50 mTorr)', calibration: 'CH4 0.2 sccm (6 points)', heldOut: 'CH4 0.7 sccm (4 points)', byPH2: li},
    gradientCheck: {rateLossMaxRelErr: grad.series.errRate.at(-1), recipeObjectiveMaxRelErr: grad.series.errRecipe.at(-1), liLossMaxRelErr: grad.series.errLi.at(-1)},
    recipeDesign: design ? await designRecipe() : undefined,
    calibratedTheta: Array.from({length: 12}, (_, i) => L(`theta[${i + 1}]`)),
    surrogate: al?.surrogate ? (({parity, weights, ...s}) => s)(al.surrogate) : undefined,
    surrogateTuning: tuning ?? undefined,
    activeLearning: al?.curves ? {goal: al.goal, budget: al.budget, curves: al.curves} : undefined,
  };
}

export function markdown(b) {
  const f = x => x.toFixed(3);
  const pc = c => (100 * c).toFixed(2) + ' %';
  let s = `# Twin vs. Reality\n\nCompiler ${b.compiler.package} ${b.compiler.version} (${b.compiler.commit}). Models SHA-256 ${b.inputs.models.slice(0, 16)}…\n\n`;
  s += `## Rein et al. 2024: growth rate on liquid Cu (component test of the kinetics)\n\nData SHA-256 ${b.inputs['data/rein2024_rate_vs_ratio.csv'].slice(0, 16)}…. Calibration: ${b.split.calibration}. Held out: ${b.split.heldOut}. Uncertainty: max(0.05 µm/s, digitization) for Fig. 4 points; 2 % of the rate for the Fig. S10 etching points (their error bars lie inside the markers).\n\n`;
  s += `| Model | RMS error, calibration (µm/s) | RMS error, held out (µm/s) | Notes |\n|---|---:|---:|---|\n`;
  for (const r of b.rmsUmPerS) s += `| ${r.variant} | ${f(r.cal)} | ${f(r.held)} | ${r.note} |\n`;
  s += `\n| Quantity | Model | Experiment | Error | Role |\n|---|---:|---:|---:|---|\n`;
  for (const q of b.quantities) s += `| ${q.quantity} | ${f(q.model)} | ${q.experiment} ± ${q.expUnc} | ${(q.model - q.experiment >= 0 ? '+' : '') + f(q.model - q.experiment)} | ${q.role} |\n`;
  s += `\nFitted saturation ratio r_s = ${f(b.saturationRatio)} (CH₄/H₂). The saturation term lowers the calibration error; it does not lower the held-out error, which is limited by scatter between temperatures in the Fig. 4a points (at 1433 K the rate jumps between ratios 1.81 and 2.17×10⁻² while 1456 K levels off). Weighting the etching points by their stated error bars is what brings E_et to the paper's value; with the earlier 0.05 µm/s floor on those points the fit gave 2.80 eV.\n`;
  const li = b.li2010, nom = li.byPH2.find(x => x.pH2 === 1.5), rng = k => `${f(Math.min(...li.byPH2.map(x => x[k])))}–${f(Math.max(...li.byPH2.map(x => x[k])))}`;
  s += `\n## Li et al. 2010: domain size on solid Cu (the twin's regime)\n\nData SHA-256 ${b.inputs['data/li2010_domain_vs_time.csv'].slice(0, 16)}…. ${li.conditions}. Calibration: ${li.calibration}; held out: ${li.heldOut}. y = 2 × average branch length (the paper's approximate domain size).\n\n`;
  s += `| Model | RMS, 0.2 sccm (µm) | RMS, 0.7 sccm held out (µm) | Assumption |\n|---|---:|---:|---|\n`;
  s += `| Experimental prior | ${f(nom.priorCal)} | ${f(nom.priorHeld)} | pH₂ = 1.5 Pa |\n`;
  s += `| Calibrated (edge velocity, nucleation, saturation density) | ${f(nom.cal)} | ${f(nom.held)} | pH₂ = 1.5 Pa |\n`;
  s += `| Calibrated, pH₂ band 0.3–2.7 Pa | ${rng('cal')} | ${rng('held')} | H₂ not stated; total < 50 mTorr |\n`;
  s += `\nCalibrated edge velocity ${f(nom.vEdge)} µm/min, saturation density ${f(nom.Nsat)} /mm². Held-out miss: Li held P_CH₄ fixed and changed only the CH₄ flow; the kinetics see partial pressures, so both flows get the same prediction. The faster 0.7 sccm growth is a supply effect inside the Cu enclosure, outside the model.\n`;
  s += `\nGradient check (pullback vs central differences, max relative error): rate loss ${b.gradientCheck.rateLossMaxRelErr.toExponential(1)}, recipe objective ${b.gradientCheck.recipeObjectiveMaxRelErr.toExponential(1)}, Li domain-size loss ${b.gradientCheck.liLossMaxRelErr.toExponential(1)}.\n`;
  const d = b.recipeDesign;
  if (d) {
    s += `\n# Recipe design: physics-march optimizer verified in the full twin\n\n`;
    s += `Goal: coverage ${pc(d.goal.covTarget)}, mean domain diameter ${d.goal.dTarget} µm, shortest growth. Limits: growth T ≤ 1060 °C, CH₄ 0.05–10 sccm, growth 2–240 min; H₂ 10 sccm, 50 Pa. Kinetics: experimental prior (placeholder prefactors).\n\n`;
    s += `| Pass | Optimizer targets | Recipe found | Predicted (kinetics march) | Full twin | Foil T in growth |\n|---|---|---|---|---|---:|\n`;
    for (const p of d.passes) s += `| ${p.pass} | ${pc(p.targets.covTarget)}, ${p.targets.dTarget.toFixed(1)} µm | ${(p.best.T - 273.15).toFixed(0)} °C, CH₄ ${p.best.FCH4.toFixed(3)} sccm, ${p.best.tGrowth.toFixed(1)} min | ${pc(p.best.cov)}, ${p.best.d.toFixed(1)} µm | ${pc(p.twin.cov)}, ${p.twin.d.toFixed(1)} µm | ${(p.twin.foilT - 273.15).toFixed(1)} °C |\n`;
    s += `\nGoal ${d.met ? 'met' : 'not met'} in the full twin (coverage within 0.1 points, domain size within 1 %).\n`;
  }
  const sg = b.surrogate;
  if (sg) {
    s += `\n# Surrogate: ensemble of 5 networks trained on full-twin runs\n\n`;
    s += `Data: ${sg.nTrain + sg.nHeldOut} twin runs on Halton recipes (growth T 950–1060 °C, CH₄ 0.05–10 sccm, H₂ 10–40 sccm, growth 2–240 min), every 5th held out. Each network is 4-12-12-2 tanh, trained by Adam in Modelica (${sg.iters} iterations) on its bootstrap sample.\n\n`;
    s += `| Split | Runs | Coverage RMSE (points) | Coverage R² | Domain size, median rel. error (runs that grew) | log domain size R² |\n|---|---:|---:|---:|---:|---:|\n`;
    for (const [k, v] of [['Training', sg.train], ['Held out', sg.heldOut]]) s += `| ${k} | ${v.n} | ${v.coverageRmsePoints.toFixed(2)} | ${v.coverageR2.toFixed(4)} | ${(100 * v.domainMedianRelErr).toFixed(1)} % (${v.domainN}) | ${v.logDomainR2.toFixed(3)} |\n`;
    const t = b.surrogateTuning;
    if (t) s += `\nTraining length and learning rate were chosen on a validation split of the training runs (every 4th), never on the held-out runs (${t.rule}): ${t.results.map(r => `${r.iters} it, lr ${r.lr}: ${r.validation.coverageRmsePoints.toFixed(2)}`).join('; ')} (validation coverage RMSE, points). Chosen: ${t.chosen.iters} iterations, lr ${t.chosen.lr}.\n`;
    s += `\nTargets set before the first run were coverage RMSE < 1 point and domain-size error < 5 %. Held out: the domain-size target is ${sg.heldOut.domainMedianRelErr < 0.05 ? 'met' : 'missed'}; the coverage target is ${sg.heldOut.coverageRmsePoints < 1 ? 'met' : 'missed'} (${sg.heldOut.coverageRmsePoints.toFixed(1)} points: the largest errors sit on the steep coverage edge, where a few minutes of growth move coverage by tens of points).\n`;
  }
  const a = b.activeLearning;
  if (a) {
    const fin = v => v === null || !Number.isFinite(v) ? 'not met' : `${v.toFixed(1)} min`;
    const med = arr => { const s2 = [...arr].map(v => v ?? Infinity).sort((x, y) => x - y); return s2[Math.floor((s2.length - 1) / 2)]; };
    s += `\n# Active learning: best verified recipe vs. number of twin runs\n\nGoal: coverage ${pc(a.goal.covTarget)}, domain ${a.goal.dTarget} µm, shortest growth; budget ${a.budget} new twin runs; the recipe space above (H₂ is a design variable here). Every recipe counted was run in the full twin. Random sampling and cold-start active learning use ${a.curves.random.seeds.length} fixed seeds.\n\n`;
    s += `| Strategy | Twin runs to first recipe meeting the goal (per seed) | Median | Best growth time after ${a.budget} runs (per seed) |\n|---|---|---:|---|\n`;
    const label = {random: 'Random sampling', cold: 'Active learning, cold start (5 random, then surrogate)', reuse: 'Active learning, reusing the 299 stored runs'};
    for (const m of ['random', 'cold', 'reuse']) {
      const c = a.curves[m];
      s += `| ${label[m]} | ${c.runsToGoal.map(v => v ?? '–').join(', ')} | ${Number.isFinite(med(c.runsToGoal)) ? med(c.runsToGoal) : '–'} | ${c.finalBest.map(fin).join(', ')} |\n`;
    }
    if (d) s += `| Physics-march optimizer (reference, H₂ fixed at 10 sccm) | ${d.passes.length} | ${d.passes.length} | ${d.passes.at(-1).best.tGrowth.toFixed(1)} min |\n`;
  }
  return s;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const b = await runBenchmark();
  const md = markdown(b);
  console.log(md);
  if (opt('--json')) await writeFile(opt('--json'), JSON.stringify(b, (k, v) => v === Infinity ? null : v, 2));
  if (opt('--md')) await writeFile(opt('--md'), md);
}
