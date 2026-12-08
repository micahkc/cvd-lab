// Recipe space, sampling and output transforms for the surrogate, shared by the page, the headless
// scripts and the Sim2L wrapper so that the same seeds give the same recipes everywhere.

/** Inputs varied by the surrogate; everything else stays at the Simulate-step defaults. */
export const SPACE = {
  T: {lo: 1223.15, hi: 1333.15, unit: 'K', label: 'Growth T'},            // 950-1060 C
  logFCH4: {lo: Math.log10(0.05), hi: 1, unit: 'log10 sccm', label: 'CH4'}, // 0.05-10 sccm
  FH2: {lo: 10, hi: 40, unit: 'sccm', label: 'H2'},                        // CH4/H2 <= 1 (COMPILER-ISSUES #10)
  tG: {lo: 2, hi: 240, unit: 'min', label: 'Growth time'},
};
export const KEYS = ['T', 'logFCH4', 'FH2', 'tG'];
export const FIXED = {ramp: 20, tAnneal: 30, P: 50, FAr: 0, FH2Anneal: 10};
export const DATASET_SIZE = 300;
export const POOL_START = DATASET_SIZE + 1; // the pool continues the same Halton sequence
export const POOL_SIZE = 2000;
export const HELD_OUT_EVERY = 5;            // every 5th stored run is held out (20 %)

/** Radical inverse of i in the given base (same as CVDLab.Design.halton). */
export function halton(i, base) {
  let h = 0, f = 1, n = i;
  while (n > 0) { f /= base; h += f * (n % base); n = Math.floor(n / base); }
  return h;
}
/** Point i (from 1) of the 4-D Halton sequence in the unit box. */
export const haltonPoint = i => [halton(i, 2), halton(i, 3), halton(i, 5), halton(i, 7)];

/** Unit-box point -> recipe {T [K], FCH4 [sccm], FH2 [sccm], tG [min]}. */
export function recipeFromUnit(z) {
  const v = KEYS.map((k, j) => SPACE[k].lo + z[j] * (SPACE[k].hi - SPACE[k].lo));
  return {T: v[0], FCH4: 10 ** v[1], FH2: v[2], tG: v[3]};
}
/** Recipe -> normalized surrogate inputs in [-1, 1]. */
export function featuresOf(r) {
  const v = [r.T, Math.log10(r.FCH4), r.FH2, r.tG];
  return KEYS.map((k, j) => 2 * (v[j] - SPACE[k].lo) / (SPACE[k].hi - SPACE[k].lo) - 1);
}

/** Output transforms: logit(coverage) and log(domain size), scaled to order one. */
export const COV_CLIP = 1e-4, D_FLOOR = 1;
export const toTargets = o => [Math.log(Math.min(Math.max(o.cov, COV_CLIP), 1 - COV_CLIP) / (1 - Math.min(Math.max(o.cov, COV_CLIP), 1 - COV_CLIP))) / 4,
  (Math.log(Math.max(o.d, D_FLOOR)) - 4) / 2];
export const fromTargets = y => ({cov: 1 / (1 + Math.exp(-4 * y[0])), d: Math.exp(2 * y[1] + 4)});

/** Twin parameter overrides and end time for a recipe (stops 60 s after CH4 is switched off). */
export function twinRun(r) {
  const tGrowthStart = (r.T - 298.15) / (FIXED.ramp / 60) + FIXED.tAnneal * 60;
  return {
    overrides: {'recipe.Tgrowth': r.T, 'recipe.FCH4Growth': r.FCH4, 'recipe.FH2Growth': r.FH2, 'recipe.tGrowth': r.tG * 60},
    tGrowthStart, tEnd: tGrowthStart + r.tG * 60 + 60,
  };
}
/** Outputs of a twin run from its time series (arrays indexed like `time`). */
export function twinOutputs(time, get, tGrowthStart, tGrowthEnd) {
  const last = time.length - 1;
  const grow = time.map(t => t >= tGrowthStart && t <= tGrowthEnd);
  const fT = get('foilT').filter((_, i) => grow[i]);
  return {
    cov: get('coverage')[last], d: get('domainSize')[last],
    foilT: fT.reduce((a, b) => a + b, 0) / Math.max(fT.length, 1),
    covSpread: Math.abs(get('growth.coverage[1]')[last] - get('growth.coverage[2]')[last]),
  };
}

/** Small seeded PRNG (mulberry32) for the random baseline and cold starts. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
