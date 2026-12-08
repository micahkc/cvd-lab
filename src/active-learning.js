// Active-learning recipe search, shared by the page and the headless benchmark.
// The surrogate is trained and the next recipe is chosen in Modelica (CVDLab.Surrogate.TrainEnsemble);
// every chosen recipe is verified in the full furnace twin. Callers supply two runners:
//   train(inputs, {iters}, acquire) -> {w, next, nextScore, nextMean, L}: one round of Surrogate.ActiveLearningStep
//                             (a session compiled once; set inputs, reset, advance to iters + 2), then
//                             Surrogate.AcquireNext with the new weights (acquireInputs / acquireOutputs)
//   twin(recipe)           -> {cov, d, foilT, covSpread, status}  (runs the full twin)
import {haltonPoint, recipeFromUnit, featuresOf, toTargets, rng, POOL_START, POOL_SIZE} from './surrogate-space.js';
import {meetsGoal} from './design-loop.js';

export const N_MAX = 340;        // TrainEnsemble capacity
export const COLD_START = 5;     // random twin runs before the first surrogate in cold mode
export const BUDGET = 20;        // new twin runs per search
export const ITERS_FIRST = 2000; // Adam iterations for the first fit (scripts/tune-surrogate.mjs)
export const ITERS_WARM = 500;   // ... for each warm-started refit
export const KAPPA = 1.5;

export const poolRecipe = c => recipeFromUnit(haltonPoint(POOL_START + c - 1)); // c from 1

export const NW = 1210, N_POOL = 2000;
/** Session parameters: ActiveLearningStep takes none; AcquireNext takes the goal and kappa. */
export const sessionParams = goal => ({kappa: KAPPA, covTarget: goal.covTarget, dTarget: goal.dTarget});
/** Names read back after a training round. */
export const roundOutputs = [...Array.from({length: 5}, (_, i) => `L[${i + 1}]`), ...Array.from({length: NW}, (_, i) => `w[${i + 1}]`)];
/** AcquireNext: inputs from the new weights and the used candidates; outputs read after advancing to 1. */
export const acquireInputs = (w, used) => [...w.map((v, j) => [`w[${j + 1}]`, v]), ...Array.from({length: N_POOL}, (_, c) => [`used[${c + 1}]`, used.has(c + 1) ? 1 : 0])];
export const acquireOutputs = ['next', 'nextScore', 'nextMean'];

/** Inputs for one ActiveLearningStep round from a list of runs ({recipe, out}). Every input is set every round. */
export function trainInputs(runs, {w0, iters, used}) {
  const ok = runs.filter(r => Number.isFinite(r.out.cov));
  if (ok.length > N_MAX) throw new Error(`more than ${N_MAX} runs`);
  const p = [['iters', iters], ['warm', w0 ? 1 : 0]];
  for (let i = 0; i < N_MAX; i++) {
    const r = ok[i];
    const x = r ? featuresOf(r.recipe) : [0, 0, 0, 0], y = r ? toTargets(r.out) : [0, 0];
    x.forEach((v, j) => p.push([`X[${4 * i + j + 1}]`, v]));
    y.forEach((v, j) => p.push([`Y[${2 * i + j + 1}]`, v]));
    p.push([`use[${i + 1}]`, r ? 1 : 0]);
  }
  for (let j = 0; j < NW; j++) p.push([`w0[${j + 1}]`, w0 ? w0[j] : 0]);
  return p;
}
/** Read a round's result from the name -> value map. */
export const roundResult = v => ({L: Array.from({length: 5}, (_, i) => v[`L[${i + 1}]`]), w: Array.from({length: NW}, (_, i) => v[`w[${i + 1}]`])});

/** Shortest verified growth time that meets the goal, or Infinity. */
export function bestVerified(runs, goal) {
  let best = {tG: Infinity};
  for (const r of runs) if (Number.isFinite(r.out.cov) && meetsGoal(goal, r.out) && r.recipe.tG < best.tG) best = {tG: r.recipe.tG, recipe: r.recipe, out: r.out};
  return best;
}

/**
 * One search. mode: 'random' | 'cold' | 'reuse'. stored: the TwinRuns dataset as runs (used by 'reuse').
 * Returns {mode, seed, runs (new twin runs, in order), curve (best verified growth time after each new run), final}.
 */
export async function search({mode, seed = 1, budget = BUDGET, goal, stored = [], train, twin, onEvent = () => {}}) {
  const rand = rng(seed * 7919 + (mode === 'random' ? 1 : 2));
  const used = new Set();
  const fresh = [];
  const known = mode === 'reuse' ? [...stored] : [];
  const curve = [];
  const randomPick = () => { let c; do c = 1 + Math.floor(rand() * POOL_SIZE); while (used.has(c)); return c; };
  const runOne = async (c, how, extra = {}) => {
    used.add(c);
    const recipe = poolRecipe(c);
    onEvent({type: 'twin-start', recipe, how, pool: c, n: fresh.length + 1});
    const out = await twin(recipe);
    const run = {pool: c, recipe, out, how, ...extra};
    fresh.push(run); known.push(run);
    const best = bestVerified(known, goal);
    curve.push(best.tG);
    onEvent({type: 'twin-done', run, best, n: fresh.length});
  };
  let w;
  while (fresh.length < budget) {
    if (mode === 'random' || (mode === 'cold' && fresh.length < COLD_START)) { await runOne(randomPick(), 'random'); continue; }
    onEvent({type: 'train-start', n: known.length});
    const iters = w ? ITERS_WARM : ITERS_FIRST;
    const t = await train(trainInputs(known, {w0: w, iters, used}), {iters, used});
    w = t.w;
    onEvent({type: 'train-done', ...t});
    const c = Math.round(t.next);
    if (!(c >= 1 && c <= POOL_SIZE) || used.has(c)) { await runOne(randomPick(), 'random (acquisition returned no new candidate)'); continue; }
    await runOne(c, 'acquired', {lcb: t.nextScore, predicted: t.nextMean});
  }
  const startBest = mode === 'reuse' ? bestVerified(stored, goal).tG : Infinity;
  return {mode, seed, startBest, runs: fresh, curve, final: bestVerified(known, goal), weights: w};
}

/** Pointwise median and 25/75 % band of several curves (Infinity = goal not met yet). */
export function band(curves) {
  const n = Math.max(...curves.map(c => c.length));
  const q = (a, p) => { const s = [...a].sort((x, y) => x - y); const i = (s.length - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
  return Array.from({length: n}, (_, i) => { const v = curves.map(c => c[Math.min(i, c.length - 1)]); return {median: q(v, 0.5), p25: q(v, 0.25), p75: q(v, 0.75)}; });
}
