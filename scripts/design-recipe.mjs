// Headless twin-in-the-loop recipe design: optimize (Modelica), verify in the full twin, correct, repeat.
import {simulate, last} from './rumoca-node.mjs';
import {nextTargets, meetsGoal, recipeOverrides, maxPasses} from '../src/design-loop.js';

export async function designRecipe(goal = {covTarget: 0.99, dTarget: 200}, opt = {}) {
  let targets = {...goal};
  const passes = [];
  for (let pass = 1; pass <= maxPasses; pass++) {
    const o = await simulate('CVDLab.Design.OptimizeRecipe', {tEnd: 1500, dt: 1500, overrides: {...opt, ...targets}});
    const best = {T: last(o, 'Tgrowth'), FCH4: last(o, 'FCH4'), tGrowth: last(o, 'tGrowth'), cov: last(o, 'covBest'), d: last(o, 'dBest')};
    const ov = recipeOverrides(best);
    const tEnd = (best.T - 298.15) / (20 / 60) + 1800 + ov['recipe.tGrowth'] + 120; // read after CH4 stops
    const r = await simulate('CVDLab.Examples.StandardRecipe', {tEnd, dt: 60, overrides: ov});
    const grow = Array.from(r.series['recipe.phase'], v => Math.round(v) === 3);
    const fT = Array.from(r.series.foilT).filter((_, i) => grow[i]);
    const twin = {cov: last(r, 'coverage'), d: last(r, 'domainSize'), foilT: fT.reduce((a, b) => a + b, 0) / fT.length};
    passes.push({pass, targets, best, twin, optMs: o.ms, twinMs: r.ms});
    if (meetsGoal(goal, twin)) break;
    targets = nextTargets(goal, targets, twin);
  }
  return {goal, passes, met: meetsGoal(goal, passes.at(-1).twin)};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const res = await designRecipe();
  for (const p of res.passes) console.log(JSON.stringify(p));
  console.log('met', res.met);
}
