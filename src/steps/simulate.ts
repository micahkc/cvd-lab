// ② Simulate: the full twin in the browser, 3D view, synced charts with process-phase bands.
import {$, $$, C, color, project, sources, sim, setStatus, thetaOverrides, kineticsLabel, markDone, changed} from '../app';
import {RunResult, series, times} from '../sim-client';
import {Chart, Series, fmt} from '../plot';
import {FurnaceScene} from '../scene';
import {RECIPES, recipeValues, recipeDescription} from '../recipes';
import {openSource} from '../source-pane';
// @ts-ignore shared plain-JS module
import {twinRun, twinOutputs} from '../surrogate-space.js';

const GEOM = {n: 10, nEnd: 2, nPerZone: 2, nS: 2, substrateFirst: 5};
const mins = (r: RunResult) => times(r).map(t => t / 60);
const zoneColors = ['--series-1', '--series-2', '--series-3'];
const KEEP = ['recipe.Tset', 'recipe.phase', 'Ttc', 'heater1.P', 'heater2.P', 'heater3.P', 'furnace.Th', 'furnace.Tq', 'foil.Ts',
  'growth.coverage', 'growth.domainSize', 'growth.N', 'gas.pCH4', 'gas.pH2', 'mfcCH4.flow_', 'mfcH2.flow_', 'mfcAr.flow_',
  'coverage', 'domainSize', 'foilT', 'heaterPower', 'energyResidual'];
const phases = ['', 'ramp', 'H₂ anneal', 'growth', 'cool-down'];

let scene: FurnaceScene | undefined;
let charts: Chart[] = [];
let cTemp: Chart, cCov: Chart, cFoil: Chart, cDom: Chart, cPower: Chart, cGas: Chart;
export let furnaceRun: RunResult | undefined;
let frameIndex = 0, playing = false, running = false;

export function recipeInputs(): Record<string, number> {
  const v: Record<string, number> = {};
  for (const el of $$<HTMLInputElement>('[data-p]')) v[el.dataset.p!] = +el.value;
  return v;
}
export function setRecipeField(k: string, v: number) { const el = $<HTMLInputElement>(`[data-p="${k}"]`); if (el) el.value = String(v); renderRecipeState(); }

// ---- recipes: each is a model in CVDLab.Examples; the form starts from its values -----------------
let base: Record<string, number> = {};
const short = (m: string) => m.replace('CVDLab.', '');
const FIELD_NAMES: Record<string, string> = {Tgrowth: 'growth T', tGrowth: 'growth time', FCH4Growth: 'CH₄', FH2Growth: 'H₂', ramp: 'ramp', tAnneal: 'anneal time', FH2Anneal: 'anneal H₂', FAr: 'Ar', P: 'pressure'};
const fieldName = (k: string) => FIELD_NAMES[k] ?? k.replace(/^health(\d)$/, 'zone $1 health').replace(/^dTzone\[(\d)\]$/, 'zone $1 offset');

/** Form fields that differ from the selected recipe's Modelica. */
function edits(): string[] {
  const r = recipeInputs();
  return Object.keys(base).filter(k => r[k] !== undefined && Math.abs(r[k] - base[k]) > 1e-9 * Math.max(1, Math.abs(base[k])));
}

export function selectRecipe(model: string, keepForm = false) {
  if (!RECIPES.includes(model)) model = RECIPES[0];
  project.experiment = model;
  base = recipeValues(model);
  if (!keepForm) for (const [k, v] of Object.entries(base)) setRecipeField(k, v);
  if ((location.hash || '#/simulate') === '#/simulate') openSource(model);
  renderRecipeState();
}

function renderRecipeState() {
  if (running) $('#run').textContent = requestKey() === runningKey ? 'Stop' : 'Simulate this instead';
  for (const b of $$<HTMLElement>('#recipes .recipe-card')) b.setAttribute('aria-checked', String(b.dataset.model === project.experiment));
  const e = edits();
  $('#recipe-edits').innerHTML = e.length
    ? `Changed from <code>${short(project.experiment)}</code>: ${e.map(fieldName).join(', ')} · <button class="linkish" id="reset-recipe">reset</button>`
    : '';
  $('#reset-recipe')?.addEventListener('click', () => selectRecipe(project.experiment));
}

