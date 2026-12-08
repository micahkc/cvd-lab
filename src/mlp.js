// Forward pass of CVDLab.Surrogate.mlp in JavaScript, for the instant map only (thousands of
// evaluations while the pointer moves). Same packing as the Modelica code; a test checks that both
// give the same numbers for the same weights.
export const NIN = 4, NH = 12, NOUT = 2, NK = 5;
export const NP = NH * NIN + NH + NH * NH + NH + NOUT * NH + NOUT;
const oB1 = NH * NIN, oW2 = oB1 + NH, oB2 = oW2 + NH * NH, oW3 = oB2 + NH, oB3 = oW3 + NOUT * NH;

export function mlp(w, off, x) {
  const a1 = new Array(NH), a2 = new Array(NH), y = new Array(NOUT);
  for (let h = 0; h < NH; h++) { let s = w[off + oB1 + h]; for (let i = 0; i < NIN; i++) s += w[off + h * NIN + i] * x[i]; a1[h] = Math.tanh(s); }
  for (let h = 0; h < NH; h++) { let s = w[off + oB2 + h]; for (let i = 0; i < NH; i++) s += w[off + oW2 + h * NH + i] * a1[i]; a2[h] = Math.tanh(s); }
  for (let o = 0; o < NOUT; o++) { let s = w[off + oB3 + o]; for (let i = 0; i < NH; i++) s += w[off + oW3 + o * NH + i] * a2[i]; y[o] = s; }
  return y;
}
/** Ensemble mean and spread on the transformed scale. */
export function ensemble(w, x) {
  const ys = Array.from({length: NK}, (_, m) => mlp(w, m * NP, x));
  const mean = [0, 1].map(o => ys.reduce((a, y) => a + y[o], 0) / NK);
  const sd = [0, 1].map(o => Math.sqrt(ys.reduce((a, y) => a + (y[o] - mean[o]) ** 2, 0) / (NK - 1)));
  return {mean, sd, members: ys};
}
