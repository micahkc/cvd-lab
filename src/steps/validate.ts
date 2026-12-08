// ③ Compare and ④ Calibrate: replay published measurements through the same compiled Modelica,
// prior first, then calibrated. Rein 2024 (liquid Cu growth rates) and Li 2010 (solid Cu domain size).
import {$, $$, bundle, color, project, sources, sim, setStatus, markDone, changed, kineticsLabel} from '../app';
import {RunResult, series, times, lastValue} from '../sim-client';
import {Chart, Series, fmt} from '../plot';
// @ts-ignore shared plain-JS module
import {reinSigma} from '../data-rules.js';

type DS = 'rein' | 'li';
let ds: DS = 'rein';
const state: Record<DS, {replayed: boolean; calibrated: boolean; run?: RunResult; band?: {pH2: number; curve: number[]; rmsCal: number; rmsHeld: number}[]}> = {
  rein: {replayed: false, calibrated: false}, li: {replayed: false, calibrated: false},
};

const rein = bundle.data.rein2024.rows.map((r: any) => ({T: +r.T_K, ratio: +r['pCH4_pH2_1e-2'], rate: +r.growth_rate_um_per_s, sigma: reinSigma(r), source: r.source}));
const li = bundle.data.li2010.rows.map((r: any) => ({flow: +r.ch4_flow_sccm, t: +r.time_min, d: +r.domain_size_approx_um_2x_branch,
  sigma: Math.max(+r.branch_length_err_lo_um + +r.branch_length_err_hi_um, 2 * +r.digitization_uncertainty_length_um)}));
const TEMPS = [1368, 1399, 1416, 1433, 1456];
const CAL_T = new Set([1368, 1416, 1456]);
const NG = 16;
const ITERS = {rein: 400, li: 600};
const LI_H2 = [0.3, 1.5, 2.7]; // Pa: the band within the stated total-pressure bound; 1.5 is the nominal run

let reinPanels: Map<number, Chart>;
let liPanel: Chart;
let lossChart: Chart;

export function initValidate() {
  const multiples = $('#multiples');
  reinPanels = new Map(TEMPS.map(T => [T, new Chart(multiples, {
    title: `${T} K`, badge: CAL_T.has(T) ? 'calibration' : 'held out', yLabel: 'growth rate µm/s', xLabel: 'pCH₄/pH₂ ×10⁻²', height: 190, zeroLine: true,
    xMin: 0, xMax: 3, yMin: -0.5, yMax: 3.6,
  })]));
  for (const T of TEMPS) if (!CAL_T.has(T)) reinPanels.get(T)!.root.querySelector('.badge')!.classList.add('held');
  liPanel = new Chart(multiples, {title: 'Li et al. 2010: domain size vs growth time, 1035 °C, P_CH₄ = 30 mTorr', yLabel: 'domain size µm', xLabel: 'min', height: 300, xMin: 0, xMax: 80, yMin: 0});
  lossChart = new Chart($('#loss-slot'), {title: 'Calibration loss (χ² per point)', yLabel: 'loss', xLabel: 'iteration', yMin: 0, height: 170});
  for (const r of $$<HTMLInputElement>('input[name=ds]')) r.addEventListener('change', () => { ds = r.value as DS; render(); });
  $('#replay').addEventListener('click', () => run(false));
  $('#calibrate').addEventListener('click', () => run(true));
  $('#show-provenance').addEventListener('click', () => { const d = $<HTMLDetailsElement>('#provenance'); d.open = true; d.scrollIntoView({behavior: 'smooth'}); });
  $('#use-cal').addEventListener('click', () => {
    project.kinetics = ds;
    setStatus(`Twin kinetics: ${kineticsLabel[ds]}. Run step ② to see it.`);
    changed();
  });
  render();
}

