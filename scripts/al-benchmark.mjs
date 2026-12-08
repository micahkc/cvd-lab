// Surrogate accuracy and the active-learning benchmark, headless (same WASM build as the browser).
//  1. Trains the ensemble on the stored twin runs (training split) and scores the held-out runs.
//  2. Runs active learning (cold and reusing stored runs) and random sampling for fixed seeds, in
//     parallel worker threads, and records the best verified growth time after each new twin run.
// Usage: node scripts/al-benchmark.mjs [--seeds 5] [--workers 8] [--json out.json]
import {Worker, isMainThread, parentPort, workerData} from 'node:worker_threads';
import {fileURLToPath} from 'node:url';
import {writeFile} from 'node:fs/promises';
import {storedRuns} from './stored-runs.mjs';
export {storedRuns};
import {simulate, openSession} from './rumoca-node.mjs';
import {fromTargets, toTargets, featuresOf} from '../src/surrogate-space.js';
import {search, band, N_MAX, ITERS_FIRST, BUDGET, sessionParams, roundOutputs, roundResult, acquireInputs, acquireOutputs} from '../src/active-learning.js';
import {NK, NP} from '../src/mlp.js';

export const GOAL = {covTarget: 0.99, dTarget: 200};

/** TrainEnsemble headless on the stored runs (training split): final weights, proposal and predictions. */
export async function trainHeadless(params = {}) {
  const t0 = performance.now();
  const s = await openSession('CVDLab.Surrogate.TrainEnsemble', params);
  const iters = params.iters ?? ITERS_FIRST;
  const names = [...roundOutputs, 'next', 'nextScore', 'nextMean', ...Array.from({length: 2 * N_MAX}, (_, i) => `pred[${i + 1}]`), ...Array.from({length: 2 * N_MAX}, (_, i) => `spread[${i + 1}]`)];
  const v = s.round([], iters + 1, names);
  s.free();
  return {...roundResult(v), next: v.next, nextScore: v.nextScore, nextMean: v.nextMean, pred: Array.from({length: 2 * N_MAX}, (_, i) => v[`pred[${i + 1}]`]), spread: Array.from({length: 2 * N_MAX}, (_, i) => v[`spread[${i + 1}]`]),
    compileMs: s.compileMs, ms: performance.now() - t0};
}

/** Train on the training split; parity statistics on the held-out split. */
export async function surrogateAccuracy() {
  const runs = await storedRuns();
  const train = runs.filter(r => r.split === 'train');
  const t0 = performance.now();
  const t = await trainHeadless(); // defaults: Surrogate.TwinRuns, training split, tuned settings
  const ms = performance.now() - t0;
  const rows = runs.map((r, i) => {
    const pred = fromTargets([t.pred[2 * i], t.pred[2 * i + 1]]);
    return {split: r.split, cov: r.out.cov, d: r.out.d, covPred: pred.cov, dPred: pred.d,
      covSd: t.spread[2 * i], dSd: t.spread[2 * i + 1], yCov: toTargets(r.out)[0], yD: toTargets(r.out)[1], yCovPred: t.pred[2 * i], yDPred: t.pred[2 * i + 1]};
  });
  const stats = split => {
    const s = rows.filter(r => r.split === split);
    const rmse = (a, b) => Math.sqrt(s.reduce((acc, r) => acc + (a(r) - b(r)) ** 2, 0) / s.length);
    const r2 = (a, b) => { const m = s.reduce((acc, r) => acc + a(r), 0) / s.length; return 1 - s.reduce((acc, r) => acc + (a(r) - b(r)) ** 2, 0) / s.reduce((acc, r) => acc + (a(r) - m) ** 2, 0); };
    const grown = s.filter(r => r.cov > 0.01); // domain size is only meaningful where graphene grew
    const relD = grown.map(r => Math.abs(r.dPred / r.d - 1)).sort((a, b) => a - b);
    return {n: s.length, coverageRmsePoints: 100 * rmse(r => r.cov, r => r.covPred), coverageR2: r2(r => r.cov, r => r.covPred),
      domainMedianRelErr: relD[Math.floor(relD.length / 2)], domainN: grown.length, logDomainR2: r2(r => Math.log(Math.max(r.d, 1)), r => Math.log(r.dPred))};
  };
  // Speed: one surrogate evaluation (all five members) in JS vs one twin run
  // features exactly as stored in Surrogate.TwinRuns (7 significant digits), for the JS-mirror check
  const features = runs.map(r => featuresOf(r.recipe).map(v => +v.toPrecision(7)));
  return {nTrain: train.length, nHeldOut: runs.length - train.length, iters: ITERS_FIRST, trainMs: ms, compileMs: t.compileMs, train: stats('train'), heldOut: stats('held_out'), parity: rows, weights: t.w, features};
}

