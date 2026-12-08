// ⑤ Learn: train the ensemble (Modelica: Surrogate.TrainEnsemble) on stored twin runs, check it on
// held-out runs, and explore it instantly; clicking the map runs the full twin there.
import {$, $$, bundle, color, sources, sim, setStatus, markDone, changed, surrogate, C} from '../app';
import {series, times, lastValue} from '../sim-client';
import {Chart, fmt} from '../plot';
import {twinForRecipe} from './simulate';
// @ts-ignore shared plain-JS modules
import {featuresOf, fromTargets, toTargets, SPACE, haltonPoint, recipeFromUnit, POOL_START, POOL_SIZE} from '../surrogate-space.js';
// @ts-ignore
import {ensemble, NK, NP} from '../mlp.js';

export interface Run { recipe: {T: number; FCH4: number; FH2: number; tG: number}; out: {cov: number; d: number}; split: string; index?: number }
export const stored: Run[] = bundle.twinRuns.map((r: any) => ({index: +r.index, split: r.split, recipe: {T: +r.T_K, FCH4: +r.FCH4_sccm, FH2: +r.FH2_sccm, tG: +r.tGrowth_min}, out: {cov: +r.coverage, d: +r.domain_um}}))
  .filter((r: Run) => Number.isFinite(r.out.cov) && (r as any).out.cov === (r as any).out.cov);
const N_MAX = 340, ITERS = 2000;
let lossChart: Chart, parCov: Chart, parD: Chart;
let pred: number[] = [], spread: number[] = [];
let mapQ: 'cov' | 'd' | 'sd' = 'cov';
const clicks: {T: number; FCH4: number; FH2: number; tG: number; out: any}[] = [];
let extraUsed = 0;

const allRuns = () => [...stored, ...surrogate.extraRuns.map(r => ({...r, split: 'train'}))] as Run[];

export function initLearn() {
  lossChart = new Chart($('#learn-loss'), {title: 'Training loss by ensemble member', yLabel: 'MSE (log)', xLabel: 'Adam iteration', height: 200, yLog: true});
  parCov = new Chart($('#parity'), {title: 'Coverage, held-out runs', yLabel: 'surrogate %', xLabel: 'twin %', height: 240, xMin: 0, xMax: 100, yMin: -5, yMax: 105});
  parD = new Chart($('#parity'), {title: 'Domain size, held-out runs that grew', yLabel: 'surrogate µm', xLabel: 'twin µm', height: 240, xMin: 0, yMin: 0});
  $('#train').addEventListener('click', train);
  $('#more10').addEventListener('click', runMore);
  for (const id of ['map-h2', 'map-tg']) $(`#${id}`).addEventListener('input', drawMap);
  for (const b of $$<HTMLButtonElement>('[data-map]')) b.addEventListener('click', () => { mapQ = b.dataset.map as any; for (const x of $$('[data-map]')) x.setAttribute('aria-pressed', String(x === b)); drawMap(); });
  const cv = $<HTMLCanvasElement>('#map');
  cv.addEventListener('pointermove', e => mapHover(e));
  cv.addEventListener('pointerleave', () => { $('#map-tip').style.display = 'none'; });
  cv.addEventListener('click', e => mapClick(e));
  new ResizeObserver(drawMap).observe(cv);
  renderDatasetLine();
  renderTiles();
  drawMap();
}

function renderDatasetLine() {
  const n = stored.length + surrogate.extraRuns.length;
  $('#dataset-line').innerHTML = `Dataset: <b>${n} twin runs</b> (<code>Surrogate.TwinRuns</code>, SHA-256 ${bundle.twinRunsSha256.slice(0, 10)}…${surrogate.extraRuns.length ? ` + ${surrogate.extraRuns.length} run here` : ''}) on Halton recipes: growth T 950–1060 °C, CH₄ 0.05–10 sccm, H₂ 10–40 sccm, growth 2–240 min. Twin runs here and in ⑥ use the experimental-prior kinetics, like the stored ones.`;
}

