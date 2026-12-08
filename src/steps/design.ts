// ⑥ Design: active-learning recipe search. Surrogate.ActiveLearningStep (compiled once, rerun with new
// inputs) trains the ensemble and picks the next recipe; the full twin verifies every pick.
import {$, $$, bundle, color, sources, sim, setStatus, markDone, C, surrogate, thetaOverrides, project, kineticsLabel} from '../app';
import {Chart, Series, fmt} from '../plot';
import {twinForRecipe, setRecipeField, runFurnace, recipeInputs, modelParameters} from './simulate';
import {stored} from './learn';
import {series, times, lastValue} from '../sim-client';
// @ts-ignore shared plain-JS modules
import * as AL from '../active-learning.js';
// @ts-ignore
import {SPACE} from '../surrogate-space.js';
const {search, sessionParams, roundOutputs, roundResult, acquireInputs, acquireOutputs, BUDGET} = AL as any;
// @ts-ignore
import {meetsGoal, nextTargets, recipeOverrides, maxPasses} from '../design-loop.js';

let chart: Chart;
let startMode: 'cold' | 'reuse' = 'cold';
let speed: 'replay' | 'live' = 'replay';
let liveCurve: number[] = [];
let busy = false;
let final: any;
const al = (bundle as any).alBenchmark;
const physics = (bundle as any).benchmark?.recipeDesign;

export function initDesign() {
  chart = new Chart($('#al-chart'), {title: 'Best verified growth time vs. twin runs', yLabel: 'growth time meeting the goal, min', xLabel: 'new twin runs', height: 340, xMin: 0, xMax: BUDGET, yMin: 0});
  for (const b of $$<HTMLButtonElement>('[data-start]')) b.addEventListener('click', () => { startMode = b.dataset.start as any; for (const x of $$('[data-start]')) x.setAttribute('aria-pressed', String(x === b)); renderChart(); });
  for (const b of $$<HTMLButtonElement>('[data-speed]')) b.addEventListener('click', () => { speed = b.dataset.speed as any; for (const x of $$('[data-speed]')) x.setAttribute('aria-pressed', String(x === b)); });
  $('#design').addEventListener('click', start);
  $('#physics-design').addEventListener('click', physicsMarch);
  $('#refine').addEventListener('click', refine);
  renderChart();
}

const goal = () => ({covTarget: +$<HTMLInputElement>('#goal-cov').value / 100, dTarget: +$<HTMLInputElement>('#goal-d').value});
const finiteOrNaN = (v: any) => (v === null || v === undefined || !Number.isFinite(v)) ? NaN : v;

function renderChart() {
  const ser: Series[] = [];
  const x = Array.from({length: BUDGET}, (_, i) => i + 1);
  if (al?.curves) {
    const rb = al.curves.random.band;
    ser.push({name: 'random p25–p75', kind: 'band', x, y: rb.map((b: any) => finiteOrNaN(b.p25)), y2: rb.map((b: any) => finiteOrNaN(b.p75) || 240), color: color('--neutral'), legend: false});
    ser.push({name: `random sampling (median of ${al.curves.random.seeds.length})`, kind: 'step', x, y: rb.map((b: any) => finiteOrNaN(b.median)), color: color('--neutral'), dash: [5, 4]});
    ser.push({name: `active learning, cold (median of ${al.curves.cold.seeds.length})`, kind: 'step', x, y: al.curves.cold.band.map((b: any) => finiteOrNaN(b.median)), color: color('--series-1')});
    ser.push({name: 'active learning, reusing stored runs', kind: 'step', x, y: al.curves.reuse.band.map((b: any) => finiteOrNaN(b.median)), color: color('--series-3')});
  }
  if (physics?.passes?.length) {
    const p = physics.passes;
    ser.push({name: `physics-march optimizer (${p.length} twin runs, H₂ fixed)`, kind: 'points', x: [p.length], y: [p.at(-1).best.tGrowth], color: color('--series-2')});
  }
  if (liveCurve.length) ser.push({name: speed === 'live' ? 'this run (live)' : 'this run (replay)', kind: 'step', x: liveCurve.map((_, i) => i + 1), y: liveCurve.map(finiteOrNaN), color: color('--accent')});
  chart.setSeries(ser);
}