export function modelParameters(r: Record<string, number>): {parameters: Record<string, number>; tEnd: number; tGrowthStart: number} {
  const p: Record<string, number> = {
    'recipe.Tgrowth': r.Tgrowth + 273.15, 'recipe.ramp': r.ramp, 'recipe.tAnneal': r.tAnneal * 60, 'recipe.tGrowth': r.tGrowth * 60,
    'recipe.P': r.P, 'recipe.FCH4Growth': r.FCH4Growth, 'recipe.FH2Growth': r.FH2Growth, 'recipe.FH2Anneal': r.FH2Anneal, 'recipe.FAr': r.FAr,
    'recipe.dTzone[1]': r['dTzone[1]'], 'recipe.dTzone[2]': r['dTzone[2]'], 'recipe.dTzone[3]': r['dTzone[3]'], ...thetaOverrides(),
  };
  for (const z of [1, 2, 3]) p[`zoneHealth[${z}]`] = r[`health${z}`] / 100;
  const tGrowthStart = (r.Tgrowth + 273.15 - 298.15) / (r.ramp / 60) + r.tAnneal * 60;
  return {parameters: p, tEnd: tGrowthStart + (r.tGrowth + r.tCool) * 60, tGrowthStart};
}

function phaseRegions(r: RunResult) {
  const t = mins(r), ph = series(r, 'recipe.phase').map(Math.round);
  const out: {x0: number; x1: number; label: string}[] = [];
  let start = 0;
  for (let i = 1; i <= t.length; i++) if (i === t.length || ph[i] !== ph[start]) { if (ph[start] >= 2) out.push({x0: t[start], x1: t[Math.min(i, t.length - 1)], label: phases[ph[start]]}); start = i; }
  return out;
}

function hover(x: number | undefined, from: Chart) {
  for (const c of charts) if (c !== from) c.setHover(x);
  if (x !== undefined && furnaceRun) {
    const t = mins(furnaceRun);
    let i = t.findIndex(v => v >= x); if (i < 0) i = t.length - 1;
    play(false); showFrame(i); $<HTMLInputElement>('#scrub').value = String(i);
  }
}

export function initSimulate() {
  scene = new FurnaceScene($('#scene'), GEOM.n, GEOM.nEnd, GEOM.nPerZone, GEOM.nS, GEOM.substrateFirst);
  const mk = (parent: HTMLElement, title: string, yLabel: string, extra = {}) => {
    const c: Chart = new Chart(parent, {title, yLabel, xLabel: 'min', height: 190, onHover: x => hover(x, c), ...extra});
    charts.push(c); return c;
  };
  const main = $('#furnace-charts'), more = $('#furnace-charts-more');
  cTemp = mk(main, 'Zone thermocouples vs setpoint', '°C');
  cCov = mk(main, 'Graphene coverage of the foil', '%', {yMin: 0, yMax: 100});
  cFoil = mk(main, 'Foil temperature along the foil', '°C');
  cDom = mk(more, 'Domain size (equivalent-circle diameter)', 'µm', {yMin: 0});
  cPower = mk(more, 'Heater power', 'W', {yMin: 0});
  cGas = mk(more, 'Partial pressure over the foil', 'Pa', {yMin: 0});

  $('#play').addEventListener('click', () => play());
  $('#scrub').addEventListener('input', e => { play(false); showFrame(+(e.target as HTMLInputElement).value); });
  $('#run').addEventListener('click', runFurnace);
  $('#recipes').innerHTML = RECIPES.map(m => `<button class="recipe-card" role="radio" data-model="${m}"><b>${m.split('.').at(-1)!.replace(/([a-z])([A-Z])/g, '$1 $2')}</b><span>${recipeDescription(m)}</span></button>`).join('');
  for (const b of $$<HTMLButtonElement>('#recipes .recipe-card')) b.addEventListener('click', () => selectRecipe(b.dataset.model!));
  for (const el of $$<HTMLInputElement>('[data-p]')) el.addEventListener('input', renderRecipeState);
  requestAnimationFrame(tick);
  refreshKineticsLine();
}

export function applyRecipeToForm() {
  selectRecipe(project.experiment);
  for (const el of $$<HTMLInputElement>('[data-p]')) if (project.recipe[el.dataset.p!] !== undefined) el.value = String(project.recipe[el.dataset.p!]);
  renderRecipeState();
  refreshKineticsLine();
}

export function refreshKineticsLine() {
  const transferred = project.kinetics === 'rein';
  $('#kinetics-line').innerHTML = `Kinetics: <b>${kineticsLabel[project.kinetics]}</b> · <a href="#/calibrate">change in ④</a>` +
    (transferred ? ' <span class="chip warn" title="Fitted on liquid Cu at 200 mbar; the twin is solid Cu at 50 Pa">transferred kinetics</span>' : '');
}