async function train() {
  const btn = $<HTMLButtonElement>('#train'); btn.disabled = true;
  const runs = allRuns();
  const params: Record<string, number> = {};
  if (surrogate.extraRuns.length) {
    runs.forEach((r, i) => {
      featuresOf(r.recipe).forEach((v: number, j: number) => { params[`X[${4 * i + j + 1}]`] = v; });
      toTargets(r.out).forEach((v: number, j: number) => { params[`Y[${2 * i + j + 1}]`] = v; });
      params[`use[${i + 1}]`] = r.split === 'train' ? 1 : 0;
    });
  }
  const keep = ['k', 'L', 'w', 'pred', 'spread'];
  try {
    await sim.ready;
    setStatus('Compiling Surrogate.TrainEnsemble…', 'busy');
    // the worker advances in whole frames, so end on a frame boundary after the prediction event at ITERS + 0.5
    const res = await sim.run('CVDLab.Surrogate.TrainEnsemble', sources(), {tEnd: ITERS + 20, frame: 20, parameters: params, keep}, {
      onStart: r => setStatus(`Compiled in ${(r.compileMs / 1000).toFixed(1)} s · training 5 networks in Modelica`, 'busy'),
      onFrames: r => {
        $('#learn-status').textContent = `Adam iteration ${fmt(lastValue(r, 'k'))} / ${ITERS}`;
        const it = times(r).slice(1);
        lossChart.setSeries(Array.from({length: NK}, (_, m) => ({name: `member ${m + 1}`, x: it, y: series(r, `L[${m + 1}]`).slice(1), color: color(m === 0 ? '--series-1' : '--neutral'), legend: m < 2})));
      },
    });
    surrogate.weights = Array.from({length: NK * NP}, (_, i) => lastValue(res, `w[${i + 1}]`));
    surrogate.trainedOn = runs.length;
    pred = Array.from({length: 2 * N_MAX}, (_, i) => lastValue(res, `pred[${i + 1}]`));
    spread = Array.from({length: 2 * N_MAX}, (_, i) => lastValue(res, `spread[${i + 1}]`));
    $('#learn-status').textContent = `${ITERS} Adam iterations × 5 networks in ${((res.runMs ?? 0) / 1000).toFixed(1)} s (compile ${(res.compileMs / 1000).toFixed(1)} s)`;
    setStatus('Surrogate trained');
    $<HTMLButtonElement>('#more10').disabled = false;
    renderParity(runs); renderTiles(); drawMap();
    markDone('learn');
  } catch (e) { setStatus(String((e as Error).message ?? e).slice(0, 300), 'error'); }
  finally { btn.disabled = false; }
}

function renderParity(runs: Run[]) {
  const held = runs.map((r, i) => ({r, i})).filter(x => x.r.split === 'held_out');
  const p = held.map(({r, i}) => ({r, y: fromTargets([pred[2 * i], pred[2 * i + 1]]), s1: spread[2 * i], s2: spread[2 * i + 1]}));
  const diag = (hi: number) => ({name: 'y = x', x: [0, hi], y: [0, hi], color: color('--neutral'), dash: [4, 4], legend: false});
  parCov.setSeries([diag(100), {name: 'held-out run', kind: 'points', x: p.map(q => 100 * q.r.out.cov), y: p.map(q => 100 * q.y.cov),
    err: p.map(q => 100 * 4 * q.y.cov * (1 - q.y.cov) * q.s1), color: color('--series-1'), legend: false}]);
  const g = p.filter(q => q.r.out.cov > 0.01);
  const dmax = Math.max(...g.map(q => Math.max(q.r.out.d, q.y.d))) * 1.05;
  parD.setSeries([diag(dmax), {name: 'held-out run', kind: 'points', x: g.map(q => q.r.out.d), y: g.map(q => q.y.d), err: g.map(q => 2 * q.y.d * q.s2), color: color('--series-1'), legend: false}]);
  const rmse = Math.sqrt(p.reduce((a, q) => a + (q.r.out.cov - q.y.cov) ** 2, 0) / p.length) * 100;
  const m = p.reduce((a, q) => a + q.r.out.cov, 0) / p.length;
  const r2 = 1 - p.reduce((a, q) => a + (q.r.out.cov - q.y.cov) ** 2, 0) / p.reduce((a, q) => a + (q.r.out.cov - m) ** 2, 0);
  const rel = g.map(q => Math.abs(q.y.d / q.r.out.d - 1)).sort((a, b) => a - b);
  parCov.setOptions({title: `Coverage, ${p.length} held-out runs: RMSE ${rmse.toFixed(1)} points, R² ${r2.toFixed(3)}`});
  parD.setOptions({title: `Domain size, ${g.length} held-out runs that grew: median error ${(100 * rel[rel.length >> 1]).toFixed(1)} %`});
}

