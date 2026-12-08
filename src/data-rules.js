// Uncertainty rule for the Rein et al. 2024 points, shared by the model-package generator and the page.
// Fig. 4 error bars overlap and are not all recoverable, so those points get a floor of 0.05 um/s.
// The Fig. S10 etching error bars lie inside the markers, about +/-1-2 % (data/PROVENANCE.md),
// so those points use 2 % of the rate.
export const SIGMA_FLOOR = 0.05; // um/s
export const S10_RELATIVE = 0.02;
export function reinSigma(row) {
  const rate = +row.growth_rate_um_per_s, dig = +row.digitization_uncertainty_um_per_s || 0;
  return /Fig\. S10/.test(row.source) ? Math.max(S10_RELATIVE * Math.abs(rate), dig) : Math.max(SIGMA_FLOOR, dig);
}