function addRow(run: any, n: number, best: any) {
  const tb = $('#al-runs');
  if (!tb.querySelector('tr')) tb.innerHTML = '<tr><th>#</th><th>How</th><th>Recipe</th><th>Twin coverage</th><th>Twin domain</th><th></th></tr>';
  const ok = Number.isFinite(run.out.cov) && meetsGoal(goal(), run.out);
  const r = run.recipe;
  tb.insertAdjacentHTML('beforeend', `<tr class="${ok ? 'hit' : ''}"><td class="n">${n}</td><td>${run.how}</td>` +
    `<td class="n">${C(r.T).toFixed(0)} °C · CH₄ ${fmt(r.FCH4)} · H₂ ${fmt(r.FH2)} sccm · ${r.tG.toFixed(0)} min</td>` +
    `<td class="n">${Number.isFinite(run.out.cov) ? (100 * run.out.cov).toFixed(2) + ' %' : run.out.status}</td><td class="n">${Number.isFinite(run.out.d) ? run.out.d.toFixed(0) + ' µm' : ''}</td>` +
    `<td>${ok ? '<span class="ok">✓ goal</span>' : ''}</td></tr>`);
  tb.lastElementChild?.scrollIntoView({block: 'nearest'});
}

function showCard(best: any) {
  final = best;
  const card = $('#recipe-card');
  $('#refine').hidden = !(best?.recipe && (lastWeights ?? surrogate.weights));
  if (!best?.recipe) { card.hidden = true; return; }
  const r = best.recipe;
  card.hidden = false;
  card.innerHTML = `<b>Best verified recipe</b><div class="recipe-line">${C(r.T).toFixed(0)} °C · CH₄ ${fmt(r.FCH4)} sccm · H₂ ${fmt(r.FH2)} sccm · <b>${r.tG.toFixed(1)} min</b></div>` +
    `<div class="hint">Full twin: coverage ${(100 * best.out.cov).toFixed(2)} %, domain ${best.out.d.toFixed(0)} µm</div><a class="button primary" href="#/simulate" id="use-recipe">Use this recipe → ②</a>`;
  $('#use-recipe').addEventListener('click', () => {
    setRecipeField('Tgrowth', +C(r.T).toFixed(1)); setRecipeField('FCH4Growth', +r.FCH4.toFixed(3)); setRecipeField('FH2Growth', +r.FH2.toFixed(1)); setRecipeField('tGrowth', +r.tG.toFixed(1));
    setTimeout(runFurnace, 50);
  });
}

async function start() {
  if (busy) return;
  busy = true;
  $<HTMLButtonElement>('#design').disabled = true;
  $('#al-runs').innerHTML = '';
  liveCurve = []; renderChart(); showCard(undefined);
  const g = goal();
  const t0 = performance.now();
  try {
    if (speed === 'replay') await replay(g); else await live(g);
    const best = final;
    const s = ((performance.now() - t0) / 1000).toFixed(0);
    setStatus(best?.recipe ? `Goal met: ${best.recipe.tG.toFixed(1)} min growth, verified in the full twin (${s} s)` : `Goal not met in ${BUDGET} twin runs (${s} s)`);
    markDone('design');
  } catch (e) { setStatus(String((e as Error).message ?? e).slice(0, 300), 'error'); }
  finally { busy = false; $<HTMLButtonElement>('#design').disabled = false; }
}

/** Animate a search recorded headlessly by scripts/al-benchmark.mjs (same seeds, same numbers). */
async function replay(g: {covTarget: number; dTarget: number}) {
  const rec = al?.searches?.find((s: any) => s.mode === startMode && s.seed === 1);
  if (!rec) throw new Error('No recorded search in this build: use Live');
  if (Math.abs(g.covTarget - al.goal.covTarget) > 1e-9 || Math.abs(g.dTarget - al.goal.dTarget) > 1e-9) setStatus(`Replay shows the recorded goal (${100 * al.goal.covTarget} %, ${al.goal.dTarget} µm); use Live for other goals`);
  $('#design-status').textContent = `Replaying ${startMode} search, seed 1 (recorded headlessly with the same WASM build)`;
  let best: any;
  for (const [i, run] of rec.runs.entries()) {
    await new Promise(r => setTimeout(r, 350));
    liveCurve.push(rec.curve[i]);
    if (Number.isFinite(run.out.cov) && meetsGoal(al.goal, run.out) && (!best || run.recipe.tG < best.recipe.tG)) best = run;
    addRow(run, i + 1, best); renderChart();
  }
  lastWeights = rec.weights; // recorded searches carry no weights; refine then uses the Learn step's surrogate
  showCard(rec.final?.recipe ? rec.final : best);
}

