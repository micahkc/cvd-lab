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

self.onmessage = async ({data}: MessageEvent<WorkerRequest>) => {
  try {
    if (data.type === 'init') {
      rumoca = await import(/* @vite-ignore */ `${data.base}rumoca/rumoca_bind_wasm.js`) as Rumoca;
      await rumoca.default({module_or_path: `${data.base}rumoca/rumoca_bind_wasm_bg.wasm`});
      post({type: 'ready', version: rumoca.get_version(), commit: rumoca.get_git_commit()});
    } else if (data.type === 'cancel') {
      cancelled++;
    } else if (data.type === 'run') {
      await run(data);
    } else if (data.type === 'diagnostics') {
      sync(data.sources);
      const raw = quiet(() => rumoca!.lsp_diagnostics(data.sources[data.path]));
      post({type: 'diagnostics', id: data.id, diagnostics: JSON.parse(raw)});
    }
  } catch (error) {
    post({type: 'error', id: (data as {id?: number}).id, error: String((error as Error)?.message ?? error)});
  }
};
