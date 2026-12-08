// The recipes step ② can run: CVDLab.Recipes.Standard declares the whole recipe as parameters and extends the twin
// (Examples.TubeCVD); the others extend Standard and change parameter values. The form values are read from the current source (with any edits), so
// the Modelica is the single place a recipe is defined.
import {sources} from './app';

export const RECIPES = ['Standard', 'FastGrowth', 'LargeDomains', 'LowTemperature'].map(n => `CVDLab.Recipes.${n}`);

export const RECIPES_FILE = 'CVDLab/Recipes/package.mo';
const EXAMPLES = 'CVDLab/Examples/package.mo';
const NUM = String.raw`[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?`;

function block(src: string, kind: string, name: string) {
  const m = src.match(new RegExp(String.raw`\b${kind}\s+${name}\b([\s\S]*?)\bend\s+${name}\s*;`));
  return m ? m[1] : '';
}
const nums = (s: string) => (s.match(new RegExp(NUM, 'g')) ?? []).map(Number);

/** Modifications `name = value` or `name = {a, b, c}` in a modifier list. */
function mods(list: string): Record<string, number | number[]> {
  const out: Record<string, number | number[]> = {};
  for (const m of list.matchAll(new RegExp(String.raw`(\w+)\s*=\s*(\{[^}]*\}|${NUM})`, 'g'))) out[m[1]] = m[2].startsWith('{') ? nums(m[2]) : +m[2];
  return out;
}

export function recipeDescription(model: string): string {
  const name = model.split('.').at(-1)!;
  return sources()[RECIPES_FILE]?.match(new RegExp(String.raw`\bmodel\s+${name}\s+"([^"]*)"`))?.[1] ?? '';
}

// Recipe parameter in Modelica -> form field. Both are in operator units (°C, min, sccm, Pa).
const FIELDS: Record<string, string> = {
  growthTemperature: 'Tgrowth', heatingRamp: 'ramp', annealTime: 'tAnneal', growthTime: 'tGrowth', methaneFlow: 'FCH4Growth',
  hydrogenFlow: 'FH2Growth', annealHydrogenFlow: 'FH2Anneal', argonFlow: 'FAr', pressure: 'P',
};

/** Parameter values of a recipe model: its own declarations, over those of the recipe it extends. */
function modelValues(file: string, name: string, depth = 0): Record<string, number | number[]> {
  const body = block(file, 'model', name);
  const own = mods((body.match(/^\s*parameter\b[^;]*;/gm) ?? []).join('\n').replace(/"[^"]*"/g, '').replace(/\[\d+\]/g, ''));
  const ext = body.match(/extends\s+([\w.]+)\s*(?:\(([\s\S]*?)\))?\s*;/);
  if (!ext) return own;
  const parent = ext[1].split('.').at(-1)!;
  // Extending the twin: its modifier list maps the parameters above onto the twin, it sets no values.
  if (parent === 'TubeCVD' || depth > 8) return {...own, ...mods((ext[2] ?? '').replace(/recipe\s*\([\s\S]*\)/, ''))};
  return {...modelValues(file, parent, depth + 1), ...own, ...mods(ext[2] ?? '')};
}

/** The step-② form values (°C, min, %) that a recipe model defines. */
export function recipeValues(model: string): Record<string, number> {
  const src = sources();
  const r = modelValues(src[RECIPES_FILE] ?? '', model.split('.').at(-1)!);
  const tube = mods((block(src[EXAMPLES] ?? '', 'model', 'TubeCVD').match(/parameter\s+Real\s+zoneHealth\[3\]\s*=\s*\{[^}]*\}/) ?? [''])[0].replace(/\[\d+\]/, ''));
  const health = (r.zoneHealth ?? tube.zoneHealth ?? [1, 1, 1]) as number[];
  const dT = (r.zoneOffset ?? [0, 0, 0]) as number[];
  const v: Record<string, number> = {};
  for (const [name, field] of Object.entries(FIELDS)) v[field] = r[name] as number;
  [1, 2, 3].forEach(z => { v[`dTzone[${z}]`] = dT[z - 1]; v[`health${z}`] = +(health[z - 1] * 100).toFixed(2); });
  for (const k of Object.keys(v)) if (!Number.isFinite(v[k])) delete v[k];
  return v;
}
