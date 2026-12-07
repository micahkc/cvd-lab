// Twin-in-the-loop recipe design, shared by the page and the headless scripts.
// The Modelica optimizer (CVDLab.Design.OptimizeRecipe) predicts with the growth kinetics alone.
// Each pass runs the proposed recipe through the full furnace twin and moves the optimizer's
// targets by the twin's shortfall (modifier adaptation), so the next pass aims to land on the goal.

const ext = c => -Math.log(Math.max(1 - c, 1e-12)); // extended coverage

/** Targets for the next pass: scale extended coverage and domain size by goal / twin result. */
export function nextTargets(goal, targets, twin) {
  return {
    covTarget: 1 - Math.exp(-ext(targets.covTarget) * ext(goal.covTarget) / ext(twin.cov)),
    dTarget: targets.dTarget * goal.dTarget / twin.d,
  };
}

/** Does the twin meet the goal? Coverage within 0.1 points, domain size within 1 %. */
export function meetsGoal(goal, twin) {
  return twin.cov >= goal.covTarget - 1e-3 && twin.d >= 0.99 * goal.dTarget;
}

/** Furnace recipe overrides for an optimizer result (temperatures in K, times in s). */
export function recipeOverrides(best) {
  return {'recipe.Tgrowth': best.T, 'recipe.FCH4Growth': best.FCH4, 'recipe.tGrowth': best.tGrowth * 60};
}

export const maxPasses = 3;