const model = () => ds === 'rein' ? 'CVDLab.Validation.ValidateKinetics' : 'CVDLab.Validation.ReplayLi2010';
const KEEP = {
  rein: ['k', 'lossCal', 'rmsPriorCal', 'rmsPriorHeld', 'rmsCalCal', 'rmsCalHeld', 'curvePrior', 'curveCal', 'Ev', 'Eet', 'rs', 'theta'],
  li: ['k', 'loss', 'rmsPriorCal', 'rmsPriorHeld', 'rmsCalCal', 'rmsCalHeld', 'curvePrior', 'curveCal', 'vEdge', 'Nsat', 'theta'],
};

async function run(calibrate: boolean) {
  const d = ds, st = state[d];
  const btn = $<HTMLButtonElement>(calibrate ? '#calibrate' : '#replay');
  btn.disabled = true;
  const iters = calibrate ? ITERS[d] : 0;
  const statusEl = $(calibrate ? '#twin-status' : '#compare-note');
  try {
    await sim.ready;
    setStatus(`Compiling ${model().replace('CVDLab.', '')}…`, 'busy');
    const params: Record<string, number> = d === 'rein' ? {itersCal: iters} : {iters, pH2: 1.5};
    st.run = await sim.run(model(), sources(), {tEnd: Math.max(iters, 1), frame: calibrate ? 10 : 1, parameters: params, keep: KEEP[d]}, {
      onStart: r => { st.run = r; setStatus(`Compiled in ${(r.compileMs / 1000).toFixed(1)} s · ${calibrate ? 'calibrating in Modelica' : 'replaying'}`, 'busy'); },
      onFrames: r => { st.run = r; if (calibrate) { statusEl.textContent = `Adam iteration ${fmt(lastValue(r, 'k'))} / ${iters}`; render(); } },
    });
    st.replayed = true;
    if (calibrate) {
      st.calibrated = true;
      project.theta[d] = Array.from({length: 12}, (_, i) => lastValue(st.run!, `theta[${i + 1}]`));
      $<HTMLButtonElement>('#use-cal').disabled = false;
      statusEl.textContent = `${iters} Adam iterations in ${((st.run.runMs ?? 0) / 1000).toFixed(1)} s · loss, pullback gradient and optimizer are all Modelica`;
      if (d === 'li') await liBand(statusEl);
      markDone('calibrate');
    } else markDone('compare');
    setStatus(calibrate ? 'Calibrated' : 'Replayed');
    render();
  } catch (e) { setStatus(String((e as Error).message ?? e).slice(0, 300), 'error'); }
  finally { btn.disabled = false; }
}

/** Li: H2 is not stated, so calibrate again at the ends of the allowed pH2 range for a band. */
async function liBand(statusEl: HTMLElement) {
  const st = state.li;
  st.band = [];
  for (const pH2 of LI_H2) {
    statusEl.textContent = `H₂ band: calibrating at pH₂ = ${pH2} Pa…`;
    const r = pH2 === 1.5 ? st.run! : await sim.run('CVDLab.Validation.ReplayLi2010', sources(), {tEnd: ITERS.li, frame: ITERS.li, parameters: {iters: ITERS.li, pH2}, keep: KEEP.li});
    st.band.push({pH2, curve: Array.from({length: 32}, (_, i) => lastValue(r, `curveCal[${i + 1}]`)), rmsCal: lastValue(r, 'rmsCalCal'), rmsHeld: lastValue(r, 'rmsCalHeld')});
    render();
  }
  statusEl.textContent = `Calibrated at pH₂ = 0.3, 1.5 and 2.7 Pa (H₂ is not stated; total pressure < 50 mTorr)`;
}

