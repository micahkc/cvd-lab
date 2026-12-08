// ⑦ Export: everything needed to reproduce the page, plus the twin as an FMU and the Sim2L wrapper.
import {$, bundle, project, sources, markDone} from '../app';
// @ts-ignore shared plain-JS module
import {zip} from '../zip.js';

const base = import.meta.env.BASE_URL;
const assets: {file: string; label: string; note: string}[] = (bundle as any).exportAssets ?? [];

function download(name: string, data: BlobPart, type = 'application/octet-stream') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], {type}));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  markDone('export');
}

export function initExport() {
  const items: {label: string; note: string; act: () => void}[] = [
    {label: 'Modelica sources (.zip)', note: `${Object.keys(sources()).length} files${Object.keys(project.edits).length ? `, including your ${Object.keys(project.edits).length} edited` : ''}; open with any Modelica tool or the Rumoca CLI`,
      act: () => download('CVDLab-modelica.zip', zip(Object.fromEntries(Object.entries(sources()).map(([p, t]) => [`models/${p}`, t]))) as BlobPart, 'application/zip')},
    {label: 'Project (.json)', note: 'recipe, kinetics choice, calibrated parameters, edits; Import it from the Project menu',
      act: () => download('cvd-lab-project.json', JSON.stringify(project, null, 2), 'application/json')},
    {label: 'Twin-run dataset (.csv)', note: `${bundle.twinRuns.length} full-twin runs on Halton recipes · SHA-256 ${bundle.twinRunsSha256.slice(0, 12)}…`,
      act: () => download('twin_runs.csv', bundle.twinRunsCsv, 'text/csv')},
    {label: 'Validation benchmark (.json)', note: 'Rein 2024 and Li 2010 error tables, gradient checks, recipe design',
      act: () => download('benchmark.json', JSON.stringify((bundle as any).benchmark ?? {}, null, 2), 'application/json')},
    {label: 'Surrogate and active-learning benchmark (.json)', note: 'held-out accuracy, active learning vs random, every recorded search',
      act: () => download('al-benchmark.json', JSON.stringify((bundle as any).alBenchmark ?? {}, null, 2), 'application/json')},
  ];
  $('#downloads').innerHTML = items.map((it, i) => `<div class="dl"><button data-dl="${i}">${it.label}</button><span class="hint">${it.note}</span></div>`).join('') +
    assets.map(a => `<div class="dl"><a class="button" href="${base}${a.file}" download>${a.label}</a><span class="hint">${a.note}</span></div>`).join('');
  for (const b of $('#downloads').querySelectorAll<HTMLButtonElement>('[data-dl]')) b.addEventListener('click', () => items[+b.dataset.dl!].act());
  for (const a of $('#downloads').querySelectorAll('a')) a.addEventListener('click', () => markDone('export'));
}
