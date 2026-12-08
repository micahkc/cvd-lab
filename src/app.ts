// Shared page state: the project (edited sources, recipe, kinetics), the Rumoca worker, the pipeline
// state shown top right, step completion, and small DOM helpers. Each step module imports this.
import bundle from './generated/bundle.json';
import {Simulator} from './sim-client';

export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
export const $$ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll(sel)] as T[];
export const color = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
export const C = (k: number) => k - 273.15;
export {bundle};

export type KineticsChoice = 'prior' | 'rein' | 'li';
export interface Project {
  version: 2;
  edits: Record<string, string>;
  recipe: Record<string, number>;
  experiment: string;
  kinetics: KineticsChoice;
  theta: Partial<Record<KineticsChoice, number[]>>;
}
const STORAGE = 'cvd-lab-project-v2';
const shipped: Record<string, string> = bundle.models;
const defaults = (): Project => ({version: 2, edits: {}, recipe: {}, experiment: 'CVDLab.Examples.StandardRecipe', kinetics: 'prior', theta: {}});
export let project: Project = (() => { try { const p = JSON.parse(localStorage.getItem(STORAGE) ?? '{}'); return p.version === 2 ? {...defaults(), ...p} : defaults(); } catch { return defaults(); } })();
export const setProject = (p: Project) => { project = {...defaults(), ...p}; };
export const saveProject = () => localStorage.setItem(STORAGE, JSON.stringify(project));
export const clearProject = () => localStorage.removeItem(STORAGE);
export const shippedSources = shipped;
export const sources = () => ({...shipped, ...project.edits});

export const sim = new Simulator(new URL(import.meta.env.BASE_URL, location.href).href);
export const compilerLabel = `Rumoca ${bundle.compiler.version} (${bundle.compiler.commit ?? ''})`.replace(' ()', '');

// ---- status line -------------------------------------------------------------------------------
const statusEl = () => $('#status');
let ticker: number | undefined;
/** Status text; with `busy`, an elapsed-seconds counter runs until the next call. */
export function setStatus(text: string, kind: '' | 'busy' | 'error' = '') {
  clearInterval(ticker);
  const el = statusEl();
  el.className = 'status ' + kind;
  if (kind !== 'busy') { el.textContent = text; return; }
  const t0 = performance.now();
  const show = () => { el.textContent = `${text} ${((performance.now() - t0) / 1000).toFixed(0)} s`; };
  show();
  ticker = window.setInterval(show, 1000);
}

// ---- kinetics choice ----------------------------------------------------------------------------
export const kineticsLabel: Record<KineticsChoice, string> = {
  prior: 'experimental prior',
  rein: 'Rein-calibrated (liquid Cu, 200 mbar), transferred for illustration',
  li: 'Li-calibrated (solid Cu, LPCVD)',
};
export function thetaOverrides(): Record<string, number> {
  const th = project.kinetics !== 'prior' ? project.theta[project.kinetics] : undefined;
  return th ? Object.fromEntries(th.map((v, i) => [`theta[${i + 1}]`, v])) : {};
}

// ---- surrogate state ----------------------------------------------------------------------------
export const surrogate: {weights?: number[]; trainedOn?: number; extraRuns: {recipe: any; out: any}[]} = {extraRuns: []};

// ---- pipeline state, chips, step completion -----------------------------------------------------
type Listener = () => void;
const listeners: Listener[] = [];
export const onChange = (f: Listener) => listeners.push(f);
export const changed = () => listeners.forEach(f => f());

export const done = new Set<string>();
export function markDone(step: string) {
  done.add(step);
  const a = $(`#stepper a[data-step="${step}"]`); a?.classList.add('done');
  const next = $(`section.step[data-step="${step}"] .next`); if (next) next.hidden = false;
  changed();
}

export const CHIPS: Record<string, string[]> = {
  model: ['Modelica', 'connectors', 'method of lines'],
  simulate: ['WASM compile', 'DAE simulation', 'in your browser'],
  compare: ['same model, replayed', 'held-out data'],
  calibrate: ['reverse-mode gradient', 'Adam in Modelica', 'gradient check ✓'],
  learn: ['twin as data source', 'NN in Modelica', 'ensemble'],
  design: ['active learning', 'data reuse', 'twin-in-the-loop'],
  export: ['FMU', 'eFMI', 'Sim2L'],
};
export const CHIP_TIPS: Record<string, string> = {
  'WASM compile': 'Rumoca compiles the Modelica in this page (WebAssembly); nothing runs on a server',
  'reverse-mode gradient': 'Hand-written pullbacks, checked against central differences (Validation.GradientCheck)',
  'gradient check ✓': 'Every pullback matches central differences to better than 1e-6',
  'Adam in Modelica': 'Learning.adamStep runs inside a when sample() clause; simulation time counts iterations',
  'NN in Modelica': 'Surrogate.mlp, its loss and backprop are Modelica functions',
  'active learning': 'The ensemble spread chooses the next twin run (lower confidence bound)',
  'data reuse': 'Stored twin runs (Surrogate.TwinRuns, hashed) seed the search',
  'twin-in-the-loop': 'Every proposed recipe is verified in the full furnace twin',
  FMU: 'Source-code FMI 2 FMU of the twin, generated by the Rumoca CLI',
  'method of lines': 'The furnace is discretized axially into cells',
};
