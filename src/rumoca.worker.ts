/// <reference lib="webworker" />
// Runs the pinned @cognipilot/rumoca WebAssembly compiler and simulator off the main thread.
// Every run compiles the current (possibly edited) Modelica workspace, then streams frames.
type Rumoca = typeof import('@cognipilot/rumoca');
let rumoca: Rumoca | undefined;
let synced = '';
let cancelled = 0;

export type WorkerRequest =
  | {type: 'init'; base: string}
  | {type: 'run'; id: number; model: string; sources: Record<string, string>; tEnd: number; frame: number;
      parameters: Record<string, number>; keep?: string[]}
  | {type: 'cancel'}
  | {type: 'session-open'; id: number; key: string; model: string; sources: Record<string, string>; parameters: Record<string, number>}
  | {type: 'session-round'; id: number; key: string; inputs: [string, number][]; tEnd: number; names: string[]}
  | {type: 'diagnostics'; id: number; sources: Record<string, string>; path: string};

const post = (m: unknown) => (self as unknown as Worker).postMessage(m);

function quiet<T>(fn: () => T): T {
  const log = console.log, info = console.info;
  console.log = (...a: unknown[]) => { if (!String(a[0]).startsWith('[WASM]')) log(...a); };
  console.info = () => {};
  try { return fn(); } finally { console.log = log; console.info = info; }
}

function sync(sources: Record<string, string>) {
  const key = JSON.stringify(sources);
  if (key === synced) return;
  const r = JSON.parse(quiet(() => rumoca!.sync_workspace_sources(key)));
  if (r.error_count) throw new Error('Could not parse: ' + r.skipped_files.join(', '));
  synced = key;
}

async function run(m: Extract<WorkerRequest, {type: 'run'}>) {
  const token = cancelled;
  sync(m.sources);
  const wrapper = `model CVDRun\n  extends ${m.model};\nend CVDRun;\n`;
  const t0 = performance.now();
  post({type: 'status', id: m.id, text: 'Compiling with Rumoca…'});
  const session = quiet(() => rumoca!.WasmSimulationSession.withInteractiveConfiguration(wrapper, 'CVDRun', JSON.stringify({
    dt: m.frame, solver: 'auto', atol: 1e-6, rtol: 1e-4, initial_inputs: [], execution_policy: 'auto', parameters: m.parameters})));
  const compileMs = performance.now() - t0;
  try {
    const names: string[] = JSON.parse(session.variable_names());
    const keep = m.keep ? names.filter(n => m.keep!.some(k => n === k || n.startsWith(k + '['))) : names;
    const t1 = performance.now();
    const read = () => { const s = JSON.parse(session.state_json()); return [s.time, ...keep.map(n => s.values[n] ?? NaN)]; };
    post({type: 'start', id: m.id, names: keep, compileMs, frame: read()});
    let batch: number[][] = [];
    let last = performance.now();
    for (let t = m.frame; t <= m.tEnd + 1e-9; t += m.frame) {
      if (cancelled !== token) { post({type: 'cancelled', id: m.id}); return; }
      quiet(() => session.advance_to(Math.min(t, m.tEnd)));
      batch.push(read());
      if (performance.now() - last > 60) {
        post({type: 'frames', id: m.id, frames: batch});
        batch = [];
        last = performance.now();
        await new Promise(r => setTimeout(r, 0)); // let a cancel message in
      }
    }
    post({type: 'frames', id: m.id, frames: batch});
    post({type: 'done', id: m.id, compileMs, runMs: performance.now() - t1});
  } finally { session.free(); }
}

// Sessions compiled once and rerun with new inputs (set inputs, reset, advance): active learning.
const sessions = new Map<string, InstanceType<Rumoca['WasmSimulationSession']>>();
function openSession(m: Extract<WorkerRequest, {type: 'session-open'}>) {
  sync(m.sources);
  sessions.get(m.key)?.free();
  const t0 = performance.now();
  const s = quiet(() => rumoca!.WasmSimulationSession.withInteractiveConfiguration(`model CVDRun\n  extends ${m.model};\nend CVDRun;\n`, 'CVDRun',
    JSON.stringify({dt: 1, solver: 'auto', atol: 1e-6, rtol: 1e-4, initial_inputs: [], execution_policy: 'auto', parameters: m.parameters})));
  sessions.set(m.key, s);
  post({type: 'session-opened', id: m.id, compileMs: performance.now() - t0});
}
function sessionRound(m: Extract<WorkerRequest, {type: 'session-round'}>) {
  const s = sessions.get(m.key);
  if (!s) throw new Error(`no session ${m.key}`);
  const t0 = performance.now();
  quiet(() => { s.reset(); s.set_inputs(JSON.stringify(m.inputs)); s.advance_to(m.tEnd); });
  post({type: 'session-result', id: m.id, values: m.names.map(n => s.get(n) ?? NaN), runMs: performance.now() - t0});
}

// Requests that arrive while the WASM is still compiling (e.g. diagnostics from the code pane) wait for
// it: calling into the bindings before init finishes fails with "wasm is undefined".
let wasmReady: Promise<void> | undefined;

self.onmessage = async ({data}: MessageEvent<WorkerRequest>) => {
  try {
    if (data.type === 'init') {
      wasmReady = (async () => {
        const mod = await import(/* @vite-ignore */ `${data.base}rumoca/rumoca_bind_wasm.js`) as Rumoca;
        await mod.default({module_or_path: `${data.base}rumoca/rumoca_bind_wasm_bg.wasm`});
        rumoca = mod;
      })();
      await wasmReady;
      post({type: 'ready', version: rumoca!.get_version(), commit: rumoca!.get_git_commit()});
      return;
    }
    if (data.type === 'cancel') { cancelled++; return; }
    await wasmReady;
    if (!rumoca) throw new Error('Rumoca WASM is not loaded');
    if (data.type === 'run') {
      await run(data);
    } else if (data.type === 'session-open') {
      openSession(data);
    } else if (data.type === 'session-round') {
      sessionRound(data);
    } else if (data.type === 'diagnostics') {
      // The file under check must not also be in the workspace, or it is reported as a duplicate class (COMPILER-ISSUES #9).
      const {[data.path]: text, ...others} = data.sources;
      sync(others);
      const raw = quiet(() => rumoca!.lsp_diagnostics(text));
      post({type: 'diagnostics', id: data.id, diagnostics: JSON.parse(raw)});
    }
  } catch (error) {
    post({type: 'error', id: (data as {id?: number}).id, error: String((error as Error)?.message ?? error)});
  }
};
