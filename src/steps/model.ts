// ① Model: component diagram of Examples.TubeCVD generated from its source: component declarations
// are boxes, connect() statements and signal equations (a.x = b.y) are arrows. Click a box for its source.
import {$, sources} from '../app';
import {openSource} from '../source-pane';

interface Comp { name: string; type: string }
interface Edge { from: string; to: string; label: string; kind: 'signal' | 'connect' }

/** Components and couplings of the TubeCVD model body. */
export function parseTwin(src: string): {comps: Comp[]; edges: Edge[]} {
  const body = src.slice(src.indexOf('model TubeCVD'), src.indexOf('end TubeCVD;'));
  const comps: Comp[] = [];
  for (const m of body.matchAll(/^\s{4}((?:[A-Z]\w*\.)+[A-Z]\w*)\s+([^;]+);/gm)) {
    const type = m[1];
    for (const part of m[2].split(/,(?![^(]*\))/)) {
      const name = part.trim().match(/^(\w+)/)?.[1];
      if (name) comps.push({name, type});
    }
  }
  const names = new Set(comps.map(c => c.name));
  const edges: Edge[] = [];
  const add = (e: Edge) => { if (e.from !== e.to && !edges.some(x => x.from === e.from && x.to === e.to)) edges.push(e); };
  const owners = (expr: string) => [...expr.matchAll(/\b(\w+)\.(\w+)/g)].filter(m => names.has(m[1])).map(m => ({c: m[1], v: m[2]}));
  for (const m of body.matchAll(/connect\(\s*(\w+)\.(\w+)[^,]*,\s*(\w+)\.(\w+)/g)) add({from: m[3], to: m[1], label: 'heat', kind: 'connect'});
  for (const m of body.matchAll(/^\s+([^=\n;]+?)\s=\s([^;]+);/gm)) {
    const lhs = owners(m[1]), rhs = owners(m[2]);
    if (lhs.length !== 1) continue;
    for (const r of rhs) add({from: r.c, to: lhs[0].c, label: r.v.replace(/_$/, ''), kind: 'signal'});
  }
  // thermocouples: furnace.Th -> Ttc -> pid.y, shown as a direct furnace -> controller signal
  if (/der\(Ttc/.test(body)) for (const c of comps.filter(c => /ZonePI/.test(c.type))) add({from: 'furnace', to: c.name, label: 'Ttc', kind: 'signal'});
  return {comps, edges};
}

const LAYOUT: Record<string, [number, number]> = {
  recipe: [0, 2.5], pid1: [1, 0], pid2: [1, 1], pid3: [1, 2], mfcCH4: [1, 3.3], mfcH2: [1, 4.3], mfcAr: [1, 5.3],
  heater1: [2, 0], heater2: [2, 1], heater3: [2, 2], gas: [2, 4.3], furnace: [3, 1], foil: [3, 3.3], growth: [3, 4.8],
};
const W = 142, H = 38, GX = 186, GY = 60, PAD = 16;

export function renderDiagram() {
  const src = sources()['CVDLab/Examples/package.mo'] ?? '';
  const {comps, edges} = parseTwin(src);
  let extra = 0;
  const pos = new Map(comps.map(c => [c.name, LAYOUT[c.name] ?? [4, extra++]] as [string, [number, number]]));
  const xy = (n: string) => { const [cx, cy] = pos.get(n)!; return {x: PAD + cx * GX, y: PAD + cy * GY}; };
  const width = PAD * 2 + (Math.max(...[...pos.values()].map(p => p[0])) * GX) + W;
  const height = PAD * 2 + (Math.max(...[...pos.values()].map(p => p[1])) * GY) + H;
  const pkgColor: Record<string, string> = {Control: 'var(--series-1)', Furnace: 'var(--series-2)', Gas: 'var(--series-3)', Kinetics: 'var(--accent)'};
  const lines = edges.map(e => {
    const a = xy(e.from), b = xy(e.to);
    const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2;
    const back = x2 <= x1;
    const d = back ? `M${a.x + W / 2},${a.y + H} C${a.x + W / 2},${a.y + H + 40} ${b.x + W / 2},${b.y + H + 40} ${b.x + W / 2},${b.y + H}`
      : `M${x1},${y1} C${x1 + 50},${y1} ${x2 - 50},${y2} ${x2},${y2}`;
    const lx = back ? (a.x + b.x) / 2 + W / 2 : (x1 + x2) / 2, ly = back ? Math.max(a.y, b.y) + H + 30 : (y1 + y2) / 2 - 4;
    return `<path d="${d}" class="edge ${e.kind}" marker-end="url(#arrow)"><title>${e.from} → ${e.to}: ${e.label}</title></path>` +
      `<text x="${lx}" y="${ly}" class="edge-label">${e.label}</text>`;
  }).join('');
  const boxes = comps.map(c => {
    const {x, y} = xy(c.name);
    const pkg = c.type.split('.')[0];
    return `<g class="node" data-type="${c.type}" tabindex="0" role="button" aria-label="${c.name}: ${c.type}">
      <rect x="${x}" y="${y}" width="${W}" height="${H}" rx="6" style="stroke:${pkgColor[pkg] ?? 'var(--border)'}"/>
      <text x="${x + 10}" y="${y + 16}" class="node-name">${c.name}</text><text x="${x + 10}" y="${y + 30}" class="node-type">${c.type}</text></g>`;
  }).join('');
  $('#diagram').innerHTML = `<svg viewBox="0 0 ${width} ${height + 40}" width="100%" role="img" aria-label="Component diagram of Examples.TubeCVD">
    <defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 z" fill="var(--text-secondary)"/></marker></defs>
    ${lines}${boxes}</svg>`;
  for (const g of $('#diagram').querySelectorAll<SVGGElement>('.node')) {
    const open = () => openSource(g.dataset.type!);
    g.addEventListener('click', open);
    g.addEventListener('keydown', e => { if ((e as KeyboardEvent).key === 'Enter') open(); });
  }
  $('#diagram-legend').innerHTML = Object.entries(pkgColor).map(([p, c]) => `<li><span class="swatch" style="border-color:${c}"></span>${p}</li>`).join('') +
    `<li><span class="swatch" style="border-color:var(--text-secondary)"></span>signal (a.x = b.y)</li><li><span class="swatch dashed"></span>heat port (connect)</li>` +
    `<li class="hint">${comps.length} components, ${edges.length} couplings, read from the source</li>`;
}
