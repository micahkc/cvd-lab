// Main-thread client for the Rumoca worker.
export interface RunResult { names: string[]; index: Map<string, number>; frames: number[][]; compileMs: number; runMs?: number }
export interface RunHandlers { onStart?(r: RunResult): void; onFrames?(r: RunResult): void; onStatus?(text: string): void }

export class Simulator {
  private worker = new Worker(new URL('./rumoca.worker.ts', import.meta.url), {type: 'module'});
  private nextId = 1;
  private pending = new Map<number, {resolve: (v: any) => void; reject: (e: Error) => void; handlers?: RunHandlers; result?: RunResult}>();
  readonly ready: Promise<{version: string; commit: string}>;

  constructor(base: string) {
    let readyResolve!: (v: any) => void, readyReject!: (e: Error) => void;
    this.ready = new Promise((res, rej) => { readyResolve = res; readyReject = rej; });
    this.worker.onmessage = ({data}) => {
      if (data.type === 'ready') return readyResolve(data);
      if (data.type === 'error' && data.id === undefined) return readyReject(new Error(data.error));
      const p = this.pending.get(data.id); if (!p) return;
      switch (data.type) {
        case 'status': p.handlers?.onStatus?.(data.text); break;
        case 'start':
          p.result = {names: data.names, index: new Map(data.names.map((n: string, i: number) => [n, i + 1])), frames: [data.frame], compileMs: data.compileMs};
          p.handlers?.onStart?.(p.result); break;
        case 'frames': p.result!.frames.push(...data.frames); p.handlers?.onFrames?.(p.result!); break;
        case 'done': p.result!.runMs = data.runMs; this.pending.delete(data.id); p.resolve(p.result); break;
        case 'cancelled': this.pending.delete(data.id); p.reject(new Error('cancelled')); break;
        case 'diagnostics': this.pending.delete(data.id); p.resolve(data.diagnostics); break;
        case 'session-opened': this.pending.delete(data.id); p.resolve({compileMs: data.compileMs}); break;
        case 'session-result': this.pending.delete(data.id); p.resolve({values: data.values, runMs: data.runMs}); break;
        case 'error': this.pending.delete(data.id); p.reject(new Error(data.error)); break;
      }
    };
    this.worker.postMessage({type: 'init', base});
  }

  run(model: string, sources: Record<string, string>, opts: {tEnd: number; frame: number; parameters?: Record<string, number>; keep?: string[]}, handlers?: RunHandlers): Promise<RunResult> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, {resolve, reject, handlers});
      this.worker.postMessage({type: 'run', id, model, sources, tEnd: opts.tEnd, frame: opts.frame, parameters: opts.parameters ?? {}, keep: opts.keep});
    });
  }
  cancel() { this.worker.postMessage({type: 'cancel'}); }
  /** Compile a model once into a named session (parameters fixed). */
  openSession(key: string, model: string, sources: Record<string, string>, parameters: Record<string, number> = {}): Promise<{compileMs: number}> {
    return this.request({type: 'session-open', key, model, sources, parameters});
  }
  /** Reset the session, apply inputs, advance to tEnd and read the named values. */
  async sessionRound(key: string, inputs: [string, number][], tEnd: number, names: string[]): Promise<{values: Record<string, number>; runMs: number}> {
    const r: {values: number[]; runMs: number} = await this.request({type: 'session-round', key, inputs, tEnd, names});
    return {values: Object.fromEntries(names.map((n, i) => [n, r.values[i]])), runMs: r.runMs};
  }
  private request(msg: Record<string, unknown>): Promise<any> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => { this.pending.set(id, {resolve, reject}); this.worker.postMessage({...msg, id}); });
  }
  diagnostics(sources: Record<string, string>, path: string): Promise<any[]> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => { this.pending.set(id, {resolve, reject}); this.worker.postMessage({type: 'diagnostics', id, sources, path}); });
  }
}

export const series = (r: RunResult, name: string) => { const i = r.index.get(name); return i === undefined ? [] : r.frames.map(f => f[i]); };
export const times = (r: RunResult) => r.frames.map(f => f[0]);
export const lastValue = (r: RunResult, name: string) => { const i = r.index.get(name); return i === undefined ? NaN : r.frames[r.frames.length - 1][i]; };