let trainer, acquirer; // compiled once per worker, reused across rounds and searches
async function job({mode, seed}) {
  const {runTwin} = await import('./twin-run.mjs');
  const train = async (inputs, {iters, used}) => {
    trainer ??= await openSession('CVDLab.Surrogate.ActiveLearningStep');
    acquirer ??= await openSession('CVDLab.Surrogate.AcquireNext', sessionParams(GOAL));
    const t = roundResult(trainer.round(inputs, iters + 2, roundOutputs));
    return {...t, ...acquirer.round(acquireInputs(t.w, used), 1, acquireOutputs)};
  };
  return search({mode, seed, goal: GOAL, stored: await storedRuns(), train, twin: runTwin});
}

if (!isMainThread) {
  parentPort.on('message', async j => { try { parentPort.postMessage({ok: true, res: await job(j)}); } catch (e) { parentPort.postMessage({ok: false, error: String(e?.stack ?? e)}); } });
} else if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const j = args.indexOf(k); return j >= 0 ? args[j + 1] : d; };
  const seeds = Array.from({length: +opt('--seeds', 5)}, (_, i) => i + 1);
  const out = {goal: GOAL, budget: BUDGET};
  if (!args.includes('--skip-accuracy')) {
    out.surrogate = await surrogateAccuracy();
    const {parity, weights, features, ...summary} = out.surrogate;
    console.error('surrogate', JSON.stringify(summary));
  }
  const jobs = [...seeds.map(seed => ({mode: 'random', seed})), ...seeds.map(seed => ({mode: 'cold', seed})), {mode: 'reuse', seed: 1}];
  const results = [];
  const t0 = Date.now();
  await Promise.all(Array.from({length: Math.min(+opt('--workers', 8), jobs.length)}, () => new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url));
    const next = () => { const j = jobs.shift(); if (!j) { w.terminate(); resolve(); } else w.postMessage(j); };
    w.on('message', m => {
      if (!m.ok) { reject(new Error(m.error)); return; }
      results.push(m.res);
      console.error(`${m.res.mode} seed ${m.res.seed}: best ${m.res.final.tG.toFixed?.(1)} min after ${m.res.runs.length} runs (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
      next();
    });
    w.on('error', reject);
    next();
  })));
  const by = mode => results.filter(r => r.mode === mode).sort((a, b) => a.seed - b.seed);
  // new twin runs until a verified recipe meets the goal (0 if the stored runs already contain one)
  const firstHit = r => Number.isFinite(r.startBest) ? 0 : (i => i < 0 ? Infinity : i + 1)(r.curve.findIndex(Number.isFinite));
  out.curves = Object.fromEntries(['random', 'cold', 'reuse'].map(m => [m, {band: band(by(m).map(r => r.curve)), runsToGoal: by(m).map(firstHit), startBest: by(m).map(r => r.startBest), finalBest: by(m).map(r => r.final.tG), seeds: by(m).map(r => r.seed)}]));
  out.searches = results.map(({weights, ...r}) => r);
  const f = opt('--json', 'al-benchmark.json');
  await writeFile(f, JSON.stringify(out, (k, v) => v === Infinity ? null : v));
  console.error('wrote', f);
}
