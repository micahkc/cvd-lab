// CVD Lab: a progressive walkthrough. Each step does one thing, shows the Modelica that does it, and
// hands its result to the next (calibrated kinetics, trained surrogate, designed recipe).
import './style.css';
import {$, $$, bundle, project, setProject, saveProject, clearProject, sim, setStatus, compilerLabel, onChange, CHIPS, CHIP_TIPS, kineticsLabel, surrogate, done} from './app';
import {initSourcePane, openSource, sourceFor, reloadEditor} from './source-pane';
import {renderDiagram} from './steps/model';
import {initSimulate, applyRecipeToForm, runFurnace, recipeInputs, refreshKineticsLine} from './steps/simulate';
import {initValidate} from './steps/validate';
import {initLearn} from './steps/learn';
import {initDesign} from './steps/design';
import {initExport} from './steps/export';

const STEPS = ['model', 'simulate', 'compare', 'calibrate', 'learn', 'design', 'export'];
const PRIMARY: Record<string, string> = {simulate: '#run', compare: '#replay', calibrate: '#calibrate', learn: '#train', design: '#design'};
let step = 'simulate';

$('#version').textContent = compilerLabel;
$('#version').title = `Every run on this page uses ${compilerLabel}, WASM SHA-256 ${bundle.compiler.wasmSha256}; BENCHMARK.md records the same string.`;
setStatus('Loading the Rumoca compiler (WebAssembly, ~37 MB)…', 'busy');
sim.ready.then(r => setStatus(`Rumoca ${r.version} ready`)).catch(e => setStatus(String(e), 'error'));

// ---- steps ---------------------------------------------------------------------------------------
function show(s: string) {
  if (!STEPS.includes(s)) s = 'simulate';
  step = s;
  for (const a of $$<HTMLAnchorElement>('#stepper a')) a.setAttribute('aria-current', String(a.dataset.step === s));
  document.title = `CVD Lab · step ${STEPS.indexOf(s) + 1} of ${STEPS.length}: ${s[0].toUpperCase()}${s.slice(1)}`;
  for (const sec of $$<HTMLElement>('section.step')) sec.hidden = sec.dataset.step !== s;
  const slot = $(`section.step[data-step="${s}"] [data-slot="validation"]`);
  if (slot) slot.append($('#validation'));
  $('#validation').hidden = !slot;
  $('#chips').innerHTML = CHIPS[s].map(c => `<span class="chip" ${CHIP_TIPS[c] ? `title="${CHIP_TIPS[c]}"` : ''}>${c}</span>`).join('');
  const cls = sourceFor(s);
  $('#workspace').classList.toggle('no-source', !cls);
  if (cls) openSource(cls);
  if (s === 'model') renderDiagram();
  window.dispatchEvent(new Event('resize'));
}
addEventListener('hashchange', () => show(location.hash.replace(/^#\//, '')));

// ---- pipeline state (what later steps will use); each part links to the step that produced it ---
function renderPipeline() {
  const parts = [
    `<a href="#/calibrate" title="Kinetic parameters used by the twin">θ: ${kineticsLabel[project.kinetics]}</a>`,
    `<a href="#/learn" title="Full-twin runs available to the surrogate">dataset: ${bundle.twinRuns.length + surrogate.extraRuns.length} runs (${bundle.twinRunsSha256.slice(0, 8)})</a>`,
    `<a href="#/learn" title="Ensemble of small networks in Modelica">surrogate: ${surrogate.weights ? `5 × MLP, trained on ${surrogate.trainedOn} runs` : 'untrained'}</a>`,
  ];
  $('#pipeline').innerHTML = parts.join('<span class="sep">▸</span>');
  refreshKineticsLine();
}
onChange(renderPipeline);

// ---- keyboard: Ctrl/⌘+Enter runs the current step's primary action -------------------------------
window.addEventListener('keydown', (e: KeyboardEvent) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { const b = PRIMARY[step] && $<HTMLButtonElement>(PRIMARY[step]); if (b && !b.disabled) { e.preventDefault(); b.click(); } }
});

// ---- project menu ---------------------------------------------------------------------------------
$('#save').addEventListener('click', () => { project.recipe = recipeInputs(); saveProject(); setStatus('Project saved in this browser'); ($('#project-menu') as HTMLDetailsElement).open = false; });
$('#export').addEventListener('click', () => {
  project.recipe = recipeInputs();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], {type: 'application/json'}));
  a.download = 'cvd-lab-project.json'; a.click(); URL.revokeObjectURL(a.href);
});
$<HTMLInputElement>('#import').addEventListener('change', async e => {
  const f = (e.target as HTMLInputElement).files?.[0]; if (!f) return;
  try {
    const p = JSON.parse(await f.text());
    if (p.version !== 2) throw new Error('version ' + p.version);
    setProject(p); applyRecipeToForm(); reloadEditor(); renderPipeline();
    setStatus(`Loaded ${f.name}${Object.keys(project.edits).length ? ` (${Object.keys(project.edits).length} edited files)` : ''}`);
  } catch (err) { setStatus('Not a CVD Lab project: ' + err, 'error'); }
});
$('#reset').addEventListener('click', () => { if (confirm('Discard edited Modelica files, recipe changes and calibrations?')) { clearProject(); location.reload(); } });

// ---- start ----------------------------------------------------------------------------------------
initSimulate();
initValidate();
initLearn();
initDesign();
initExport();
applyRecipeToForm();
initSourcePane(() => step, () => { const b = PRIMARY[step] && $<HTMLButtonElement>(PRIMARY[step]); if (b) b.click(); else show(step); });
renderPipeline();
show(location.hash.replace(/^#\//, '') || 'simulate');
// The furnace runs once in the background so step ② is ready when the user gets there.
sim.ready.then(() => { if (!done.has('simulate')) runFurnace(); });
