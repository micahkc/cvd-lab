// One full-twin run for a recipe, headless: the function the dataset generator, the active-learning
// benchmark and the Sim2L wrapper all call. Same @cognipilot/rumoca WASM build as the browser.
import {runLikeBrowser} from './rumoca-node.mjs';
import {twinRun, twinOutputs} from '../src/surrogate-space.js';

const RETRY_DT = [60, 45, 90]; // a different output interval changes the solver's step sequence (COMPILER-ISSUES #10); same list in src/steps/simulate.ts

/** Returns {cov, d, foilT, covSpread, status, ms}; status is 'ok', 'retried' or the last error. */
export async function runTwin(recipe, model = 'CVDLab.Examples.StandardRecipe') {
  const {overrides, tGrowthStart, tEnd} = twinRun(recipe);
  let err;
  for (const [attempt, dt] of RETRY_DT.entries()) {
    try {
      // the browser worker's session loop (src/rumoca.worker.ts), so page and benchmark agree bit for bit
      const r = await runLikeBrowser(model, {tEnd, frame: dt, parameters: overrides, keep: ['coverage', 'domainSize', 'foilT', 'growth.coverage']});
      const get = n => r.series[n];
      return {...twinOutputs(r.time, get, tGrowthStart, tGrowthStart + recipe.tG * 60), status: attempt ? 'retried' : 'ok', ms: Math.round(r.compileMs + r.runMs)};
    } catch (e) { err = String(e?.message ?? e).split('\n')[0].slice(0, 160); }
  }
  return {cov: NaN, d: NaN, foilT: NaN, covSpread: NaN, status: 'failed: ' + err, ms: 0};
}