let inFlight: Promise<void> | undefined;
let runningKey = '';
const requestKey = () => JSON.stringify([project.experiment, recipeInputs(), project.edits]);
/**
 * Simulate the selected recipe. While a run is going: the same request stops it; a different recipe or
 * changed fields replace it, so the button never leaves an older recipe's result on screen.
 */
export async function runFurnace(): Promise<void> {
  if (running) {
    const replace = requestKey() !== runningKey;
    sim.cancel();
    await inFlight;
    if (!replace) return;
  }
  runningKey = requestKey();
  inFlight = runNow();
  return inFlight;
}

async function runNow() {
  // Pick up edits to the recipe's Modelica: fields still at the old recipe value follow the source.
  const model = project.experiment, now = recipeValues(model);
  for (const [k, v] of Object.entries(now)) if (!edits().includes(k)) setRecipeField(k, v);
  base = now; renderRecipeState();
  const r = recipeInputs();
  project.recipe = r;
  const {parameters, tEnd} = modelParameters(r);
  const changedFields = edits();
  $('#run-label').innerHTML = `Running <code>${short(model)}</code>${changedFields.length ? ` with your changes (${changedFields.map(fieldName).join(', ')})` : ''}`;
  // The view only ever shows the newest simulation: drop the previous result before this one starts.
  play(false); furnaceRun = undefined; frameIndex = 0;
  for (const c of charts) c.setSeries([]);
  $('#summary').innerHTML = ''; $('#overlay').innerHTML = '';
  const scrub = $<HTMLInputElement>('#scrub'); scrub.max = '0'; scrub.value = '0'; $('#clock').textContent = '0:00';
  running = true; $('#run').textContent = 'Stop';
  setStatus(`Compiling ${short(model)} with Rumoca…`, 'busy');
  const t0 = performance.now();
  try {
    await sim.ready;
    furnaceRun = await sim.run(model, sources(), {tEnd, frame: 30, parameters, keep: KEEP}, {
      onStart: res => { furnaceRun = res; setStatus(`Compiled in ${(res.compileMs / 1000).toFixed(1)} s · simulating`, 'busy'); },
      onFrames: res => { furnaceRun = res; frameIndex = res.frames.length - 1; renderFurnace(true); },
    });
    const res = furnaceRun;
    setStatus(`Twin ran ${fmt(tEnd / 3600)} h of process in ${((performance.now() - t0) / 1000).toFixed(1)} s (compile ${(res.compileMs / 1000).toFixed(1)} s)`);
    $('#run-label').innerHTML = $('#run-label').innerHTML.replace(/^Running/, 'Result of');
    frameIndex = 0; renderFurnace(false); play(true);
    markDone('simulate');
    changed();
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    setStatus(msg === 'cancelled' ? 'Stopped' : msg.slice(0, 400), msg === 'cancelled' ? '' : 'error');
    $('#run-label').innerHTML = $('#run-label').innerHTML.replace(/^Running/, msg === 'cancelled' ? 'Stopped' : 'Failed:');
  } finally { running = false; $('#run').textContent = 'Simulate'; }
}

function at(name: string, i = frameIndex) { const k = furnaceRun?.index.get(name); return k === undefined ? NaN : furnaceRun!.frames[i][k]; }

function renderFurnace(live: boolean) {
  const r = furnaceRun; if (!r) return;
  const t = mins(r);
  const s = (n: string) => series(r, n);
  const z = [1, 2, 3];
  const regions = phaseRegions(r);
  for (const c of charts) c.setOptions({regions});
  cTemp.setSeries([
    {name: 'Setpoint', x: t, y: s('recipe.Tset[2]').map(C), color: color('--neutral'), dash: [5, 4]},
    ...z.map(k => ({name: `Zone ${k}`, x: t, y: s(`Ttc[${k}]`).map(C), color: color(zoneColors[k - 1])})),
  ]);
  cPower.setSeries(z.map(k => ({name: `Zone ${k}`, x: t, y: s(`heater${k}.P`), color: color(zoneColors[k - 1])})));
  const foil = (n: string, f = (v: number) => v): Series[] => [0, 1].map(j => ({name: j === 0 ? 'Upstream half' : 'Downstream half', x: t, y: s(`${n}[${j + 1}]`).map(f), color: color(zoneColors[j])}));
  cCov.setSeries(foil('growth.coverage', v => v * 100));
  cDom.setSeries(foil('growth.domainSize'));
  cFoil.setSeries(foil('foil.Ts', C));
  const fc = GEOM.substrateFirst;
  cGas.setSeries([
    {name: 'H₂', x: t, y: s(`gas.pH2[${fc}]`), color: color('--series-1')},
    {name: 'CH₄', x: t, y: s(`gas.pCH4[${fc}]`), color: color('--series-2')},
  ]);
  const scrub = $<HTMLInputElement>('#scrub');
  scrub.max = String(r.frames.length - 1);
  if (live) scrub.value = String(frameIndex);
  showFrame(frameIndex);
}