/** Run the search here: ActiveLearningStep compiled once, then one round per pick; every pick through the twin. */
async function live(g: {covTarget: number; dTarget: number}) {
  await sim.ready;
  setStatus('Compiling Surrogate.ActiveLearningStep and AcquireNext (once per page)…', 'busy');
  const a = await sim.openSession('al', 'CVDLab.Surrogate.ActiveLearningStep', sources(), {});
  const b = await sim.openSession('acq', 'CVDLab.Surrogate.AcquireNext', sources(), sessionParams(g));
  $('#design-status').textContent = `Sessions compiled in ${((a.compileMs + b.compileMs) / 1000).toFixed(0)} s; every round from here reuses them.`;
  const res = await search({
    mode: startMode, seed: 1, goal: g, stored: stored.map(r => ({recipe: r.recipe, out: r.out})),
    train: async (inputs: [string, number][], {iters, used}: {iters: number; used: Set<number>}) => {
      setStatus(`Training the surrogate (${iters} Adam iterations) and scoring 2000 candidates…`, 'busy');
      const t = roundResult((await sim.sessionRound('al', inputs, iters + 2, roundOutputs)).values);
      const q = await sim.sessionRound('acq', acquireInputs(t.w, used), 1, acquireOutputs);
      return {...t, ...q.values};
    },
    twin: async (recipe: any) => { setStatus(`Twin run: ${C(recipe.T).toFixed(0)} °C, CH₄ ${fmt(recipe.FCH4)}, H₂ ${fmt(recipe.FH2)} sccm, ${recipe.tG.toFixed(0)} min`, 'busy'); return twinForRecipe(recipe); },
    onEvent: (e: any) => {
      if (e.type === 'twin-done') { liveCurve.push(e.best.tG); addRow(e.run, e.n, e.best); renderChart(); if (e.best.recipe) showCard(e.best); }
    },
  });
  lastWeights = res.weights;
  surrogate.weights = res.weights ?? surrogate.weights;
  showCard(res.final?.recipe ? res.final : undefined);
}

// ---- refine: gradients through the networks from the best verified recipe, then one twin run -----
let lastWeights: number[] | undefined;
async function refine() {
  const w = lastWeights ?? surrogate.weights;
  if (!w || !final?.recipe) return;
  const btn = $<HTMLButtonElement>('#refine'); btn.disabled = true;
  const g = goal(), r = final.recipe;
  const z = [(r.T - SPACE.T.lo) / (SPACE.T.hi - SPACE.T.lo), (Math.log10(r.FCH4) - SPACE.logFCH4.lo) / (SPACE.logFCH4.hi - SPACE.logFCH4.lo), (r.FH2 - SPACE.FH2.lo) / (SPACE.FH2.hi - SPACE.FH2.lo), (r.tG - SPACE.tG.lo) / (SPACE.tG.hi - SPACE.tG.lo)];
  const params: Record<string, number> = {covTarget: g.covTarget, dTarget: g.dTarget};
  w.forEach((v, i) => { params[`w[${i + 1}]`] = v; });
  z.forEach((v, i) => { params[`zStart[${i + 1}]`] = v; });
  try {
    setStatus('Compiling Design.OptimizeRecipeSurrogate…', 'busy');
    const o = await sim.run('CVDLab.Design.OptimizeRecipeSurrogate', sources(), {tEnd: 300, frame: 300, parameters: params, keep: ['Tgrowth', 'FCH4', 'FH2', 'tGrowth', 'covBest', 'dBest']});
    const rec = {T: lastValue(o, 'Tgrowth'), FCH4: lastValue(o, 'FCH4'), FH2: lastValue(o, 'FH2'), tG: lastValue(o, 'tGrowth')};
    setStatus(`Surrogate proposes ${rec.tG.toFixed(1)} min (predicted ${(100 * lastValue(o, 'covBest')).toFixed(2)} %, ${lastValue(o, 'dBest').toFixed(0)} µm); verifying in the twin…`, 'busy');
    const out = await twinForRecipe(rec);
    const run = {recipe: rec, out, how: 'refined (surrogate gradient)'};
    addRow(run, $('#al-runs').querySelectorAll('tr').length, undefined);
    const ok = Number.isFinite(out.cov) && meetsGoal(g, out);
    if (ok && rec.tG < final.recipe.tG) showCard({recipe: rec, out});
    setStatus(ok ? (rec.tG < r.tG ? `Refined: ${rec.tG.toFixed(1)} min, verified in the twin (was ${r.tG.toFixed(1)} min)` : 'Refined recipe meets the goal but is not shorter') : `Refined recipe misses the goal in the twin (${(100 * out.cov).toFixed(2)} %, ${out.d.toFixed(0)} µm): the surrogate is extrapolating`);
  } catch (e) { setStatus(String((e as Error).message ?? e).slice(0, 300), 'error'); }
  finally { btn.disabled = false; }
}