function render() {
  for (const r of $$<HTMLInputElement>('input[name=ds]')) r.closest('label')!.classList.toggle('active', r.checked);
  const st = state[ds];
  for (const c of reinPanels.values()) c.root.hidden = ds !== 'rein';
  liPanel.root.hidden = ds !== 'li';
  $('#calibrate-what').innerHTML = `<b>${ds === 'rein' ? 'Rein et al. 2024' : 'Li et al. 2010'}</b> (change in <a href="#/compare">③</a>). ` + (ds === 'rein'
    ? 'Fits the rate law’s two energies, two prefactors and saturation ratio to 1368, 1416 and 1456 K. 1399 and 1433 K stay held out.'
    : 'Fits the edge-velocity, nucleation and saturation-density prefactors to the 0.2 sccm series. 0.7 sccm stays held out.');
  $('#use-cal').textContent = ds === 'rein' ? 'Use in the twin (liquid Cu → solid Cu: for illustration)' : 'Use in the twin (solid Cu, LPCVD)';
  $<HTMLButtonElement>('#use-cal').disabled = !project.theta[ds];
  const r = st.run;
  const v = (n: string) => r ? lastValue(r, n) : NaN;
  const showCal = st.calibrated;
  if (ds === 'rein') renderRein(r, showCal, v); else renderLi(r, showCal, v);
  if (r && showCal) {
    const it = times(r), L = series(r, ds === 'rein' ? 'lossCal' : 'loss');
    lossChart.setSeries([{name: 'loss', x: it.slice(1), y: L.slice(1), color: color('--series-2')}]);
  } else lossChart.setSeries([]);
  renderLegend(showCal);
  renderProvenance();
}

function renderLegend(showCal: boolean) {
  const item = (sw: string, label: string) => `<span class="legend-item">${sw}${label}</span>`;
  const line = (c: string, dash = false) => `<span class="swatch" style="border-color:var(${c});${dash ? 'border-top-style:dashed' : ''}"></span>`;
  const dot = (fill: string) => `<span class="swatch dot" style="background:${fill};border-color:var(--data)"></span>`;
  const prior = ds === 'rein' ? 'DFT prior' : 'Experimental prior';
  $('#val-legend').innerHTML = [
    item(dot('var(--data)'), ds === 'rein' ? 'Measured, calibration temperature' : 'Measured, 0.2 sccm (calibration)'),
    item(dot('var(--surface-1)'), ds === 'rein' ? 'Measured, held out' : 'Measured, 0.7 sccm (held out)'),
    state[ds].replayed ? item(line('--series-1', true), prior) : '',
    showCal ? item(line('--series-2'), 'Calibrated') : '',
    ds === 'li' && state.li.band?.length ? item(`<span class="swatch band" style="background:var(--series-2)"></span>`, 'pH₂ 0.3–2.7 Pa') : '',
  ].join('');
}

