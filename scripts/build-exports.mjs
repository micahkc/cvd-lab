// Builds the downloadable artifacts with the Rumoca CLI (native build of the same compiler version):
//   public/export/CVDRecipe.fmu   the twin (Examples.StandardRecipe) as an FMI 2 source FMU, ME + CS
//   public/export/ZonePID.efmu    the zone controller (Control.ZonePID) as an eFMI Algorithm Code container
//   public/export/sim2l.zip       the nanoHUB Sim2L wrapper (sim2l/) with the FMU
// Usage: node scripts/build-exports.mjs   (needs `rumoca` on PATH)
import {execFileSync} from 'node:child_process';
import {mkdtemp, writeFile, readFile, mkdir, copyFile, readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {zip} from '../src/zip.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = join(root, 'public/export');
await mkdir(out, {recursive: true});
const work = await mkdtemp(join(tmpdir(), 'cvd-export-'));
const version = execFileSync('rumoca', ['--version']).toString().trim();
const pkg = JSON.parse(await readFile(join(root, 'node_modules/@cognipilot/rumoca/package.json'), 'utf8')).version;
if (!version.endsWith(pkg)) console.warn(`warning: CLI ${version} differs from the page's @cognipilot/rumoca ${pkg}`);

function compile(file, model, text, target, dir) {
  const f = join(work, file);
  return writeFile(f, text).then(() => execFileSync('rumoca', ['compile', f, '-m', model, '--source-root', join(root, 'models/CVDLab'), '--target', target, '-o', join(work, dir)], {stdio: ['ignore', 'pipe', 'pipe']}));
}
await compile('CVDRecipe.mo', 'CVDRecipe', 'model CVDRecipe "CVD Lab twin: Examples.StandardRecipe"\n  extends CVDLab.Examples.StandardRecipe;\nend CVDRecipe;\n', 'fmi2', 'fmu');
await copyFile(join(work, 'fmu/CVDRecipe.fmu'), join(out, 'CVDRecipe.fmu'));
await compile('ZonePID.mo', 'ZonePID', 'block ZonePID "CVD Lab zone controller: Control.ZonePID"\n  extends CVDLab.Control.ZonePID;\nend ZonePID;\n', 'galec', 'efmi');
await copyFile(join(work, 'efmi/ZonePID.efmu'), join(out, 'ZonePID.efmu'));

const sim2l = join(root, 'sim2l');
const files = {};
for (const f of await readdir(sim2l)) files[`sim2l/${f}`] = await readFile(join(sim2l, f));
files['sim2l/CVDRecipe.fmu'] = await readFile(join(out, 'CVDRecipe.fmu'));
await writeFile(join(out, 'sim2l.zip'), zip(files));
console.log(`${version}: wrote CVDRecipe.fmu, ZonePID.efmu, sim2l.zip to public/export`);
