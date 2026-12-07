import './style.css';
import bundle from './generated/bundle.json';
import {Simulator, RunResult, series, times, lastValue} from './sim-client';
import {Chart, Series, fmt} from './plot';
import {FurnaceScene} from './scene';
import {nextTargets, meetsGoal, recipeOverrides, maxPasses} from './design-loop.js';

// ---------------------------------------------------------------------------------------------
// Project state: edited Modelica sources, recipe inputs, kinetics choice, last calibration.
// ---------------------------------------------------------------------------------------------
const STORAGE = 'cvd-lab-project-v1';
interface Project { version: 1; edits: Record<string, string>; recipe: Record<string, number>; kinetics: 'prior' | 'calibrated'; calibratedTheta?: number[]; experiment: string }
const shipped: Record<string, string> = bundle.models;
const defaults = (): Project => ({version: 1, edits: {}, recipe: {}, kinetics: 'prior', experiment: 'CVDLab.Examples.StandardRecipe'});
let project: Project = (() => { try { return {...defaults(), ...JSON.parse(localStorage.getItem(STORAGE) ?? '{}')}; } catch { return defaults(); } })();
const sources = () => ({...shipped, ...project.edits});

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const $$ = <T extends HTMLElement = HTMLElement>(sel: string) => [...document.querySelectorAll(sel)] as T[];
const statusEl = $('#status');
const setStatus = (text: string, kind: '' | 'busy' | 'error' = '') => { statusEl.textContent = text; statusEl.className = 'status ' + kind; };
const color = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

const sim = new Simulator(new URL(import.meta.env.BASE_URL, location.href).href);
sim.ready.then(r => setStatus(`Rumoca ${r.version} (${r.commit}) ready`)).catch(e => setStatus(String(e), 'error'));

// ---------------------------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------------------------
let editorLoaded = false;
for (const b of $$('.tabs button')) b.addEventListener('click', () => {
  for (const x of $$('.tabs button')) x.setAttribute('aria-selected', String(x === b));
  for (const p of $$('.tab-panel')) p.hidden = p.id !== `tab-${b.dataset.tab}`;
  if (b.dataset.tab === 'editor' && !editorLoaded) { editorLoaded = true; import('./editor').then(m => m.mountEditor(editorApi)); }
  if (b.dataset.tab === 'twin' && !twinRan) runValidation(true);
  window.dispatchEvent(new Event('resize'));
});

// ---------------------------------------------------------------------------------------------
// Furnace tab
// ---------------------------------------------------------------------------------------------
const GEOM = {n: 10, nEnd: 2, nPerZone: 2, nS: 2, substrateFirst: 5};
const scene = new FurnaceScene($('#scene'), GEOM.n, GEOM.nEnd, GEOM.nPerZone, GEOM.nS, GEOM.substrateFirst);
const C = (k: number) => k - 273.15;
const minutes = (s: number) => `${Math.floor(s / 60)}`;
const charts = $('#furnace-charts');
const zoneColors = ['--series-1', '--series-2', '--series-3'];
const cTemp = new Chart(charts, {title: 'Zone thermocouples vs setpoint', yLabel: '°C', xLabel: 'min', xFormat: x => minutes(x)});
const cPower = new Chart(charts, {title: 'Heater power', yLabel: 'W', xLabel: 'min', xFormat: x => minutes(x), yMin: 0});
const cCov = new Chart(charts, {title: 'Graphene coverage of the foil', yLabel: '%', xLabel: 'min', xFormat: x => minutes(x), yMin: 0, yMax: 100});
const cDom = new Chart(charts, {title: 'Domain size (equivalent-circle diameter)', yLabel: 'µm', xLabel: 'min', xFormat: x => minutes(x), yMin: 0});
const cGas = new Chart(charts, {title: 'Partial pressure over the foil', yLabel: 'Pa', xLabel: 'min', xFormat: x => minutes(x), yMin: 0});
const cFoil = new Chart(charts, {title: 'Foil temperature along the foil', yLabel: '°C', xLabel: 'min', xFormat: x => minutes(x)});
const furnaceCharts = [cTemp, cPower, cCov, cDom, cGas, cFoil];

