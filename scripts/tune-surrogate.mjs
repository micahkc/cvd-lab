// Chooses the surrogate's training length and learning rate on a validation split carved from the
// training runs (every 4th training run). The held-out runs are not used. Writes surrogate-tuning.json.
// Usage: node scripts/tune-surrogate.mjs
import {writeFile} from 'node:fs/promises';
import {Worker, isMainThread, parentPort} from 'node:worker_threads';
import {fileURLToPath} from 'node:url';
import {openSession} from './rumoca-node.mjs';
import {storedRuns} from './stored-runs.mjs';
import {fromTargets} from '../src/surrogate-space.js';

export const CONFIGS = [[2000, 0.02], [2000, 0.03], [4000, 0.01], [4000, 0.02], [4000, 0.03], [8000, 0.01]].map(([iters, lr]) => ({iters, lr, lambda: 1e-5}));

async function score({iters, lr, lambda}) {
  const runs = await storedRuns();
  let ti = 0;
  const role = runs.map(r => r.split !== 'train' ? 'held' : (ti++ % 4 === 3 ? 'val' : 'fit'));
  const params = {iters, lr, lambda};
  role.forEach((x, i) => { params[`use[${i + 1}]`] = x === 'fit' ? 1 : 0; });
  const s = await openSession('CVDLab.Surrogate.TrainEnsemble', params);
  const v = s.round([], iters + 1, Array.from({length: 680}, (_, i) => `pred[${i + 1}]`));
  s.free();
  const st = which => {
    const x = runs.map((r, i) => ({r, p: fromTargets([v[`pred[${2 * i + 1}]`], v[`pred[${2 * i + 2}]`]]), k: role[i]})).filter(q => q.k === which);
    const g = x.filter(q => q.r.out.cov > 0.01).map(q => Math.abs(q.p.d / q.r.out.d - 1)).sort((a, b) => a - b);
    return {coverageRmsePoints: 100 * Math.sqrt(x.reduce((a, q) => a + (q.r.out.cov - q.p.cov) ** 2, 0) / x.length), domainMedianRelErr: g[g.length >> 1]};
  };
  return {iters, lr, lambda, fit: st('fit'), validation: st('val')};
}

if (!isMainThread) parentPort.on('message', async c => parentPort.postMessage(await score(c)));
else if (import.meta.url === `file://${process.argv[1]}`) {
  const results = await Promise.all(CONFIGS.map(c => new Promise(res => { const w = new Worker(fileURLToPath(import.meta.url)); w.on('message', m => { w.terminate(); res(m); }); w.postMessage(c); })));
  const best = [...results].sort((a, b) => a.validation.coverageRmsePoints - b.validation.coverageRmsePoints)[0];
  const cheap = results.filter(r => r.validation.coverageRmsePoints <= best.validation.coverageRmsePoints + 0.05).sort((a, b) => a.iters - b.iters)[0];
  const out = {rule: 'lowest validation coverage RMSE; the cheapest configuration within 0.05 points of it is chosen', results, chosen: {iters: cheap.iters, lr: cheap.lr, lambda: cheap.lambda}};
  await writeFile('surrogate-tuning.json', JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out.chosen), results.map(r => `${r.iters}/${r.lr}: val ${r.validation.coverageRmsePoints.toFixed(2)}`).join('; '));
}
