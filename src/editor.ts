// Monaco editor over the Modelica workspace, with Rumoca diagnostics from the worker.
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js';
import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker.js?worker';
// @ts-ignore vendored from @cognipilot/rumoca by scripts/build-model-bundle.mjs
import {registerModelicaLanguage} from './vendor/modelica_language.js';
import type {EditorApi} from './main';

(self as any).MonacoEnvironment = {getWorker: () => new EditorWorker()};

export function mountEditor(api: EditorApi) {
  registerModelicaLanguage(monaco);
  const paths = Object.keys(api.shipped).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  const models = new Map<string, monaco.editor.ITextModel>();
  for (const p of paths) models.set(p, monaco.editor.createModel(api.edits()[p] ?? api.shipped[p], 'modelica', monaco.Uri.parse(`file:///${p}`)));
  const editor = monaco.editor.create(document.getElementById('monaco')!, {
    model: models.get(paths[0]), theme: 'vs-dark', automaticLayout: true, fontSize: 13, minimap: {enabled: false}, tabSize: 2, scrollBeyondLastLine: false,
  });
  const files = document.getElementById('files')!;
  let current = paths[0];
  const label = (p: string) => p.replace(/^CVDLab\//, '').replace(/\/package\.mo$/, '/') || 'CVDLab/';
  const renderFiles = () => {
    files.replaceChildren(...paths.map(p => {
      const b = document.createElement('button');
      b.textContent = p === 'CVDLab/package.mo' ? 'CVDLab (package)' : label(p);
      b.title = p;
      b.className = (p === current ? 'active ' : '') + (api.edits()[p] !== undefined ? 'edited' : '');
      b.onclick = () => { current = p; editor.setModel(models.get(p)!); renderFiles(); show(); };
      return b;
    }));
  };
  const diag = document.getElementById('editor-diag')!;
  let timer: number | undefined;
  const check = async () => {
    const model = models.get(current)!;
    try {
      const list = await api.diagnostics(current);
      monaco.editor.setModelMarkers(model, 'rumoca', list.map((d: any) => ({
        severity: d.severity === 1 ? monaco.MarkerSeverity.Error : d.severity === 2 ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Info,
        message: d.message, startLineNumber: d.range.start.line + 1, startColumn: d.range.start.character + 1,
        endLineNumber: d.range.end.line + 1, endColumn: d.range.end.character + 1,
      })));
      const errors = list.filter((d: any) => d.severity === 1).length;
      diag.textContent = errors ? `${errors} error${errors > 1 ? 's' : ''} (Rumoca)` : 'Rumoca: no errors';
    } catch (e) { diag.textContent = String(e).slice(0, 120); }
  };
  const show = () => { document.getElementById('editor-path')!.textContent = current; check(); };
  for (const [p, m] of models) m.onDidChangeContent(() => {
    api.setEdit(p, m.getValue());
    renderFiles();
    clearTimeout(timer); timer = window.setTimeout(check, 500);
  });
  document.getElementById('revert-file')!.onclick = () => { models.get(current)!.setValue(api.shipped[current]); api.setEdit(current, undefined); renderFiles(); };
  window.addEventListener('project-loaded', () => { for (const [p, m] of models) m.setValue(api.edits()[p] ?? api.shipped[p]); renderFiles(); });
  renderFiles(); show();
}
