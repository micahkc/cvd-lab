// The stored twin runs (data/twin_runs.csv) as {index, split, recipe, out}; completed runs only.
import {readFile} from 'node:fs/promises';

/** The stored dataset as runs: [{recipe, out, split}] in CSV order (completed runs only). */
export async function storedRuns() {
  const text = await readFile(new URL('../data/twin_runs.csv', import.meta.url), 'utf8');
  const [head, ...lines] = text.trim().split('\n');
  const k = head.split(',');
  return lines.map(l => Object.fromEntries(l.split(',').map((v, i) => [k[i], v]))).filter(r => r.coverage !== '').map(r => ({
    index: +r.index, split: r.split, recipe: {T: +r.T_K, FCH4: +r.FCH4_sccm, FH2: +r.FH2_sccm, tG: +r.tGrowth_min},
    out: {cov: +r.coverage, d: +r.domain_um, foilT: +r.foilT_growth_K, covSpread: +r.coverage_spread},
  }));
}

