// Prepares everything the static site needs:
//  - regenerates models/CVDLab/Validation/Rein2024.mo from data/
//  - packs every .mo file, the validation data and their SHA-256 into src/generated/bundle.json
//  - copies the pinned @cognipilot/rumoca WebAssembly compiler into public/rumoca/
import {readFile, writeFile, mkdir, copyFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {workspaceSources} from './rumoca-node.mjs';
await import('./build-validation-data.mjs');

const root = fileURLToPath(new URL('..', import.meta.url));
const sha = b => createHash('sha256').update(b).digest('hex');
const pkg = join(root, 'node_modules/@cognipilot/rumoca');
const meta = JSON.parse(await readFile(join(pkg, 'package.json'), 'utf8'));

await mkdir(join(root, 'public/rumoca'), {recursive: true});
for (const f of ['rumoca_bind_wasm.js', 'rumoca_bind_wasm_bg.wasm']) await copyFile(join(pkg, f), join(root, 'public/rumoca', f));
await mkdir(join(root, 'src/vendor'), {recursive: true});
await copyFile(join(pkg, 'modelica_language.js'), join(root, 'src/vendor/modelica_language.js'));

const csvText = async p => { const b = await readFile(join(root, p)); return {text: b.toString('utf8'), sha256: sha(b)}; };
const parse = text => { const [h, ...rows] = text.trim().split(/\r?\n/); const k = h.split(','); return rows.map(r => Object.fromEntries(r.split(',').map((v, i) => [k[i], v]))); };
const rein = await csvText('data/rein2024_rate_vs_ratio.csv');
const li = await csvText('data/li2010_domain_vs_time.csv');
const models = await workspaceSources();
const bundle = {
  compiler: {version: meta.version, wasmSha256: sha(await readFile(join(pkg, 'rumoca_bind_wasm_bg.wasm')))},
  models,
  modelsSha256: sha(JSON.stringify(Object.entries(models).sort())),
  data: {
    rein2024: {file: 'data/rein2024_rate_vs_ratio.csv', sha256: rein.sha256, rows: parse(rein.text)},
    li2010: {file: 'data/li2010_domain_vs_time.csv', sha256: li.sha256, rows: parse(li.text)},
  },
};
await mkdir(join(root, 'src/generated'), {recursive: true});
await writeFile(join(root, 'src/generated/bundle.json'), JSON.stringify(bundle));
console.log(`bundle: ${Object.keys(models).length} Modelica files, rumoca ${meta.version}`);
