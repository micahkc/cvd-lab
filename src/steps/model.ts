// ① Model: component diagram of Examples.TubeCVD generated from its source: component declarations
// are boxes, connect() statements and signal equations (a.x = b.y) are arrows. Click a box for its source.
import {$, sources} from '../app';
import {openSource} from '../source-pane';

interface Comp { name: string; type: string; decl: string; uses: string[] }
interface Edge { from: string; to: string; label: string; kind: 'signal' | 'connect' }

/** Components and couplings of the TubeCVD model body. */
export function parseTwin(src: string): {comps: Comp[]; edges: Edge[]} {
  const body = src.slice(src.indexOf('model TubeCVD'), src.indexOf('end TubeCVD;'));
  const comps: Comp[] = [];
  for (const m of body.matchAll(/^\s{4}((?:[A-Z]\w*\.)+[A-Z]\w*)\s+([^;]+);/gm)) {
    const type = m[1];
    for (const part of m[2].split(/,(?![^(]*\))/)) {
      const name = part.trim().match(/^(\w+)/)?.[1];
      // what is specific to this instance: its declaration and the equations that mention it
      const uses = [...body.matchAll(new RegExp(String.raw`^\s*([^\n]*\b${name}\.[^\n]*;)\s*$`, 'gm'))].map(u => u[1].trim()).filter(u => !/^(Control|Furnace|Gas|Kinetics)\./.test(u));
      if (name) comps.push({name, type, decl: `${type} ${part.trim()};`, uses});
    }
  }
  const names = new Set(comps.map(c => c.name));
  const edges: Edge[] = [];
  // one arrow per pair of components; its label lists every signal on it (e.g. pCH4, pH2)
  const add = (e: Edge) => {
    if (e.from === e.to) return;
    const same = edges.find(x => x.from === e.from && x.to === e.to);
    if (!same) edges.push(e);
    else if (!same.label.split(', ').includes(e.label)) same.label += ', ' + e.label;
  };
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
const W = 172, H = 38, GX = 250, GY = 62, PAD = 16;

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
    // forward arrows: label near the target end, where arrows from one source have fanned apart
    // (and near the source when several arrows converge on one target)
    const fanIn = edges.filter(x => x.to === e.to && xy(x.from).x < b.x).length, fanOut = edges.filter(x => x.from === e.from && xy(x.to).x > a.x).length;
    const t = fanIn > fanOut ? 0.2 : 0.8, u = 1 - t, bez = (p0: number, p1: number, p2: number, p3: number) => u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
    const lx = back ? (a.x + b.x) / 2 + W / 2 : bez(x1, x1 + 50, x2 - 50, x2) + (t < 0.5 ? 14 : -14), ly = back ? Math.max(a.y, b.y) + H + 30 : bez(y1, y1, y2, y2) - 5;
    return `<path d="${d}" class="edge ${e.kind}" marker-end="url(#arrow)"><title>${e.from} → ${e.to}: ${e.label}</title></path>` +
      `<text x="${lx}" y="${ly}" class="edge-label">${e.label}</text>`;
  }).join('');
  const boxes = comps.map(c => {
    const {x, y} = xy(c.name);
    const pkg = c.type.split('.')[0];
    return `<g class="node" data-type="${c.type}" data-name="${c.name}" tabindex="0" role="button" aria-label="${c.name}: ${c.type}">
      <rect x="${x}" y="${y}" width="${W}" height="${H}" rx="6" style="stroke:${pkgColor[pkg] ?? 'var(--border)'}"/>
      <text x="${x + 10}" y="${y + 16}" class="node-name">${c.name}</text><text x="${x + 10}" y="${y + 30}" class="node-type">${c.type}</text></g>`;
  }).join('');
  $('#diagram').innerHTML = `<svg viewBox="0 0 ${width} ${height + 40}" width="100%" role="img" aria-label="Component diagram of Examples.TubeCVD">
    <defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L8,4 L0,8 z" fill="var(--text-secondary)"/></marker></defs>
    ${lines}${boxes}</svg>`;
  const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const info = (c: Comp) => {
    const same = comps.filter(x => x.type === c.type).map(x => x.name);
    for (const n of $('#diagram').querySelectorAll<SVGGElement>('.node')) {
      n.classList.toggle('selected', n.dataset.name === c.name);
      n.classList.toggle('sibling', n.dataset.name !== c.name && n.dataset.type === c.type);
    }
    $('#node-info').innerHTML =
      `<p><b>${c.name}</b> is ${same.length > 1 ? `one of ${same.length} copies of the block <code>${c.type}</code> (${same.join(', ')}). They share one definition, so the code pane shows the same block for each. What differs is how each copy is wired into the twin:` : `the twin's <code>${c.type}</code>, now open in the code pane. It is wired into the twin like this:`}</p>` +
      `<pre>${esc([c.decl, ...c.uses].join('\n'))}</pre>` +
      `<p class="hint">These lines are in <button class="linkish" id="open-twin">Examples.TubeCVD</button>; the block itself is <button class="linkish" id="open-class">${c.type}</button>.</p>`;
    $('#open-twin').addEventListener('click', () => openSource('Examples.TubeCVD'));
    $('#node-info').scrollIntoView({block: 'nearest', behavior: 'smooth'});
    $('#open-class').addEventListener('click', () => openSource(c.type));
  };
  for (const g of $('#diagram').querySelectorAll<SVGGElement>('.node')) {
    const open = () => { openSource(g.dataset.type!); info(comps.find(c => c.name === g.dataset.name)!); };
    g.addEventListener('click', open);
    g.addEventListener('keydown', e => { if ((e as KeyboardEvent).key === 'Enter') open(); });
  }
  $('#diagram-legend').innerHTML = Object.entries(pkgColor).map(([p, c]) => `<li><span class="swatch" style="border-color:${c}"></span>${p}</li>`).join('') +
    `<li><span class="swatch" style="border-color:var(--text-secondary)"></span>signal (a.x = b.y)</li><li><span class="swatch dashed"></span>heat port (connect)</li>` +
    `<li class="hint">${comps.length} components, ${edges.length} couplings, read from the source</li>`;
}