const KEEP = ['recipe.Tset', 'recipe.phase', 'Ttc', 'heater1.P', 'heater2.P', 'heater3.P', 'furnace.Th', 'furnace.Tq', 'foil.Ts',
  'growth.coverage', 'growth.domainSize', 'growth.N', 'growth.v', 'gas.pCH4', 'gas.pH2', 'mfcCH4.flow_', 'mfcH2.flow_', 'mfcAr.flow_',
  'coverage', 'domainSize', 'foilT', 'heaterPower', 'energyResidual'];
let furnaceRun: RunResult | undefined;
let frameIndex = 0, playing = false, running = false;

function recipeInputs(): Record<string, number> {
  const v: Record<string, number> = {};
  for (const el of $$<HTMLInputElement>('[data-p]')) v[el.dataset.p!] = +el.value;
  return v;
}
function applyRecipeToForm() {
  for (const el of $$<HTMLInputElement>('[data-p]')) if (project.recipe[el.dataset.p!] !== undefined) el.value = String(project.recipe[el.dataset.p!]);
  $<HTMLSelectElement>('#experiment').value = project.experiment;
  refreshKineticsChoice();
}
function modelParameters(r: Record<string, number>): {parameters: Record<string, number>; tEnd: number} {
  const p: Record<string, number> = {
    'recipe.Tgrowth': r.Tgrowth + 273.15, 'recipe.ramp': r.ramp, 'recipe.tAnneal': r.tAnneal * 60, 'recipe.tGrowth': r.tGrowth * 60,
    'recipe.P': r.P, 'recipe.FCH4Growth': r.FCH4Growth, 'recipe.FH2Growth': r.FH2Growth, 'recipe.FH2Anneal': r.FH2Anneal, 'recipe.FAr': r.FAr,
    'recipe.dTzone[1]': r['dTzone[1]'], 'recipe.dTzone[2]': r['dTzone[2]'], 'recipe.dTzone[3]': r['dTzone[3]'],
  };
  // Zone health: the ColdZoneFailure example sets its own; the form overrides only if changed from 100 %.
  for (const z of [1, 2, 3]) if (r[`health${z}`] !== 100 || project.experiment === 'CVDLab.Examples.StandardRecipe') p[`zoneHealth[${z}]`] = r[`health${z}`] / 100;
  if (project.kinetics === 'calibrated' && project.calibratedTheta) project.calibratedTheta.forEach((v, i) => { p[`theta[${i + 1}]`] = v; });
  const tEnd = (r.Tgrowth + 273.15 - 298.15) / (r.ramp / 60) + (r.tAnneal + r.tGrowth + r.tCool) * 60;
  return {parameters: p, tEnd};
}

async function runFurnace() {
  if (running) { sim.cancel(); return; }
  const r = recipeInputs();
  project.recipe = r;
  project.experiment = $<HTMLSelectElement>('#experiment').value;
  const {parameters, tEnd} = modelParameters(r);
  running = true; $('#run').textContent = 'Stop';
  setStatus('Compiling the twin with Rumoca…', 'busy');
  const t0 = performance.now();
  try {
    await sim.ready;
    furnaceRun = await sim.run(project.experiment, sources(), {tEnd, frame: 30, parameters, keep: KEEP}, {
      onStart: res => { furnaceRun = res; setStatus(`Compiled in ${(res.compileMs / 1000).toFixed(1)} s · simulating…`, 'busy'); },
      onFrames: res => { furnaceRun = res; frameIndex = res.frames.length - 1; renderFurnace(true); },
    });
    const res = furnaceRun;
    setStatus(`Twin ran ${fmt(tEnd / 3600)} h of process in ${((performance.now() - t0) / 1000).toFixed(1)} s (compile ${(res.compileMs / 1000).toFixed(1)} s) · Rumoca WASM`);
    frameIndex = 0; renderFurnace(false); play(true);
  } catch (e) {
    const msg = String((e as Error).message ?? e);
    setStatus(msg === 'cancelled' ? 'Stopped' : msg.slice(0, 400), msg === 'cancelled' ? '' : 'error');
  } finally { running = false; $('#run').textContent = 'Run'; }
}

