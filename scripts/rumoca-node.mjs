// Headless Rumoca: the same @cognipilot/rumoca WebAssembly compiler and simulator the browser uses.
import {readFile, readdir} from 'node:fs/promises';
import {join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pkg = join(root, 'node_modules/@cognipilot/rumoca');
let compiler;

export async function loadCompiler() {
  if (compiler) return compiler;
  const quiet = console.log; const info = console.info;
  compiler = await import(join(pkg, 'rumoca_bind_wasm.js'));
  await compiler.default({module_or_path: await readFile(join(pkg, 'rumoca_bind_wasm_bg.wasm'))});
  return compiler;
}

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, {withFileTypes: true})) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...await walk(p)); else if (e.name.endsWith('.mo')) out.push(p);
  }
  return out;
}

/** All Modelica sources under models/, keyed by path relative to models/. */
export async function workspaceSources(extra = {}) {
  const dir = join(root, 'models');
  const files = {};
  for (const f of (await walk(dir)).sort()) files[relative(dir, f)] = await readFile(f, 'utf8');
  return {...files, ...extra};
}

function silence(fn) {
  const log = console.log, warn = console.warn, info = console.info;
  console.log = (...a) => { if (!String(a[0]).startsWith('[WASM]')) log(...a); };
  console.info = () => {}; console.warn = (...a) => { if (!String(a[0]).startsWith('[WASM]')) warn(...a); };
  try { return fn(); } finally { console.log = log; console.warn = warn; console.info = info; }
}

/** Simulate `model` (a qualified name inside the workspace). Returns {time, series:{name:Float64Array}, names, meta, ms}. */
export async function simulate(model, {tEnd, dt, overrides = {}, solver = 'auto', extraSources = {}} = {}) {
  const r = await loadCompiler();
  const ws = await workspaceSources(extraSources);
  // The focus source is a tiny wrapper so every library file stays in the workspace unchanged.
  const wrapper = `model CVDRun\n  extends ${model};\nend CVDRun;\n`;
  const t0 = performance.now();
  const raw = silence(() => {
    r.sync_workspace_sources(JSON.stringify(ws));
    return r.simulate_model_with_workspace_sources(wrapper, 'CVDRun', JSON.stringify(ws), tEnd, dt, solver, JSON.stringify(overrides));
  });
  const ms = performance.now() - t0;
  const p = JSON.parse(raw).payload;
  const series = {};
  p.names.forEach((n, i) => { series[n] = p.allData[i + 1]; });
  return {time: p.allData[0], series, names: p.names, meta: p.variableMeta, ms};
}

export function last(result, name) {
  const s = result.series[name];
  if (!s) throw new Error(`No variable ${name}`);
  return s[s.length - 1];
}
