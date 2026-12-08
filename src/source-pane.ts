// Source pane: the Modelica that produces the current step, editable, with Rumoca diagnostics.
// Edits mark the steps that use the file and offer "Recompile + rerun" in place.
import {$, $$, project, shippedSources, sim, sources, changed} from './app';

/** Files each step's models depend on (for "modified" marks and diagnostics badges). */
const TWIN = ['Examples', 'Furnace', 'Gas', 'Control', 'Kinetics', 'Interfaces', 'CVDLab/package.mo'];
/** Files each step depends on (an edit to one marks the step as modified). */
export const STEP_FILES: Record<string, string[]> = {
  model: TWIN,
  simulate: ['Recipes', ...TWIN],
  compare: ['Validation', 'Learning', 'Kinetics'],
  calibrate: ['Validation', 'Learning', 'Kinetics', 'Design'],
  learn: ['Surrogate'],
  design: ['Surrogate', 'Design', 'Examples', 'Kinetics'],
  export: ['Control', 'Examples'],
};
/** Files the code pane offers on each step: ① the twin itself, ② only the recipes. */
const STEP_MENU: Record<string, string[]> = {...STEP_FILES, simulate: ['Recipes']};
const inList = (path: string, list: string[]) => list.some(k => path === k || path.startsWith(`CVDLab/${k}/`));
let stepNow: () => string = () => 'model';
/** Where the source pane opens for each step. */
export const STEP_SOURCE: Record<string, string | undefined> = {
  model: 'Examples.TubeCVD', compare: 'Validation.ValidateKinetics',
  calibrate: 'Learning.rateLoss', learn: 'Surrogate.mlp', design: 'Surrogate.acquire', export: 'Control.ZonePID',
};

/** The class the source pane shows for a step; Simulate shows the selected recipe. */
export const sourceFor = (step: string) => step === 'simulate' ? project.experiment : STEP_SOURCE[step];

const fileUses = (path: string, step: string) => inList(path, STEP_FILES[step]);

type Editor = typeof import('./editor');
let editorMod: Editor | undefined;
let loading: Promise<Editor> | undefined;
let pending: {path: string; cls?: string} | undefined;

export function fileFor(qualified: string): {path: string; cls: string} {
  const parts = qualified.replace(/^CVDLab\./, '').split('.');
  const cls = parts.at(-1)!;
  const pkg = parts[0];
  const all = Object.keys(sources());
  const direct = all.find(p => p === `CVDLab/${pkg}/${parts[1]}.mo`);
  return {path: direct ?? (all.includes(`CVDLab/${pkg}/package.mo`) ? `CVDLab/${pkg}/package.mo` : 'CVDLab/package.mo'), cls};
}

async function ensureEditor(): Promise<Editor> {
  if (editorMod) return editorMod;
  loading ??= import('./editor').then(m => {
    m.mountEditor({
      shipped: shippedSources,
      edits: () => project.edits,
      setEdit(path, text) {
        if (text === undefined || text === shippedSources[path]) delete project.edits[path]; else project.edits[path] = text;
        markModified();
        changed();
      },
      diagnostics: path => newDiagnostics(path),
      onDiagnostics: (path, errors) => badge(path, errors),
      visible: path => inList(path, STEP_MENU[stepNow()] ?? []),
    });
    editorMod = m;
    return m;
  });
  return loading;
}

/** Open the file that defines a class (e.g. 'Surrogate.mlp') and scroll to it. */
export async function openSource(qualified: string) {
  const {path, cls} = fileFor(qualified);
  pending = {path, cls};
  if ($('#source').classList.contains('collapsed')) return;
  const m = await ensureEditor();
  if (pending) { m.openAt(pending.path, pending.cls); pending = undefined; }
}

export function initSourcePane(currentStep: () => string, rerun: () => void) {
  stepNow = currentStep;
  const pane = $('#source');
  const collapsed = localStorage.getItem('cvd-lab-source') === 'collapsed' || innerWidth < 1100;
  pane.classList.toggle('collapsed', collapsed);
  $('#workspace').classList.toggle('source-collapsed', collapsed);
  $('#source-toggle').setAttribute('aria-expanded', String(!collapsed));
  $('#source-toggle').addEventListener('click', async () => {
    const now = !pane.classList.contains('collapsed');
    pane.classList.toggle('collapsed', now);
    $('#workspace').classList.toggle('source-collapsed', now);
    $('#source-toggle').setAttribute('aria-expanded', String(!now));
    localStorage.setItem('cvd-lab-source', now ? 'collapsed' : 'open');
    const cls = sourceFor(currentStep());
    if (!now && cls) await openSource(cls);
    window.dispatchEvent(new Event('resize'));
  });
  $('#rerun').addEventListener('click', rerun);
  markModified();
}

function markModified() {
  const edited = Object.keys(project.edits);
  for (const a of $$<HTMLAnchorElement>('#stepper a')) a.classList.toggle('modified', edited.some(p => fileUses(p, a.dataset.step!)));
  $('#source-foot').hidden = !edited.length;
}

/**
 * Diagnostics introduced by edits: the shipped file's own diagnostics are subtracted (by message), because
 * single-file checking reports false positives on size()-dependent function outputs (COMPILER-ISSUES #12).
 */
const baseline = new Map<string, Promise<string[]>>();
async function newDiagnostics(path: string): Promise<any[]> {
  if (!baseline.has(path)) baseline.set(path, sim.diagnostics({...shippedSources}, path).then(l => l.map((d: any) => d.message)));
  const base = [...await baseline.get(path)!];
  const list = await sim.diagnostics(sources(), path);
  return list.filter((d: any) => { const i = base.indexOf(d.message); if (i >= 0) { base.splice(i, 1); return false; } return true; });
}

const errorsByFile = new Map<string, number>();
function badge(path: string, errors: number) {
  errorsByFile.set(path, errors);
  for (const a of $$<HTMLAnchorElement>('#stepper a')) {
    const n = [...errorsByFile].filter(([p]) => fileUses(p, a.dataset.step!)).reduce((s, [, e]) => s + e, 0);
    let b = a.querySelector('.err');
    if (!n) { b?.remove(); continue; }
    if (!b) { b = document.createElement('span'); b.className = 'err'; a.append(b); }
    b.textContent = String(n);
    b.setAttribute('title', `${n} Rumoca error${n > 1 ? 's' : ''} in files this step uses`);
  }
}

export function reloadEditor() { editorMod?.reload(); markModified(); }
