// Usage: node scripts/run.mjs CVDLab.Examples.StandardRecipe [tEnd] [dt] [var ...]
import {simulate} from './rumoca-node.mjs';
const [model, tEnd = '9000', dt = '60', ...vars] = process.argv.slice(2);
const res = await simulate(model, {tEnd: +tEnd, dt: +dt});
console.log(`${model}: ${res.names.length} variables, ${res.time.length} samples, ${res.ms.toFixed(0)} ms`);
const show = vars.length ? vars : res.names.filter(n => !n.includes('['));
for (const v of show) {
  const s = res.series[v]; if (!s) { console.log(v, 'missing'); continue; }
  const pick = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map(f => s[Math.min(s.length - 1, Math.round(f * (s.length - 1)))]);
  console.log(v.padEnd(28), pick.map(x => (+x).toPrecision(5)).join(' '));
}