function renderTiles() {
  const twinMs = bundle.twinRuns.map((r: any) => +r.ms).filter((x: number) => x > 0).sort((a: number, b: number) => a - b);
  const twinMed = twinMs[twinMs.length >> 1] / 1000;
  let evalUs = NaN;
  if (surrogate.weights) {
    const w = surrogate.weights, x = [0.1, -0.2, 0.3, 0.4];
    const n = 2000, t0 = performance.now();
    for (let i = 0; i < n; i++) ensemble(w, x);
    evalUs = (performance.now() - t0) * 1000 / n;
  }
  $('#learn-tiles').innerHTML = [
    ['One twin run', `${twinMed.toFixed(1)} s`, 'median over the stored runs, headless'],
    ['One surrogate evaluation', surrogate.weights ? `${evalUs.toFixed(1)} µs` : '–', '5 networks, JS mirror of Surrogate.mlp'],
    ['Speed-up', surrogate.weights ? `${fmt(twinMed * 1e6 / evalUs)}×` : '–', 'why active learning can search the surrogate'],
  ].map(([k, v, h]) => `<div class="stat"><span>${k}</span><b>${v}</b><span class="hint">${h}</span></div>`).join('');
}

// ---- instant map: growth T (x) × log10 CH4 (y) at the chosen H2 and growth time ------------------
const NX = 60, NY = 50;
const T0 = SPACE.T.lo, T1 = SPACE.T.hi, F0 = SPACE.logFCH4.lo, F1 = SPACE.logFCH4.hi;
const box = {l: 46, r: 64, t: 8, b: 30};
function mapRecipe(fx: number, fy: number) {
  return {T: T0 + fx * (T1 - T0), FCH4: 10 ** (F0 + fy * (F1 - F0)), FH2: +$<HTMLInputElement>('#map-h2').value, tG: +$<HTMLInputElement>('#map-tg').value};
}
function predict(rec: any) {
  const e = ensemble(surrogate.weights!, featuresOf(rec));
  const y = fromTargets(e.mean);
  return {cov: y.cov, d: y.d, sd: e.sd[0]};
}
// sequential single-hue ramp (light to dark blue on the dark surface: dark = low)
const ramp = (u: number) => { u = Math.max(0, Math.min(1, u)); const a = [25, 35, 48], b = [140, 200, 255]; return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * u)).join(',')})`; };
const scaleOf = () => mapQ === 'cov' ? {lo: 0, hi: 1, f: (v: number) => `${(100 * v).toFixed(1)} %`, label: 'coverage'}
  : mapQ === 'd' ? {lo: 0, hi: 220, f: (v: number) => `${v.toFixed(0)} µm`, label: 'domain size'}
  : {lo: 0, hi: 0.5, f: (v: number) => v.toFixed(2), label: 'ensemble spread (logit/4)'};

function drawMap() {
  $('#map-h2-v').textContent = $<HTMLInputElement>('#map-h2').value;
  $('#map-tg-v').textContent = $<HTMLInputElement>('#map-tg').value;
  const cv = $<HTMLCanvasElement>('#map'), dpr = devicePixelRatio || 1;
  const W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  const g = cv.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  const pw = W - box.l - box.r, ph = H - box.t - box.b;
  g.font = '11px ui-sans-serif, system-ui, sans-serif'; g.fillStyle = color('--text-secondary');
  if (!surrogate.weights) { g.textAlign = 'center'; g.fillText('Train the ensemble to see the map', W / 2, H / 2); return; }
  const sc = scaleOf();
  const val = (p: any) => mapQ === 'cov' ? p.cov : mapQ === 'd' ? p.d : p.sd;
  for (let i = 0; i < NX; i++) for (let j = 0; j < NY; j++) {
    const p = predict(mapRecipe((i + 0.5) / NX, (j + 0.5) / NY));
    g.fillStyle = ramp((val(p) - sc.lo) / (sc.hi - sc.lo));
    g.fillRect(box.l + i * pw / NX, box.t + (NY - 1 - j) * ph / NY, pw / NX + 0.6, ph / NY + 0.6);
  }
  // axes
  g.fillStyle = color('--text-secondary'); g.textAlign = 'center'; g.textBaseline = 'top';
  for (const c of [950, 975, 1000, 1025, 1050]) { const x = box.l + (c + 273.15 - T0) / (T1 - T0) * pw; g.fillText(`${c}`, x, box.t + ph + 6); }
  g.textAlign = 'right'; g.fillText('growth T °C', box.l + pw, H - 12);
  g.textBaseline = 'middle';
  for (const f of [0.05, 0.1, 0.3, 1, 3, 10]) { const y = box.t + (1 - (Math.log10(f) - F0) / (F1 - F0)) * ph; g.fillText(`${f}`, box.l - 6, y); }
  g.save(); g.translate(11, box.t + ph / 2); g.rotate(-Math.PI / 2); g.textAlign = 'center'; g.fillText('CH₄ sccm', 0, 0); g.restore();
  // colour bar
  for (let k = 0; k < 100; k++) { g.fillStyle = ramp(k / 99); g.fillRect(W - box.r + 14, box.t + (1 - (k + 1) / 100) * ph, 12, ph / 100 + 0.6); }
  g.fillStyle = color('--text-secondary'); g.textAlign = 'left';
  g.fillText(sc.f(sc.hi), W - box.r + 30, box.t + 6); g.fillText(sc.f(sc.lo), W - box.r + 30, box.t + ph - 6);
  // twin runs clicked here, near the current H2 and time
  for (const c of clicks) {
    const x = box.l + (c.T - T0) / (T1 - T0) * pw, y = box.t + (1 - (Math.log10(c.FCH4) - F0) / (F1 - F0)) * ph;
    const v = mapQ === 'cov' ? c.out.cov : mapQ === 'd' ? c.out.d : NaN;
    g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fillStyle = Number.isFinite(v) ? ramp((v - sc.lo) / (sc.hi - sc.lo)) : color('--surface-1'); g.fill();
    g.lineWidth = 2; g.strokeStyle = color('--accent'); g.stroke();
  }
  $('#map-title').textContent = `Surrogate ${sc.label} at H₂ ${$<HTMLInputElement>('#map-h2').value} sccm, ${$<HTMLInputElement>('#map-tg').value} min growth`;
  $('#map-legend').innerHTML = clicks.length ? '<span class="legend-item"><span class="swatch dot" style="border-color:var(--accent)"></span>full-twin run (fill = twin value)</span>' : '';
}
function mapPos(e: PointerEvent | MouseEvent) {
  const cv = $<HTMLCanvasElement>('#map'), r = cv.getBoundingClientRect();
  const pw = r.width - box.l - box.r, ph = r.height - box.t - box.b;
  const fx = (e.clientX - r.left - box.l) / pw, fy = 1 - (e.clientY - r.top - box.t) / ph;
  return fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1 ? {fx, fy, px: e.clientX - r.left, py: e.clientY - r.top} : undefined;
}
function mapHover(e: PointerEvent) {
  const tip = $('#map-tip'), p = mapPos(e);
  if (!p || !surrogate.weights) { tip.style.display = 'none'; return; }
  const rec = mapRecipe(p.fx, p.fy), y = predict(rec);
  tip.innerHTML = `<div class="tip-x">${C(rec.T).toFixed(0)} °C · CH₄ ${fmt(rec.FCH4)} sccm</div><div>coverage<b>${(100 * y.cov).toFixed(1)} %</b></div><div>domain size<b>${y.d.toFixed(0)} µm</b></div><div>spread<b>${y.sd.toFixed(3)}</b></div><div class="hint">click: run the full twin here</div>`;
  tip.style.display = 'block'; tip.style.left = `${Math.min(p.px + 14, (e.target as HTMLElement).clientWidth - 170)}px`; tip.style.top = `${p.py + 10}px`;
}
async function mapClick(e: MouseEvent) {
  const p = mapPos(e); if (!p || !surrogate.weights) return;
  const rec = mapRecipe(p.fx, p.fy), y = predict(rec);
  setStatus(`Running the full twin at ${C(rec.T).toFixed(0)} °C, CH₄ ${fmt(rec.FCH4)} sccm…`, 'busy');
  try {
    const out = await twinForRecipe(rec);
    clicks.push({...rec, out});
    setStatus(`Twin: coverage ${(100 * out.cov).toFixed(1)} %, ${out.d.toFixed(0)} µm · surrogate said ${(100 * y.cov).toFixed(1)} %, ${y.d.toFixed(0)} µm`);
    drawMap();
  } catch (err) { setStatus(String((err as Error).message ?? err).slice(0, 200), 'error'); }
}

/** Ten more Halton recipes (from the candidate pool) through the twin, appended to the dataset, then retrain. */
async function runMore() {
  const btn = $<HTMLButtonElement>('#more10'); btn.disabled = true;
  try {
    for (let k = 0; k < 10; k++) {
      if (stored.length + surrogate.extraRuns.length >= N_MAX) { setStatus(`Dataset at the ${N_MAX}-run capacity of TrainEnsemble`); break; }
      const rec = recipeFromUnit(haltonPoint(POOL_START + POOL_SIZE + extraUsed++)); // after the active-learning pool
      setStatus(`Twin run ${k + 1}/10: ${C(rec.T).toFixed(0)} °C, CH₄ ${fmt(rec.FCH4)}, H₂ ${fmt(rec.FH2)} sccm, ${rec.tG.toFixed(0)} min`, 'busy');
      const out = await twinForRecipe(rec);
      if (Number.isFinite(out.cov)) surrogate.extraRuns.push({recipe: rec, out});
      renderDatasetLine();
    }
    changed();
    await train();
  } catch (e) { setStatus(String((e as Error).message ?? e).slice(0, 300), 'error'); }
  finally { btn.disabled = false; }
}