function showFrame(i: number) {
  const r = furnaceRun; if (!r || !scene) return;
  frameIndex = Math.max(0, Math.min(r.frames.length - 1, i));
  const t = r.frames[frameIndex][0];
  for (const c of charts) c.setCursor(t / 60);
  scene.update({
    Th: Array.from({length: GEOM.n}, (_, k) => at(`furnace.Th[${k + 1}]`)),
    Tq: Array.from({length: GEOM.n}, (_, k) => at(`furnace.Tq[${k + 1}]`)),
    coverage: Array.from({length: GEOM.nS}, (_, j) => at(`growth.coverage[${j + 1}]`)),
    foilT: Array.from({length: GEOM.nS}, (_, j) => at(`foil.Ts[${j + 1}]`)),
    flow: at('mfcCH4.flow_') + at('mfcH2.flow_') + at('mfcAr.flow_'), ch4: at('mfcCH4.flow_'),
    zoneP: [1, 2, 3].map(k => at(`heater${k}.P`)),
  });
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60);
  $('#clock').textContent = `${h}:${String(m).padStart(2, '0')} h`;
  $('#phase').textContent = phases[Math.round(at('recipe.phase'))] ?? '';
  $('#overlay').innerHTML = [
    ['Foil', `${fmt(C(at('foilT')))} °C`], ['Heaters', `${fmt(at('heaterPower'))} W`],
    ['CH₄ / H₂', `${fmt(at('mfcCH4.flow_'))} / ${fmt(at('mfcH2.flow_'))} sccm`],
    ['Coverage', `${fmt(100 * at('coverage'))} %`], ['Domains', `${fmt(at('growth.N[1]'))} /mm²`],
  ].map(([k, v]) => `<span>${k}</span><b>${v}</b>`).join('');
  const last = r.frames.length - 1;
  const worst = Math.max(...series(r, 'energyResidual').map(Math.abs));
  $('#summary').innerHTML = [
    ['Final coverage', `${fmt(100 * at('coverage', last))} %`],
    ['Domain size', `${fmt(at('domainSize', last))} µm`],
    ['Nuclei density', `${fmt(at('growth.N[1]', last))} /mm²`],
    ['Energy balance', `${worst.toExponential(0)} W`],
  ].map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`).join('');
}

function play(on = !playing) {
  playing = on; $('#play').textContent = playing ? '❚❚' : '▶';
  if (playing && furnaceRun && frameIndex >= furnaceRun.frames.length - 1) frameIndex = 0;
}
let lastTick = 0;
function tick(now: number) {
  if (playing && furnaceRun && !running && now - lastTick > 33) {
    lastTick = now;
    if (frameIndex >= furnaceRun.frames.length - 1) play(false);
    else { showFrame(frameIndex + 1); $<HTMLInputElement>('#scrub').value = String(frameIndex); }
  }
  requestAnimationFrame(tick);
}

/**
 * One twin run for a surrogate recipe {T [K], FCH4, FH2, tG [min]}: exactly what scripts/twin-run.mjs does
 * headless (same overrides, output interval and retries), so the browser and the benchmark agree.
 */
export async function twinForRecipe(rec: {T: number; FCH4: number; FH2: number; tG: number}) {
  const {overrides, tGrowthStart, tEnd} = twinRun(rec);
  let err = '';
  for (const [attempt, dt] of [60, 45, 90].entries()) {
    try {
      const res = await sim.run('CVDLab.Examples.StandardRecipe', sources(), {tEnd, frame: dt, parameters: overrides, keep: ['coverage', 'domainSize', 'foilT', 'growth.coverage']});
      const t = times(res);
      const get = (n: string) => series(res, n);
      return {...twinOutputs(t, get, tGrowthStart, tGrowthStart + rec.tG * 60), status: attempt ? 'retried' : 'ok', ms: (res.runMs ?? 0) + res.compileMs};
    } catch (e) { err = String((e as Error).message ?? e).split('\n')[0].slice(0, 160); if (err === 'cancelled') throw e; }
  }
  return {cov: NaN, d: NaN, foilT: NaN, covSpread: NaN, status: 'failed: ' + err, ms: 0};
}
