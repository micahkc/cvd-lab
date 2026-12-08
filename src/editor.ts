// Monaco editor over the Modelica workspace, with Rumoca diagnostics from the worker.
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker.js?worker';
// @ts-ignore vendored from @cognipilot/rumoca by scripts/build-model-bundle.mjs
import {registerModelicaLanguage} from './vendor/modelica_language.js';

(self as any).MonacoEnvironment = {getWorker: () => new EditorWorker()};

export interface EditorApi {
  shipped: Record<string, string>;
  edits: () => Record<string, string>;
  setEdit(path: string, text: string | undefined): void;
  diagnostics(path: string): Promise<any[]>;
  onDiagnostics(path: string, errors: number): void;
  /** Whether the file menu lists this file on the current step. */
  visible(path: string): boolean;
}

let api: EditorApi;
let editor: monaco.editor.IStandaloneCodeEditor;
const models = new Map<string, monaco.editor.ITextModel>();
let current = '';
let paths: string[] = [];
let renderFiles = () => {};
let check = async () => {};

export function mountEditor(a: EditorApi) {
  api = a;
  registerModelicaLanguage(monaco);
  paths = Object.keys(api.shipped).sort((x, y) => x.split('/').length - y.split('/').length || x.localeCompare(y));
  for (const p of paths) models.set(p, monaco.editor.createModel(api.edits()[p] ?? api.shipped[p], 'modelica', monaco.Uri.parse(`file:///${p}`)));
  current = paths[0];
  editor = monaco.editor.create(document.getElementById('monaco')!, {
    model: models.get(current), theme: 'vs-dark', automaticLayout: true, fontSize: 12.5, minimap: {enabled: false}, tabSize: 2, scrollBeyondLastLine: false, wordWrap: 'off',
  });
  const files = document.getElementById('files')!;
  const label = (p: string) => p === 'CVDLab/package.mo' ? 'CVDLab (package)' : p.replace(/^CVDLab\//, '').replace(/\/package\.mo$/, '/');
  renderFiles = () => {
    document.getElementById('editor-path')!.textContent = label(current) + (api.edits()[current] !== undefined ? ' ●' : '');
    files.replaceChildren(...paths.filter(p => p === current || api.visible(p)).map(p => {
      const b = document.createElement('button');
      b.textContent = label(p); b.title = p;
      b.className = (p === current ? 'active ' : '') + (api.edits()[p] !== undefined ? 'edited' : '');
      b.onclick = () => { show(p); (document.querySelector('.files-menu') as HTMLDetailsElement).open = false; };
      return b;
    }));
  };
  const diag = document.getElementById('editor-diag')!;
  let timer: number | undefined;
  check = async () => {
    const path = current, model = models.get(path)!;
    try {
      const list = await api.diagnostics(path);
      monaco.editor.setModelMarkers(model, 'rumoca', list.map((d: any) => ({
        severity: d.severity === 1 ? monaco.MarkerSeverity.Error : d.severity === 2 ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Info,
        message: d.message, startLineNumber: d.range.start.line + 1, startColumn: d.range.start.character + 1,
        endLineNumber: d.range.end.line + 1, endColumn: d.range.end.character + 1,
      })));
      const errors = list.filter((d: any) => d.severity === 1).length;
      diag.textContent = errors ? `${errors} error${errors > 1 ? 's' : ''}` : 'no errors';
      diag.className = errors ? 'hint miss' : 'hint';
      api.onDiagnostics(path, errors);
    } catch (e) { diag.textContent = String(e).slice(0, 120); }
  };
  for (const [p, m] of models) m.onDidChangeContent(() => {
    api.setEdit(p, m.getValue());
    renderFiles();
    clearTimeout(timer); timer = window.setTimeout(check, 500);
  });
  document.getElementById('revert-file')!.onclick = () => { models.get(current)!.setValue(api.shipped[current]); api.setEdit(current, undefined); renderFiles(); };
  renderFiles(); check();
}

function show(path: string) {
  if (!models.has(path)) return;
  current = path; editor.setModel(models.get(path)!); renderFiles(); check();
}

/** Open a file and reveal the declaration of `cls` near the top of the view. */
export function openAt(path: string, cls?: string) {
  show(path);
  if (!cls) return;
  const lines = models.get(path)!.getLinesContent();
  const re = new RegExp(`^\\s*(?:partial\\s+|encapsulated\\s+)?(?:model|block|function|package|connector|record|class)\\s+${cls}\\b`);
  const i = lines.findIndex(l => re.test(l));
  if (i >= 0) { editor.revealLineNearTop(i + 1); editor.setPosition({lineNumber: i + 1, column: 1}); }
}

/** Reload every buffer from the project (after Import or Reset). */
export function reload() {
  for (const [p, m] of models) { const want = api.edits()[p] ?? api.shipped[p]; if (m.getValue() !== want) m.setValue(want); }
  renderFiles();
}