function renderRein(r: RunResult | undefined, showCal: boolean, v: (n: string) => number) {
  const grid = Array.from({length: NG}, (_, j) => 0.2 * j);
  TEMPS.forEach((T, ti) => {
    const pts = rein.filter(p => p.T === T);
    const ser: Series[] = [];
    const curve = (prefix: string) => grid.map((_, j) => v(`${prefix}[${ti * NG + j + 1}]`));
    if (r) ser.push({name: 'DFT prior', x: grid, y: curve('curvePrior'), color: color('--series-1'), dash: [5, 4], legend: false});
    if (r && showCal) ser.push({name: 'Calibrated', x: grid, y: curve('curveCal'), color: color('--series-2'), legend: false});
    ser.push({name: 'Measured', kind: 'points', x: pts.map(p => p.ratio), y: pts.map(p => p.rate), err: pts.map(p => p.sigma), color: color('--data'), hollow: pts.map(() => !CAL_T.has(T)), legend: false});
    reinPanels.get(T)!.setSeries(ser);
  });
  const row = (name: string, cal: number, held: number, note: string) => `<tr><td>${name}</td><td class="n">${fmt(cal)}</td><td class="n">${fmt(held)}</td><td class="hint">${note}</td></tr>`;
  $('#errors').innerHTML = !r ? '' :
    `<tr><th>Model</th><th>RMS, calibration (µm/s)</th><th>RMS, held out (µm/s)</th><th>What it is</th></tr>` +
    row('DFT prior', v('rmsPriorCal'), v('rmsPriorHeld'), 'Barriers from the DFT-trained ML potential (SI Table S3); rate scale from one 1416 K point; equilibrium ratio 0.27×10⁻² from the text; no saturation') +
    (showCal ? row('Calibrated', v('rmsCalCal'), v('rmsCalHeld'), 'Two energies, two prefactors and the saturation ratio, fitted by Adam with the Modelica pullback gradient') : '');
  const qrow = (q: string, model: number, exp: number, unc: number, role: string) => {
    const miss = Math.abs(model - exp) > unc;
    return `<tr><td>${q}</td><td class="n">${fmt(model)}</td><td class="n">${exp} ± ${unc}</td><td class="n ${miss ? 'miss' : 'ok'}">${model - exp >= 0 ? '+' : ''}${fmt(model - exp)}</td><td class="hint">${role}</td></tr>`;
  };
  $('#quantities').innerHTML = !(r && showCal) ? '' :
    `<tr><th>Quantity</th><th>Model</th><th>Experiment</th><th>Error</th><th>Role</th></tr>` +
    qrow('Growth activation energy E<sub>gr</sub> [eV]', v('Ev'), 1.9, 0.3, 'derived from the fit; the paper value is its own fit to the same data') +
    qrow('Etching activation energy E<sub>et</sub> [eV]', v('Eet'), 2.0, 0.1, 'derived (Ev + Eeq); not a fit target');
  $('#errors-note').innerHTML = !r ? '' : [
    'Uncertainty per point: max(0.05 µm/s, digitization) for Fig. 4 points, whose error bars overlap; 2 % of the rate for the Fig. S10 etching points, whose bars lie inside the markers.',
    showCal ? 'Held-out error is limited by scatter between temperatures in the Fig. 4a points (at 1433 K the rate jumps between ratios 1.81 and 2.17×10⁻² while 1456 K levels off); no law smooth in T follows both. The linear law without saturation scores 0.113 µm/s held out (BENCHMARK.md).' : '',
    'Liquid Cu at 200 mbar: a component test of the kinetics at the paper’s conditions, not of the solid-Cu LPCVD furnace.',
  ].filter(Boolean).join(' ');
}

