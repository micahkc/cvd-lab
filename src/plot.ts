// Small canvas chart: thin lines, points with error bars, recessive grid, HTML legend,
// crosshair + tooltip on hover, optional time cursor. One y-axis per chart, always.

export interface Series {
  name: string;
  x: ArrayLike<number>;
  y: ArrayLike<number>;
  color: string;
  kind?: 'line' | 'points' | 'band' | 'step';
  y2?: ArrayLike<number>; // upper edge for kind 'band' (y is the lower edge)
  dash?: number[];
  err?: ArrayLike<number>;
  hollow?: ArrayLike<boolean>;
  legend?: boolean;
}

export interface ChartOptions {
  title: string;
  yLabel: string;
  xLabel?: string;
  height?: number;
  xFormat?: (x: number) => string;
  yFormat?: (y: number) => string;
  yMin?: number;
  yMax?: number;
  xMin?: number;
  xMax?: number;
  zeroLine?: boolean;
  badge?: string;
  /** Shaded x ranges behind the data, e.g. process phases. */
  regions?: {x0: number; x1: number; label: string}[];
  /** Called with the hovered x (or undefined) so other charts can follow. */
  onHover?: (x: number | undefined) => void;
  yLog?: boolean;
}

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

const tickFmt = (ticks: number[]) => {
  const step = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : 1;
  const d = Math.max(0, Math.min(6, -Math.floor(Math.log10(step) + 1e-9)));
  return (v: number) => Math.abs(v) >= 1e5 ? v.toExponential(1) : v.toFixed(d);
};

