// The recipes step ② can run: Modelica models in CVDLab.Recipes that extend the twin (Examples.TubeCVD) and set recipe
// parameters by modification. The form values are read from the current source (with any edits), so
// the Modelica is the single place a recipe is defined.
import {sources} from './app';

export const RECIPES = ['Standard', 'FastGrowth', 'LargeDomains', 'LowTemperature'].map(n => `CVDLab.Recipes.${n}`);

export const RECIPES_FILE = 'CVDLab/Recipes/package.mo';
const EXAMPLES = 'CVDLab/Examples/package.mo', CONTROL = 'CVDLab/Control/package.mo';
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

/** The step-② form values (°C, min, %) that a recipe model defines. */
export function recipeValues(model: string): Record<string, number> {
  const src = sources();
  const params = (body: string) => (body.match(/^\s*parameter\b[^;]*;/gm) ?? []).join('\n').replace(/"[^"]*"/g, '');
  const seqDefaults = mods(params(block(src[CONTROL] ?? '', 'block', 'RecipeSequencer')));
  const tube = mods((block(src[EXAMPLES] ?? '', 'model', 'TubeCVD').match(/parameter\s+Real\s+zoneHealth\[3\]\s*=\s*\{[^}]*\}/) ?? [''])[0]);
  const ext = block(src[RECIPES_FILE] ?? '', 'model', model.split('.').at(-1)!).match(/extends\s+(?:[\w.]+\.)?TubeCVD\s*(\(([\s\S]*?)\))?\s*;/)?.[2] ?? '';
  const recipeMods = mods(ext.match(/recipe\s*\(([^)]*)\)/)?.[1] ?? '');
  const topMods = mods(ext.replace(/recipe\s*\([^)]*\)/, ''));
  const r = {...seqDefaults, ...recipeMods} as Record<string, number | number[]>;
  const health = (topMods.zoneHealth ?? tube.zoneHealth ?? [1, 1, 1]) as number[];
  const dT = (r.dTzone ?? [0, 0, 0]) as number[];
  const v: Record<string, number> = {
    Tgrowth: +((r.Tgrowth as number) - 273.15).toFixed(2), ramp: r.ramp as number,
    tAnneal: (r.tAnneal as number) / 60, tGrowth: (r.tGrowth as number) / 60,
    FCH4Growth: r.FCH4Growth as number, FH2Growth: r.FH2Growth as number, FH2Anneal: r.FH2Anneal as number,
    FAr: r.FAr as number, P: r.P as number,
  };
  [1, 2, 3].forEach(z => { v[`dTzone[${z}]`] = dT[z - 1]; v[`health${z}`] = +(health[z - 1] * 100).toFixed(2); });
  for (const k of Object.keys(v)) if (!Number.isFinite(v[k])) delete v[k];
  return v;
}