function at(name: string, i = frameIndex) { const k = furnaceRun?.index.get(name); return k === undefined ? NaN : furnaceRun!.frames[i][k]; }
const phases = ['', 'ramp', 'H₂ anneal', 'growth', 'cool-down'];

function renderFurnace(live: boolean) {
  const r = furnaceRun; if (!r) return;
  const t = times(r);
  const s = (n: string) => series(r, n);
  const z = [1, 2, 3];
  cTemp.setSeries([
    {name: 'Setpoint', x: t, y: s('recipe.Tset[2]').map(C), color: color('--neutral'), dash: [5, 4]},
    ...z.map(k => ({name: `Zone ${k}`, x: t, y: s(`Ttc[${k}]`).map(C), color: color(zoneColors[k - 1])})),
  ]);
  cPower.setSeries(z.map(k => ({name: `Zone ${k}`, x: t, y: s(`heater${k}.P`), color: color(zoneColors[k - 1])})));
  const foilNames = Array.from({length: GEOM.nS}, (_, j) => j);
  const foilSeries = (n: string, f = (v: number) => v): Series[] => foilNames.map(j => ({name: j === 0 ? 'Upstream half' : 'Downstream half', x: t, y: s(`${n}[${j + 1}]`).map(f), color: color(zoneColors[j])}));
  cCov.setSeries(foilSeries('growth.coverage', v => v * 100));
  cDom.setSeries(foilSeries('growth.domainSize'));
  cFoil.setSeries(foilSeries('foil.Ts', C));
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
  const r = furnaceRun; if (!r) return;
  frameIndex = Math.max(0, Math.min(r.frames.length - 1, i));
  const t = r.frames[frameIndex][0];
  for (const c of furnaceCharts) c.setCursor(t);
  const Th = Array.from({length: GEOM.n}, (_, k) => at(`furnace.Th[${k + 1}]`));
  const Tq = Array.from({length: GEOM.n}, (_, k) => at(`furnace.Tq[${k + 1}]`));
  scene.update({
    Th, Tq,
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
requestAnimationFrame(tick);
$('#play').addEventListener('click', () => play());
$('#scrub').addEventListener('input', e => { play(false); showFrame(+(e.target as HTMLInputElement).value); });
$('#run').addEventListener('click', runFurnace);
$('#experiment').addEventListener('change', e => {
  project.experiment = (e.target as HTMLSelectElement).value;
  const cold = project.experiment.endsWith('ColdZoneFailure');
  $<HTMLInputElement>('[data-p="health3"]').value = cold ? '35' : '100';
});
for (const el of $$<HTMLInputElement>('input[name=kin]')) el.addEventListener('change', () => { project.kinetics = el.value as Project['kinetics']; });

function refreshKineticsChoice() {
  const cal = $<HTMLInputElement>('input[name=kin][value=calibrated]');
  cal.disabled = !project.calibratedTheta;
  $('#kin-cal-hint').textContent = project.calibratedTheta ? '(liquid Cu, 1368–1456 K: an extrapolation for solid Cu)' : '(run Twin vs. Reality first)';
  if (!project.calibratedTheta) project.kinetics = 'prior';
  $<HTMLInputElement>(`input[name=kin][value=${project.kinetics}]`).checked = true;
  renderParams();
}

/** The kinetic parameter table is read straight from the Modelica source, sources included. */
function renderParams() {
  const src = sources()['CVDLab/Kinetics/package.mo'] ?? '';
  const rows = [...src.matchAll(/constant Real (\w+) = ([-\d.eE]+) "theta\[(\d+)\] ([^"]*)"/g)];
  $('#params').innerHTML = rows.map(m => {
    const [, name, value, idx, desc] = m;
    const tag = /\(literature-derived/.test(desc) ? 'literature' : /\(literature/.test(desc) ? 'literature' : /\(placeholder/.test(desc) ? 'placeholder' : /DFT/.test(desc) ? 'dft' : 'fitted';
    const cal = project.kinetics === 'calibrated' && project.calibratedTheta ? project.calibratedTheta[+idx - 1] : undefined;
    const label = desc.replace(/\s*\(.*$/, '');
    const source = (desc.match(/\((.*)\)\s*$/)?.[1] ?? '').replace(/^(literature|placeholder|literature-derived):?\s*/, '');
    return `<tr><td><span class="tag ${tag}">${tag}</span><b>${name}</b><br><span class="hint">${label}${source ? ` · ${source}` : ''}</span></td><td class="v">${cal !== undefined ? `${fmt(cal)}<br><span class="tag fitted">fitted</span>` : value}</td></tr>`;
  }).join('');
}

// ---------------------------------------------------------------------------------------------
// Twin vs. Reality tab
// ---------------------------------------------------------------------------------------------
const rein = bundle.data.rein2024.rows.map(r => ({T: +r.T_K, ratio: +r['pCH4_pH2_1e-2'], rate: +r.growth_rate_um_per_s, sigma: Math.max(0.05, +r.digitization_uncertainty_um_per_s || 0), source: r.source}));
const TEMPS = [1368, 1399, 1416, 1433, 1456];
const CAL_T = new Set([1368, 1416, 1456]);
const NG = 16;
const panels = new Map<number, Chart>();
for (const T of TEMPS) panels.set(T, new Chart($('#multiples'), {
  title: `${T} K`, badge: CAL_T.has(T) ? 'calibration' : 'held out', yLabel: 'growth rate µm/s', xLabel: 'pCH₄/pH₂ ×10⁻²', height: 200, zeroLine: true,
  xMin: 0, xMax: 3, yMin: -0.5, yMax: 3.6,
}));
for (const T of TEMPS) if (!CAL_T.has(T)) panels.get(T)!.root.querySelector('.badge')!.classList.add('held');
const lossChart = new Chart($('#loss-chart'), {title: 'Training loss (χ² per point, calibration set)', yLabel: 'loss', xLabel: 'iteration', yMin: 0, height: 220});
let twinRun: RunResult | undefined;
let twinRan = false;
const variants = () => Object.fromEntries($$<HTMLInputElement>('[data-variant]').map(c => [c.dataset.variant!, c.checked]));

function renderTwin() {
  const r = twinRun;
  const show = variants();
  const last = r ? r.frames.length - 1 : -1;
  const v = (n: string) => r ? r.frames[last][r.index.get(n)!] : NaN;
  TEMPS.forEach((T, ti) => {
    const pts = rein.filter(p => p.T === T);
    const ser: Series[] = [];
    const grid = Array.from({length: NG}, (_, j) => 0.2 * j);
    const curve = (prefix: string) => grid.map((_, j) => v(`${prefix}[${ti * NG + j + 1}]`));
    if (r && show.prior) ser.push({name: 'Physics prior', x: grid, y: curve('curvePrior'), color: color('--series-1'), dash: [5, 4], legend: false});
    if (r && show.cal) ser.push({name: 'Calibrated', x: grid, y: curve('curveCal'), color: color('--series-2'), legend: false});
    if (r && show.hyb && v('k') > (twinIters.cal)) ser.push({name: 'Hybrid', x: grid, y: curve('curveHybrid'), color: color('--series-3'), legend: false});
    ser.push({name: 'Measured', kind: 'points', x: pts.map(p => p.ratio), y: pts.map(p => p.rate), err: pts.map(p => p.sigma), color: color('--data'), hollow: pts.map(() => !CAL_T.has(T)), legend: false});
    panels.get(T)!.setSeries(ser);
  });
  if (!r) return;
  const it = times(r);
  const calPhase = it.map(k => k <= twinIters.cal);
  lossChart.setSeries([
    {name: 'Calibration (physics)', x: it.filter((_, i) => calPhase[i]), y: series(r, 'lossCal').filter((_, i) => calPhase[i]), color: color('--series-2')},
    {name: 'Hybrid (physics + network)', x: it.filter((_, i) => !calPhase[i]), y: series(r, 'lossHybrid').filter((_, i) => !calPhase[i]), color: color('--series-3')},
  ]);
  const hybridOn = v('k') > twinIters.cal;
  const row = (name: string, cal: number, held: number, note: string) =>
    `<tr><td>${name}</td><td class="n">${fmt(cal)}</td><td class="n">${fmt(held)}</td><td class="hint">${note}</td></tr>`;
  const qrow = (q: string, model: number, exp: number, unc: number, role: string) => {
    const miss = Math.abs(model - exp) > unc;
    return `<tr><td>${q}</td><td class="n">${fmt(model)}</td><td class="n">${exp} ± ${unc}</td><td class="n ${miss ? 'miss' : ''}">${model - exp >= 0 ? '+' : ''}${fmt(model - exp)}</td><td class="hint">${role}</td></tr>`;
  };
  $('#errors').innerHTML =
    `<tr><th>Model</th><th>RMS, calibration (µm/s)</th><th>RMS, held out (µm/s)</th><th>What it is</th></tr>` +
    row('Physics prior', v('rmsPriorCal'), v('rmsPriorHeld'), 'Barriers from the DFT-trained ML potential (SI Table S3); rate scale from one 1416 K point; equilibrium ratio 0.27×10⁻² from the text') +
    row('Calibrated', v('rmsCalCal'), v('rmsCalHeld'), 'Ev, Eeq and two prefactors fitted by Adam with the Modelica pullback gradient') +
    (hybridOn ? row('Hybrid', v('rmsHybridCal'), v('rmsHybridHeld'), 'Calibrated physics + 6-unit tanh residual network, trained the same way') : '');
  $('#quantities').innerHTML =
    `<tr><th>Quantity</th><th>Model</th><th>Experiment</th><th>Error</th><th>Role</th></tr>` +
    qrow('Growth activation energy E<sub>gr</sub> [eV]', v('Ev'), 1.9, 0.3, 'derived from the fit; the paper value is its own fit to the same data') +
    qrow('Etching activation energy E<sub>et</sub> [eV]', v('Eet'), 2.0, 0.1, 'derived (Ev + Eeq); not a fit target');
  const missEt = Math.abs(v('Eet') - 2.0) > 0.1;
  const hybWorse = hybridOn && v('rmsHybridHeld') >= v('rmsCalHeld');
  $('#errors-note').innerHTML = [
    'Uncertainty per point: max(0.05 µm/s, digitization) because the paper’s error bars are not all recoverable.',
    missEt ? 'E<sub>et</sub> misses: the linear rate law spends its freedom on the saturation above 1.8×10⁻² and the etching end pays for it.' : '',
    hybWorse ? 'The hybrid fits the calibration temperatures closely but does not improve the held-out ones: with three training temperatures the network learns temperature-specific detail it cannot interpolate.' : '',
    'Liquid Cu at 200 mbar: these are component tests of the kinetics at the paper’s conditions, not of the solid-Cu LPCVD furnace.',
  ].filter(Boolean).join(' ');
}

const twinIters = {cal: 400, hybrid: 1500};
const NTHETA = 11;
async function runValidation(withHybrid: boolean) {
  twinRan = true;
  const tEnd = twinIters.cal + (withHybrid ? twinIters.hybrid : 0);
  $('#twin-status').textContent = 'Compiling ValidateKinetics…';
  for (const b of $$<HTMLButtonElement>('#calibrate, #train')) b.disabled = true;
  try {
    await sim.ready;
    twinRun = await sim.run('CVDLab.Validation.ValidateKinetics', sources(), {
      tEnd, frame: 10, parameters: {itersCal: twinIters.cal, itersHybrid: withHybrid ? twinIters.hybrid : 0},
      keep: ['k', 'lossCal', 'lossHybrid', 'rmsPriorCal', 'rmsPriorHeld', 'rmsCalCal', 'rmsCalHeld', 'rmsHybridCal', 'rmsHybridHeld', 'curvePrior', 'curveCal', 'curveHybrid', 'Ev', 'Eet', 'theta'],
    }, {
      onStart: r => { twinRun = r; $('#twin-status').textContent = `Compiled in ${(r.compileMs / 1000).toFixed(1)} s · training in Modelica…`; },
      onFrames: r => { twinRun = r; $('#twin-status').textContent = `Iteration ${fmt(lastValue(r, 'k'))} / ${tEnd}`; renderTwin(); },
    });
    $('#twin-status').textContent = `${tEnd} Adam iterations in ${((twinRun.runMs ?? 0) / 1000).toFixed(1)} s · loss, pullback gradient and optimizer are all Modelica`;
    project.calibratedTheta = Array.from({length: NTHETA}, (_, i) => lastValue(twinRun!, `theta[${i + 1}]`));
    $<HTMLButtonElement>('#use-cal').disabled = false;
    refreshKineticsChoice();
    renderTwin();
  } catch (e) { $('#twin-status').textContent = String((e as Error).message ?? e).slice(0, 300); }
  finally { for (const b of $$<HTMLButtonElement>('#calibrate, #train')) b.disabled = false; }
}
$('#calibrate').addEventListener('click', () => runValidation(false));
$('#train').addEventListener('click', () => runValidation(true));
for (const c of $$('[data-variant]')) c.addEventListener('change', renderTwin);
$('#use-cal').addEventListener('click', () => {
  project.kinetics = 'calibrated'; refreshKineticsChoice();
  ($('.tabs button[data-tab=furnace]') as HTMLButtonElement).click();
  setStatus('Calibrated kinetics selected: press Run');
});
$('#provenance-body').innerHTML = `
  <p><b>Rein et al.</b>, “Operando characterization and molecular simulations reveal the growth kinetics of graphene on liquid copper during CVD,” <i>ACS Nano</i> 18, 12503 (2024), <a href="https://doi.org/10.1021/acsnano.4c02070">doi:10.1021/acsnano.4c02070</a> (CC-BY 4.0).
  Growth rates digitized from Fig. 4b (fine scale), Fig. 4a (ratios 2.17 and 2.72×10⁻²) and Fig. S10 (pure etching); Fig. 4 taken from the lossless copy in arXiv:2305.18331v4, identical to the published figure.
  Conditions: 200 mbar, Ar 200 sccm, H₂ 20 sccm, CH₄ as 2 % in Ar, liquid Cu on W, T ± 5 K.</p>
  <p>Digitization uncertainty 0.006–0.05 µm/s per point; Fig. 4a and 4b agree within 0.01 µm/s where both exist. The plotted error bars overlap and are not all recoverable, so the fit uses max(0.05 µm/s, digitization).</p>
  <p>Barriers in the prior: monomer attachment 1.51 eV and detachment 1.87 eV on the zigzag edge (corrected free energies at 1370 K, SI Table S3), from an ML potential trained on DFT.</p>
  <p>File <code>${bundle.data.rein2024.file}</code> · SHA-256 <code>${bundle.data.rein2024.sha256}</code><br>
  Modelica workspace SHA-256 <code>${bundle.modelsSha256}</code> · Rumoca ${bundle.compiler.version}, WASM SHA-256 <code>${bundle.compiler.wasmSha256}</code></p>
  <p>The same model runs headless: <code>npm run benchmark</code> writes this table from the same compiler build. Full notes: <code>data/PROVENANCE.md</code>.</p>`;
renderTwin();

// ---------------------------------------------------------------------------------------------
// Recipe design tab: Modelica optimizer, verified pass by pass in the full furnace twin
// ---------------------------------------------------------------------------------------------
interface Pass { pass: number; targets: {covTarget: number; dTarget: number}; best: {T: number; FCH4: number; tGrowth: number; cov: number; d: number}; twin?: {cov: number; d: number; foilT: number} }
const designChart = new Chart($('#design-chart'), {title: 'Optimizer objective by start, last pass', yLabel: 'log₁₀ objective', xLabel: 'Adam iteration', height: 260});
let passes: Pass[] = [];
let designing = false;
const NSTARTS = 8;

function renderDesign(goal?: {covTarget: number; dTarget: number}) {
  const pct = (c: number) => `${(100 * c).toFixed(2)} %`;
  const um = (d: number) => `${d.toFixed(1)} µm`;
  const verdict = (p: Pass) => !p.twin || !goal ? '…' : meetsGoal(goal, p.twin) ? '<span class="ok">✓ meets goal</span>' : '<span class="miss">✗ short</span>';
  $('#design-table').innerHTML =
    `<tr><th>Pass</th><th>Optimizer targets</th><th>Recipe found</th><th>Predicted</th><th>Full twin</th><th></th></tr>` +
    passes.map(p => `<tr><td>${p.pass}</td><td class="n">${pct(p.targets.covTarget)}<br>${um(p.targets.dTarget)}</td>` +
      `<td class="n best">${C(p.best.T).toFixed(0)} °C<br>CH₄ ${p.best.FCH4.toFixed(2)} sccm · ${p.best.tGrowth.toFixed(1)} min</td>` +
      `<td class="n">${pct(p.best.cov)}<br>${um(p.best.d)}</td>` +
      `<td class="n">${p.twin ? `${pct(p.twin.cov)}<br>${um(p.twin.d)}` : 'running…'}</td><td>${verdict(p)}</td></tr>`).join('');
  const last = passes.at(-1);
  $('#design-note').innerHTML = last?.twin && goal ? [
    `Mean foil temperature in the twin during growth: ${C(last.twin.foilT).toFixed(1)} °C against a ${C(last.best.T).toFixed(0)} °C setpoint.`,
    passes.length > 1 ? 'The predicted and twin columns differ because the optimizer assumes the foil sits at the setpoint and sees the feed composition; the twin has a foil below setpoint, a cooler upstream edge and CH₄ consumed along the tube.' : '',
    'Kinetic prefactors are placeholders (see the Furnace tab), so the recipe is right for this twin, not yet for a real furnace.',
  ].filter(Boolean).join(' ') : '';
}

async function designRecipe() {
  if (designing) return;
  designing = true;
  const btn = $<HTMLButtonElement>('#design'); btn.disabled = true;
  $<HTMLButtonElement>('#design-load').disabled = true;
  const status = (t: string) => { $('#design-status').textContent = t; };
  const goal = {covTarget: +$<HTMLInputElement>('#goal-cov').value / 100, dTarget: +$<HTMLInputElement>('#goal-d').value};
  const r = recipeInputs();
  const base = modelParameters(r).parameters;
  const theta: Record<string, number> = {};
  for (const [k, v] of Object.entries(base)) if (k.startsWith('theta[')) theta[k] = v;
  const fixed = {FH2: r.FH2Growth, FAr: r.FAr, P: r.P, Tmax: +$<HTMLInputElement>('#goal-tmax').value + 273.15, tGmax: +$<HTMLInputElement>('#goal-tgmax').value, ...theta};
  passes = [];
  let targets = {...goal};
  const t0 = performance.now();
  try {
    await sim.ready;
    for (let pass = 1; pass <= maxPasses; pass++) {
      status(`Pass ${pass}: optimizing in Modelica…`);
      const keep = ['k', 'Tgrowth', 'FCH4', 'tGrowth', 'covBest', 'dBest', ...Array.from({length: NSTARTS}, (_, i) => `L[${i + 1}]`)];
      const opt = await sim.run('CVDLab.Design.OptimizeRecipe', sources(), {tEnd: 1500, frame: 10, parameters: {...fixed, ...targets}, keep}, {
        onFrames: o => {
          status(`Pass ${pass}: Adam iteration ${fmt(lastValue(o, 'k'))} / 1500, ${NSTARTS} starts`);
          const it = times(o).slice(1);
          const Ls = Array.from({length: NSTARTS}, (_, i) => series(o, `L[${i + 1}]`).slice(1).map(v => Math.log10(Math.max(v, 1e-9))));
          const bestIdx = Ls.reduce((b, L, i) => (L.at(-1)! < Ls[b].at(-1)! ? i : b), 0);
          designChart.setSeries(Ls.map((L, i) => ({name: i === bestIdx ? `Best start (${i + 1})` : 'Other starts', x: it, y: L, color: color(i === bestIdx ? '--series-1' : '--neutral'), legend: i === bestIdx || i === (bestIdx === 0 ? 1 : 0)}))
            .sort((a, b) => (a.color === color('--series-1') ? 1 : 0) - (b.color === color('--series-1') ? 1 : 0)));
        },
      });
      const best = {T: lastValue(opt, 'Tgrowth'), FCH4: lastValue(opt, 'FCH4'), tGrowth: lastValue(opt, 'tGrowth'), cov: lastValue(opt, 'covBest'), d: lastValue(opt, 'dBest')};
      const p: Pass = {pass, targets, best};
      passes.push(p); renderDesign(goal);
      status(`Pass ${pass}: running the recipe through the full furnace twin…`);
      const ov = recipeOverrides(best);
      const rr = {...r, Tgrowth: C(best.T), FCH4Growth: best.FCH4, tGrowth: best.tGrowth, tCool: 2}; // CH4 stops at growth end; read after it
      const {parameters, tEnd} = modelParameters(rr);
      const twin = await sim.run(project.experiment, sources(), {tEnd, frame: 60, parameters: {...parameters, ...ov}, keep: ['coverage', 'domainSize', 'foilT', 'recipe.phase']});
      const growing = series(twin, 'recipe.phase').map(v => Math.round(v) === 3);
      const foilGrowth = series(twin, 'foilT').filter((_, i) => growing[i]);
      p.twin = {cov: lastValue(twin, 'coverage'), d: lastValue(twin, 'domainSize'), foilT: foilGrowth.reduce((a, b) => a + b, 0) / Math.max(foilGrowth.length, 1)};
      renderDesign(goal);
      if (meetsGoal(goal, p.twin)) break;
      targets = nextTargets(goal, targets, p.twin);
    }
    const ok = meetsGoal(goal, passes.at(-1)!.twin!);
    status(`${ok ? 'Goal met' : `Goal not met after ${passes.length} passes`} in the full twin · ${passes.length} pass${passes.length > 1 ? 'es' : ''}, ${((performance.now() - t0) / 1000).toFixed(0)} s`);
    $<HTMLButtonElement>('#design-load').disabled = false;
  } catch (e) { status(String((e as Error).message ?? e).slice(0, 300)); }
  finally { designing = false; btn.disabled = false; }
}
$('#design').addEventListener('click', designRecipe);
$('#design-load').addEventListener('click', () => {
  const b = passes.at(-1)?.best; if (!b) return;
  const set = (k: string, v: number) => { $<HTMLInputElement>(`[data-p="${k}"]`).value = String(v); };
  set('Tgrowth', +C(b.T).toFixed(1)); set('FCH4Growth', +b.FCH4.toFixed(3)); set('tGrowth', +b.tGrowth.toFixed(1));
  ($('.tabs button[data-tab=furnace]') as HTMLButtonElement).click();
  runFurnace();
});
renderDesign();

// ---------------------------------------------------------------------------------------------
// Editor bridge and project persistence
// ---------------------------------------------------------------------------------------------
export interface EditorApi {
  shipped: Record<string, string>;
  edits: () => Record<string, string>;
  setEdit(path: string, text: string | undefined): void;
  diagnostics(path: string): Promise<any[]>;
}
const editorApi: EditorApi = {
  shipped,
  edits: () => project.edits,
  setEdit(path, text) {
    if (text === undefined || text === shipped[path]) delete project.edits[path]; else project.edits[path] = text;
    if (path.endsWith('Kinetics/package.mo')) renderParams();
  },
  diagnostics: path => sim.diagnostics(sources(), path),
};

$('#save').addEventListener('click', () => { project.recipe = recipeInputs(); localStorage.setItem(STORAGE, JSON.stringify(project)); setStatus('Project saved in this browser'); });
$('#export').addEventListener('click', () => {
  project.recipe = recipeInputs();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], {type: 'application/json'}));
  a.download = 'cvd-lab-project.json'; a.click(); URL.revokeObjectURL(a.href);
});
$<HTMLInputElement>('#import').addEventListener('change', async e => {
  const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return;
  try { project = {...defaults(), ...JSON.parse(await f.text())}; applyRecipeToForm(); setStatus(`Loaded ${f.name}${Object.keys(project.edits).length ? ` (${Object.keys(project.edits).length} edited files)` : ''}`); location.hash = ''; window.dispatchEvent(new CustomEvent('project-loaded')); }
  catch (err) { setStatus('Not a CVD Lab project: ' + err, 'error'); }
});
$('#reset').addEventListener('click', () => {
  if (!confirm('Discard edited Modelica files and recipe changes?')) return;
  localStorage.removeItem(STORAGE); location.reload();
});

applyRecipeToForm();
renderParams();
sim.ready.then(() => runFurnace());