// ---- reference: the physics-march optimizer with twin-in-the-loop target correction --------------
async function physicsMarch() {
  const btn = $<HTMLButtonElement>('#physics-design'); btn.disabled = true;
  const g = goal();
  const r = recipeInputs();
  // The kinetics chosen in step ④ (e.g. Li-calibrated) drive both the optimizer and the twin.
  const fixed = {FH2: r.FH2Growth, FAr: r.FAr, P: r.P, Tmax: 1333.15, tGmax: 240, ...thetaOverrides()};
  const passes: any[] = [];
  let targets = {...g};
  try {
    await sim.ready;
    for (let pass = 1; pass <= maxPasses; pass++) {
      setStatus(`Physics march, pass ${pass}: optimizing in Modelica…`, 'busy');
      const o = await sim.run('CVDLab.Design.OptimizeRecipe', sources(), {tEnd: 1500, frame: 1500, parameters: {...fixed, ...targets}, keep: ['Tgrowth', 'FCH4', 'tGrowth', 'covBest', 'dBest']});
      const best = {T: lastValue(o, 'Tgrowth'), FCH4: lastValue(o, 'FCH4'), tGrowth: lastValue(o, 'tGrowth'), cov: lastValue(o, 'covBest'), d: lastValue(o, 'dBest')};
      setStatus(`Physics march, pass ${pass}: verifying in the full twin…`, 'busy');
      const rr = {...r, Tgrowth: C(best.T), FCH4Growth: best.FCH4, tGrowth: best.tGrowth, tCool: 2};
      const {parameters, tEnd, tGrowthStart} = modelParameters(rr);
      const tw = await sim.run(project_experiment(), sources(), {tEnd, frame: 60, parameters: {...parameters, ...recipeOverrides(best)}, keep: ['coverage', 'domainSize', 'foilT']});
      const t = times(tw), fT = series(tw, 'foilT').filter((_, i) => t[i] >= tGrowthStart && t[i] <= tGrowthStart + best.tGrowth * 60);
      const twin = {cov: lastValue(tw, 'coverage'), d: lastValue(tw, 'domainSize'), foilT: fT.reduce((a, b) => a + b, 0) / Math.max(fT.length, 1)};
      passes.push({pass, targets, best, twin});
      renderPasses(passes, g);
      if (meetsGoal(g, twin)) break;
      targets = nextTargets(g, targets, twin);
    }
    setStatus(`Physics march (${kineticsLabel[project.kinetics]}): ${meetsGoal(g, passes.at(-1).twin) ? 'goal met' : 'goal not met'} after ${passes.length} twin run${passes.length > 1 ? 's' : ''}`);
  } catch (e) { setStatus(String((e as Error).message ?? e).slice(0, 300), 'error'); }
  finally { btn.disabled = false; }
}
const project_experiment = () => 'CVDLab.Examples.StandardRecipe';
function renderPasses(passes: any[], g: any) {
  const pct = (c: number) => `${(100 * c).toFixed(2)} %`;
  $('#design-table').innerHTML = '<tr><th>Pass</th><th>Recipe</th><th>Predicted</th><th>Full twin</th></tr>' + passes.map(p =>
    `<tr><td>${p.pass}</td><td class="n">${C(p.best.T).toFixed(0)} °C · CH₄ ${p.best.FCH4.toFixed(2)} · ${p.best.tGrowth.toFixed(1)} min</td><td class="n">${pct(p.best.cov)}, ${p.best.d.toFixed(0)} µm</td>` +
    `<td class="n">${pct(p.twin.cov)}, ${p.twin.d.toFixed(0)} µm ${meetsGoal(g, p.twin) ? '<span class="ok">✓</span>' : ''}</td></tr>`).join('');
}