function renderLi(r: RunResult | undefined, showCal: boolean, v: (n: string) => number) {
  const grid = Array.from({length: 32}, (_, i) => 2.5 * (i + 1));
  const ser: Series[] = [];
  const band = state.li.band;
  if (showCal && band && band.length > 1) {
    const lo = grid.map((_, i) => Math.min(...band.map(b => b.curve[i]))), hi = grid.map((_, i) => Math.max(...band.map(b => b.curve[i])));
    ser.push({name: 'pH₂ band', kind: 'band', x: grid, y: lo, y2: hi, color: color('--series-2'), legend: false});
  }
  if (r) ser.push({name: 'Experimental prior', x: grid, y: grid.map((_, i) => v(`curvePrior[${i + 1}]`)), color: color('--series-1'), dash: [5, 4], legend: false});
  if (r && showCal) ser.push({name: 'Calibrated (both flows)', x: grid, y: grid.map((_, i) => v(`curveCal[${i + 1}]`)), color: color('--series-2'), legend: false});
  for (const f of [0.2, 0.7]) {
    const pts = li.filter(p => p.flow === f);
    ser.push({name: `Measured ${f} sccm`, kind: 'points', x: pts.map(p => p.t), y: pts.map(p => p.d), err: pts.map(p => p.sigma / 2), color: color('--data'), hollow: pts.map(() => f === 0.7), legend: false});
  }
  liPanel.setSeries(ser);
  const row = (name: string, cal: number, held: number, note: string) => `<tr><td>${name}</td><td class="n">${fmt(cal)}</td><td class="n">${fmt(held)}</td><td class="hint">${note}</td></tr>`;
  const range = (k: 'rmsCal' | 'rmsHeld') => band?.length ? ` (${fmt(Math.min(...band.map(b => b[k])))}–${fmt(Math.max(...band.map(b => b[k])))} over the band)` : '';
  $('#errors').innerHTML = !r ? '' :
    `<tr><th>Model</th><th>RMS, 0.2 sccm (µm)</th><th>RMS, 0.7 sccm held out (µm)</th><th>What it is</th></tr>` +
    row('Experimental prior', v('rmsPriorCal'), v('rmsPriorHeld'), 'Placeholder prefactors of the twin; pH₂ = 1.5 Pa assumed') +
    (showCal ? row('Calibrated', v('rmsCalCal'), v('rmsCalHeld'), `Edge-velocity, nucleation and saturation-density prefactors fitted by Adam; pH₂ = 1.5 Pa${range('rmsCal')}`) : '');
  $('#quantities').innerHTML = !(r && showCal) ? '' :
    `<tr><th>Quantity</th><th>Calibrated</th><th>Note</th></tr><tr><td>Edge velocity [µm/min]</td><td class="n">${fmt(v('vEdge'))}</td><td class="hint">the paper quotes about 6 µm/min average for its Fig. 1A domain</td></tr>` +
    `<tr><td>Saturation density [1/mm²]</td><td class="n">${fmt(v('Nsat'))}</td><td class="hint">Li’s point was a low nucleus density</td></tr>`;
  $('#errors-note').innerHTML = !r ? '' : [
    'Assumed: H₂ is not stated in the arXiv version. The total pressure was below 50 mTorr and P_CH₄ = 30 mTorr, so pH₂ ≤ 2.7 Pa; the band shows calibrations across 0.3–2.7 Pa.',
    'y is 2 × the average branch length (about the domain size, per the paper); the model gives the equivalent-circle diameter.',
    showCal ? 'Held-out miss: Li held P_CH₄ fixed and changed only the flow. The kinetics see partial pressures, so both flows get the same prediction; the faster 0.7 sccm growth is a supply effect inside the Cu enclosure that the twin does not model.' : '',
  ].filter(Boolean).join(' ');
}

function renderProvenance() {
  $('#provenance-body').innerHTML = ds === 'rein' ? `
    <p><b>Rein et al.</b>, “Operando characterization and molecular simulations reveal the growth kinetics of graphene on liquid copper during CVD,” <i>ACS Nano</i> 18, 12503 (2024), <a href="https://doi.org/10.1021/acsnano.4c02070">doi:10.1021/acsnano.4c02070</a> (CC-BY 4.0).
    Growth rates digitized from Fig. 4b, Fig. 4a (ratios 2.17 and 2.72×10⁻²) and Fig. S10 (pure etching). Conditions: 200 mbar, Ar 200 sccm, H₂ 20 sccm, liquid Cu on W.</p>
    <p>File <code>${bundle.data.rein2024.file}</code> · SHA-256 <code>${bundle.data.rein2024.sha256}</code></p>` : `
    <p><b>Li et al.</b>, “Large domain graphene,” arXiv:1010.3903 (2010), published as <i>J. Am. Chem. Soc.</i> 133, 2816 (2011). Branch length vs time, extracted from the vector graphics of the arXiv PDF.
    Conditions as stated: Cu foil enclosure, less than 50 mTorr, P_CH₄ = 30 mTorr, CH₄ 0.2 and 0.7 sccm, about 1000 °C (the Fig. 1A domain at 1035 °C). H₂ is not stated.</p>
    <p>File <code>${bundle.data.li2010.file}</code> · SHA-256 <code>${bundle.data.li2010.sha256}</code></p>`;
  $('#provenance-body').innerHTML += `<p>Modelica workspace SHA-256 <code>${bundle.modelsSha256}</code> · Rumoca ${bundle.compiler.version}, WASM SHA-256 <code>${bundle.compiler.wasmSha256}</code>. The same models run headless: <code>npm run benchmark</code>. Notes: <code>data/PROVENANCE.md</code>.</p>`;
}