function niceTicks(lo: number, hi: number, n = 5): number[] {
  if (!isFinite(lo) || !isFinite(hi)) return [];
  if (hi === lo) { hi = lo + 1; lo = lo - 1; }
  const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

export const fmt = (v: number) => {
  if (!isFinite(v)) return '–';
  const a = Math.abs(v);
  if (a !== 0 && (a < 1e-3 || a >= 1e5)) return v.toExponential(2);
  return a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toFixed(3);
};

export class Chart {
  readonly root: HTMLElement;
  private canvas = document.createElement('canvas');
  private legendEl = document.createElement('div');
  private tip = document.createElement('div');
  private series: Series[] = [];
  private cursor: number | undefined;
  private hoverX: number | undefined;
  private box = {l: 52, r: 12, t: 8, b: 30};
  private xr = [0, 1];
  private yr = [0, 1];

  constructor(parent: HTMLElement, private opts: ChartOptions) {
    this.root = document.createElement('figure');
    this.root.className = 'chart';
    const head = document.createElement('figcaption');
    head.innerHTML = `<span class="chart-title"></span>${opts.badge ? `<span class="badge">${opts.badge}</span>` : ''}`;
    head.querySelector('.chart-title')!.textContent = opts.title;
    this.legendEl.className = 'legend';
    head.appendChild(this.legendEl);
    const wrap = document.createElement('div');
    wrap.className = 'chart-canvas';
    wrap.style.height = `${opts.height ?? 180}px`;
    this.tip.className = 'tooltip';
    wrap.append(this.canvas, this.tip);
    this.root.append(head, wrap);
    parent.appendChild(this.root);
    new ResizeObserver(() => this.draw()).observe(wrap);
    this.canvas.addEventListener('pointermove', e => {
      const r = this.canvas.getBoundingClientRect();
      const px = e.clientX - r.left;
      const {l, r: rr} = this.box;
      if (px < l || px > r.width - rr) { this.hoverX = undefined; } else {
        this.hoverX = this.xr[0] + (px - l) / (r.width - l - rr) * (this.xr[1] - this.xr[0]);
      }
      this.draw();
      this.opts.onHover?.(this.hoverX);
    });
    this.canvas.addEventListener('pointerleave', () => { this.hoverX = undefined; this.draw(); this.opts.onHover?.(undefined); });
  }

  setSeries(series: Series[]) { this.series = series; this.renderLegend(); this.draw(); }
  setCursor(x: number | undefined) { this.cursor = x; this.draw(); }
  /** Show the hover line and tooltip at x (driven by another chart). */
  setHover(x: number | undefined) { this.hoverX = x; this.draw(); }
  setOptions(o: Partial<ChartOptions>) { Object.assign(this.opts, o); this.draw(); }

  private renderLegend() {
    const shown = this.series.filter(s => s.legend !== false && s.kind !== 'band');
    this.legendEl.replaceChildren(...(shown.length < 2 ? [] : shown.map(s => {
      const item = document.createElement('span');
      item.className = 'legend-item';
      const sw = document.createElement('span');
      sw.className = s.kind === 'points' ? 'swatch dot' : 'swatch';
      sw.style.background = s.kind === 'points' ? s.color : 'transparent';
      sw.style.borderColor = s.color;
      if (s.dash) sw.style.borderTopStyle = 'dashed';
      item.append(sw, document.createTextNode(s.name));
      return item;
    })));
  }

  private ranges() {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const s of this.series) for (let i = 0; i < s.x.length; i++) {
      const x = s.x[i], y = s.y[i], e = s.err?.[i] ?? 0, y2 = s.y2?.[i] ?? y;
      if (!isFinite(x) || !isFinite(y)) continue;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      y0 = Math.min(y0, y - e, isFinite(y2) ? y2 : y); y1 = Math.max(y1, y + e, isFinite(y2) ? y2 : y);
    }
    if (!isFinite(x0)) { x0 = 0; x1 = 1; y0 = 0; y1 = 1; }
    if (this.opts.zeroLine) { y0 = Math.min(y0, 0); y1 = Math.max(y1, 0); }
    if (this.opts.yLog) { y0 = Math.log10(Math.max(y0, 1e-12)); y1 = Math.log10(Math.max(y1, 1e-12)); }
    const pad = (y1 - y0) * 0.06 || 1;
    this.xr = [this.opts.xMin ?? x0, this.opts.xMax ?? x1];
    this.yr = [this.opts.yMin ?? y0 - pad, this.opts.yMax ?? y1 + pad];
  }

  draw() {
    const c = this.canvas, dpr = devicePixelRatio || 1;
    const W = c.clientWidth, H = c.clientHeight;
    if (!W || !H) return;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const g = c.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    this.ranges();
    const {l, r, t, b} = this.box;
    const pw = W - l - r, ph = H - t - b;
    const X = (x: number) => l + (x - this.xr[0]) / (this.xr[1] - this.xr[0] || 1) * pw;
    const lg = (y: number) => this.opts.yLog ? Math.log10(Math.max(y, 1e-12)) : y;
    const Y = (y: number) => t + (1 - (lg(y) - this.yr[0]) / (this.yr[1] - this.yr[0] || 1)) * ph;
    const Yt = (v: number) => t + (1 - (v - this.yr[0]) / (this.yr[1] - this.yr[0] || 1)) * ph;
    const grid = css('--grid'), axis = css('--text-secondary'), surface = css('--surface-1');
    g.font = '11px ui-sans-serif, system-ui, sans-serif';
    g.lineWidth = 1;
    g.fillStyle = axis;
    g.textAlign = 'right'; g.textBaseline = 'middle';
    const yt = niceTicks(this.yr[0], this.yr[1], Math.max(2, Math.floor(ph / 32))), yf = this.opts.yFormat ?? tickFmt(yt);
    for (const v of yt) {
      g.strokeStyle = v === 0 && this.opts.zeroLine ? axis : grid;
      g.beginPath(); g.moveTo(l, Math.round(Yt(v)) + 0.5); g.lineTo(l + pw, Math.round(Yt(v)) + 0.5); g.stroke();
      g.fillText(this.opts.yLog ? fmt(10 ** v) : yf(v), l - 6, Yt(v));
    }
    for (const rg of this.opts.regions ?? []) {
      const a = Math.max(l, X(rg.x0)), z = Math.min(l + pw, X(rg.x1));
      if (z <= a) continue;
      g.fillStyle = css('--region'); g.fillRect(a, t, z - a, ph);
      g.fillStyle = axis; g.textAlign = 'left'; g.textBaseline = 'top';
      if (z - a > g.measureText(rg.label).width + 8) g.fillText(rg.label, a + 4, t + 2);
    }
    g.fillStyle = axis;
    g.textAlign = 'center'; g.textBaseline = 'top';
    const xt = niceTicks(this.xr[0], this.xr[1], Math.max(2, Math.floor(pw / 80))), xf = this.opts.xFormat ?? tickFmt(xt);
    for (const v of xt) {
      g.fillText(xf(v), X(v), t + ph + 6);
    }
    g.save();
    g.translate(11, t + ph / 2); g.rotate(-Math.PI / 2); g.textBaseline = 'middle';
    g.fillText(this.opts.yLabel, 0, 0);
    g.restore();
    if (this.opts.xLabel) { g.textAlign = 'right'; g.textBaseline = 'bottom'; g.fillText(this.opts.xLabel, l + pw, H - 1); }

    g.save();
    g.beginPath(); g.rect(l, t - 4, pw, ph + 8); g.clip();
    for (const s of this.series) {
      g.strokeStyle = s.color;
      if (s.kind === 'band') {
        g.globalAlpha = 0.18; g.fillStyle = s.color; g.beginPath();
        let started = false;
        for (let i = 0; i < s.x.length; i++) { if (!isFinite(s.y[i])) continue; started ? g.lineTo(X(s.x[i]), Y(s.y[i])) : g.moveTo(X(s.x[i]), Y(s.y[i])); started = true; }
        for (let i = s.x.length - 1; i >= 0; i--) if (isFinite(s.y2![i])) g.lineTo(X(s.x[i]), Y(s.y2![i]));
        g.closePath(); g.fill(); g.globalAlpha = 1;
      } else if (s.kind === 'step') {
        g.lineWidth = 2; g.setLineDash(s.dash ?? []); g.beginPath();
        let pen = false, py = 0;
        for (let i = 0; i < s.x.length; i++) {
          if (!isFinite(s.y[i])) { pen = false; continue; }
          if (!pen) g.moveTo(X(s.x[i]), Y(s.y[i])); else { g.lineTo(X(s.x[i]), Y(py)); g.lineTo(X(s.x[i]), Y(s.y[i])); }
          pen = true; py = s.y[i];
        }
        g.stroke(); g.setLineDash([]);
      } else if (s.kind === 'points') {
        for (let i = 0; i < s.x.length; i++) {
          const x = X(s.x[i]), y = Y(s.y[i]), e = s.err?.[i];
          if (e) { g.lineWidth = 1; g.beginPath(); g.moveTo(x, Y(s.y[i] - e)); g.lineTo(x, Y(s.y[i] + e)); g.stroke(); }
          g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2);
          g.lineWidth = 2; g.strokeStyle = surface; g.stroke();
          g.fillStyle = s.hollow?.[i] ? surface : s.color; g.fill();
          g.lineWidth = 1.5; g.strokeStyle = s.color; g.stroke();
        }
      } else {
        g.lineWidth = 2; g.setLineDash(s.dash ?? []); g.lineJoin = 'round';
        g.beginPath();
        let pen = false;
        for (let i = 0; i < s.x.length; i++) {
          if (!isFinite(s.y[i])) { pen = false; continue; }
          pen ? g.lineTo(X(s.x[i]), Y(s.y[i])) : g.moveTo(X(s.x[i]), Y(s.y[i])); pen = true;
        }
        g.stroke(); g.setLineDash([]);
      }
    }
    g.restore();

    const marker = (x: number, color: string) => {
      g.strokeStyle = color; g.lineWidth = 1;
      g.beginPath(); g.moveTo(Math.round(X(x)) + 0.5, t); g.lineTo(Math.round(X(x)) + 0.5, t + ph); g.stroke();
    };
    if (this.cursor !== undefined) marker(this.cursor, css('--accent'));
    if (this.hoverX === undefined) { this.tip.style.display = 'none'; return; }
    marker(this.hoverX, axis);
    const rows: string[] = [];
    for (const s of this.series) {
      if (!s.x.length || s.kind === 'band') continue;
      let best = 0, d = Infinity;
      for (let i = 0; i < s.x.length; i++) { const dd = Math.abs(s.x[i] - this.hoverX); if (dd < d) { d = dd; best = i; } }
      if (s.kind === 'points' && Math.abs(X(s.x[best]) - X(this.hoverX)) > 12) continue;
      if (s.kind !== 'points') { g.beginPath(); g.arc(X(s.x[best]), Y(s.y[best]), 3.5, 0, Math.PI * 2); g.fillStyle = s.color; g.fill(); g.lineWidth = 2; g.strokeStyle = surface; g.stroke(); }
      rows.push(`<div><i style="background:${s.color}"></i>${s.name}<b>${(this.opts.yFormat ?? fmt)(s.y[best])}${s.err?.[best] ? ` ± ${fmt(s.err[best])}` : ''}</b></div>`);
    }
    if (!rows.length) { this.tip.style.display = 'none'; return; }
    this.tip.innerHTML = `<div class="tip-x">${this.opts.xLabel ?? ''} ${(this.opts.xFormat ?? fmt)(this.hoverX)}</div>${rows.join('')}`;
    this.tip.style.display = 'block';
    const left = X(this.hoverX) + 14;
    this.tip.style.left = `${left + this.tip.offsetWidth > W ? X(this.hoverX) - 14 - this.tip.offsetWidth : left}px`;
    this.tip.style.top = `${t + 4}px`;
  }
}
