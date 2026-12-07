// Headless Twin vs. Reality benchmark. Runs the same Modelica models, through the same
// @cognipilot/rumoca WebAssembly build, as the browser panel, and writes a reproducible report.
// Usage: node scripts/benchmark.mjs [--json out.json] [--md out.md]
import {readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {simulate, loadCompiler, workspaceSources} from './rumoca-node.mjs';
import {designRecipe} from './design-recipe.mjs';

const sha = b => createHash('sha256').update(b).digest('hex');
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };

export async function runBenchmark({design = true} = {}) {
  const r = await loadCompiler();
  const sources = await workspaceSources();
  const csv = await readFile(new URL('../data/rein2024_rate_vs_ratio.csv', import.meta.url));
  const res = await simulate('CVDLab.Validation.ValidateKinetics', {tEnd: 1900, dt: 100});
  const L = n => res.series[n].at(-1);
  const grad = await simulate('CVDLab.Validation.GradientCheck', {tEnd: 1, dt: 1});
  const rows = [
    {variant: 'Physics prior', note: 'DFT/ML-potential barriers (Rein SI Table S3); 1 anchor point + reported zero-growth ratio', cal: L('rmsPriorCal'), held: L('rmsPriorHeld')},
    {variant: 'Calibrated', note: 'Ev, Eeq and two prefactors fitted by Adam (pullback gradient) at 1368/1416/1456 K', cal: L('rmsCalCal'), held: L('rmsCalHeld')},
    {variant: 'Hybrid', note: 'Calibrated physics + 6-unit residual network trained by Adam on the same points', cal: L('rmsHybridCal'), held: L('rmsHybridHeld')},
  ];
  const quantities = [
    {quantity: 'Growth activation energy E_gr [eV]', model: L('Ev'), experiment: 1.9, expUnc: 0.3, role: 'derived from the calibrated fit; the paper value is its own fit to the same data'},
    {quantity: 'Etching activation energy E_et [eV]', model: L('Eet'), experiment: 2.0, expUnc: 0.1, role: 'derived (Ev + Eeq); miss: the linear law trades etching accuracy for the high-ratio saturation'},
  ];
  return {
    compiler: {package: '@cognipilot/rumoca', version: r.get_version(), commit: r.get_git_commit()},
    inputs: {
      'data/rein2024_rate_vs_ratio.csv': sha(csv),
      models: sha(JSON.stringify(Object.entries(sources).sort())),
    },
    dataset: 'Rein et al., ACS Nano 18, 12503 (2024): lateral growth rate vs pCH4/pH2, Fig. 4 + Fig. S10, digitized',
    split: {calibration: '1368, 1416, 1456 K (38 points)', heldOut: '1399, 1433 K (24 points)'},
    rmsUmPerS: rows,
    quantities,
    gradientCheck: {rateLossMaxRelErr: grad.series.errRate.at(-1), hybridLossMaxRelErr: grad.series.errHybrid.at(-1), recipeObjectiveMaxRelErr: grad.series.errRecipe.at(-1)},
    recipeDesign: design ? await designRecipe() : undefined,
    calibratedTheta: Array.from({length: 11}, (_, i) => L(`theta[${i + 1}]`)),
  };
}

export function markdown(b) {
  const f = x => x.toFixed(3);
  let s = `# Twin vs. Reality: Rein et al. 2024 growth kinetics\n\n`;
  s += `Compiler ${b.compiler.package} ${b.compiler.version} (${b.compiler.commit}). Data SHA-256 ${b.inputs['data/rein2024_rate_vs_ratio.csv'].slice(0, 16)}…, models ${b.inputs.models.slice(0, 16)}…\n\n`;
  s += `Calibration: ${b.split.calibration}. Held out: ${b.split.heldOut}.\n\n`;
  s += `| Model | RMS error, calibration (µm/s) | RMS error, held out (µm/s) | Notes |\n|---|---:|---:|---|\n`;
  for (const r of b.rmsUmPerS) s += `| ${r.variant} | ${f(r.cal)} | ${f(r.held)} | ${r.note} |\n`;
  s += `\n| Quantity | Model | Experiment | Error | Role |\n|---|---:|---:|---:|---|\n`;
  for (const q of b.quantities) s += `| ${q.quantity} | ${f(q.model)} | ${q.experiment} ± ${q.expUnc} | ${(q.model - q.experiment >= 0 ? '+' : '') + f(q.model - q.experiment)} | ${q.role} |\n`;
  s += `\nGradient check (pullback vs central differences, max relative error): rate loss ${b.gradientCheck.rateLossMaxRelErr.toExponential(1)}, hybrid loss ${b.gradientCheck.hybridLossMaxRelErr.toExponential(1)}, recipe objective ${b.gradientCheck.recipeObjectiveMaxRelErr.toExponential(1)}.\n`;
  const d = b.recipeDesign;
  if (d) {
    const pc = c => (100 * c).toFixed(2) + ' %';
    s += `\n# Recipe design: optimizer verified in the full twin\n\n`;
    s += `Goal: coverage ${pc(d.goal.covTarget)}, mean domain diameter ${d.goal.dTarget} µm, shortest growth. Default limits: growth T ≤ 1060 °C, CH₄ 0.05–10 sccm, growth 2–240 min; H₂ 10 sccm, 50 Pa. Kinetics: physics prior (placeholder prefactors).\n\n`;
    s += `| Pass | Optimizer targets | Recipe found | Predicted (kinetics march) | Full twin | Foil T in growth |\n|---|---|---|---|---|---:|\n`;
    for (const p of d.passes) s += `| ${p.pass} | ${pc(p.targets.covTarget)}, ${p.targets.dTarget.toFixed(1)} µm | ${(p.best.T - 273.15).toFixed(0)} °C, CH₄ ${p.best.FCH4.toFixed(3)} sccm, ${p.best.tGrowth.toFixed(1)} min | ${pc(p.best.cov)}, ${p.best.d.toFixed(1)} µm | ${pc(p.twin.cov)}, ${p.twin.d.toFixed(1)} µm | ${(p.twin.foilT - 273.15).toFixed(1)} °C |\n`;
    s += `\nGoal ${d.met ? 'met' : 'not met'} in the full twin (coverage within 0.1 points, domain size within 1 %).\n`;
  }
  return s;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const b = await runBenchmark();
  const md = markdown(b);
  console.log(md);
  if (opt('--json')) await writeFile(opt('--json'), JSON.stringify(b, null, 2));
  if (opt('--md')) await writeFile(opt('--md'), md);
}
