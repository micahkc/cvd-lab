// Three.js view of the furnace: open clamshell body, three heater zones glowing by temperature,
// quartz tube, gas-flow particles, and the copper foil with a live graphene-coverage heatmap.
import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';

export interface SceneFrame {
  Th: number[];        // hot-face temperature per cell [K]
  Tq: number[];        // quartz temperature per cell [K]
  coverage: number[];  // per foil cell
  foilT: number[];     // per foil cell [K]
  flow: number;        // total flow [sccm]
  ch4: number;         // CH4 flow [sccm]
  zoneP: number[];     // heater power per zone [W]
}

/** Blackbody-ish incandescence: dark below ~800 K, red, orange, then yellow-white. */
function glow(T: number): THREE.Color {
  const x = Math.min(1, Math.max(0, (T - 750) / 700));
  return new THREE.Color().setRGB(Math.min(1, 1.6 * x), Math.max(0, 1.4 * x - 0.45), Math.max(0, 2 * x - 1.4));
}

export class FurnaceScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, 0.01, 20);
  private controls: OrbitControls;
  private cells: THREE.Mesh[] = [];
  private quartz: THREE.Mesh[] = [];
  private foil: THREE.Mesh[] = [];
  private zoneLights: THREE.PointLight[] = [];
  private particles: THREE.Points;
  private flowSpeed = 0;
  private ch4Fraction = 0;
  private readonly L = 0.9;

  constructor(private host: HTMLElement, private n: number, private nEnd: number, private nPerZone: number, private nS: number, private substrateFirst: number) {
    this.renderer = new THREE.WebGLRenderer({antialias: true, alpha: false});
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setClearColor(0x14161a);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.9;
    host.appendChild(this.renderer.domElement);
    this.camera.position.set(0.32, 0.3, 0.62);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 0, 0);
    this.controls.enableDamping = true;
    this.build();
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
    const geo = new THREE.BufferGeometry();
    const count = 500, pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * this.L;
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 0.02;
      pos[i * 3 + 1] = Math.sin(a) * r; pos[i * 3 + 2] = Math.cos(a) * r;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.particles = new THREE.Points(geo, new THREE.PointsMaterial({size: 0.004, vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false}));
    this.scene.add(this.particles);
    const tick = () => { this.animate(); requestAnimationFrame(tick); };
    tick();
  }

  private build() {
    const s = this.scene;
    s.add(new THREE.HemisphereLight(0xb8c4d6, 0x202024, 0.9));
    const key = new THREE.DirectionalLight(0xffffff, 1.2); key.position.set(1, 2, 1.5); s.add(key);
    const dx = this.L / this.n, x0 = -this.L / 2;
    // Lower half of the clamshell body: insulation cells whose inner face glows.
    for (let i = 0; i < this.n; i++) {
      const heated = i >= this.nEnd && i < this.nEnd + 3 * this.nPerZone;
      const m = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, dx * 0.985, 40, 1, true, Math.PI / 2, Math.PI),
        new THREE.MeshStandardMaterial({color: heated ? 0x3a3530 : 0x2a2a2e, emissive: 0x000000, side: THREE.DoubleSide, roughness: 0.9}));
      m.rotation.z = Math.PI / 2; m.position.x = x0 + (i + 0.5) * dx;
      s.add(m); this.cells.push(m);
    }
    // Shell, cut open at the top so the tube is visible.
    const shell = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, this.L, 48, 1, true, Math.PI / 2, Math.PI),
      new THREE.MeshStandardMaterial({color: 0x8a919b, metalness: 0.5, roughness: 0.45, side: THREE.DoubleSide}));
    shell.rotation.z = Math.PI / 2; s.add(shell);
    const capGeo = new THREE.RingGeometry(0.06, 0.12, 48, 1, 0, Math.PI);
    for (const side of [-1, 1]) {
      const cap = new THREE.Mesh(capGeo, new THREE.MeshStandardMaterial({color: 0x6b717a, side: THREE.DoubleSide}));
      cap.rotation.y = Math.PI / 2; cap.rotation.z = Math.PI; cap.position.x = side * this.L / 2; s.add(cap);
    }
    // Quartz tube, segmented so each cell can tint with its own temperature.
    for (let i = 0; i < this.n; i++) {
      const q = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, dx, 32, 1, true),
        new THREE.MeshPhysicalMaterial({color: 0xdfe9f2, transparent: true, opacity: 0.22, roughness: 0.05, side: THREE.DoubleSide, emissive: 0x000000, depthWrite: false}));
      q.rotation.z = Math.PI / 2; q.position.x = x0 + (i + 0.5) * dx; s.add(q); this.quartz.push(q);
    }
    const ext = new THREE.CylinderGeometry(0.025, 0.025, 0.25, 32, 1, true);
    for (const side of [-1, 1]) {
      const q = new THREE.Mesh(ext, new THREE.MeshPhysicalMaterial({color: 0xdfe9f2, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false}));
      q.rotation.z = Math.PI / 2; q.position.x = side * (this.L / 2 + 0.125); s.add(q);
      const flange = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.02, 32), new THREE.MeshStandardMaterial({color: 0xb8bec6, metalness: 0.8, roughness: 0.3}));
      flange.rotation.z = Math.PI / 2; flange.position.x = side * (this.L / 2 + 0.25); s.add(flange);
    }
    // Copper foil on the tube floor, one tile per covered cell.
    for (let j = 0; j < this.nS; j++) {
      const i = this.substrateFirst - 1 + j;
      const f = new THREE.Mesh(new THREE.PlaneGeometry(dx * 0.98, 0.02), new THREE.MeshStandardMaterial({color: 0xb87333, metalness: 0.7, roughness: 0.35, side: THREE.DoubleSide}));
      f.rotation.x = -Math.PI / 2; f.position.set(x0 + (i + 0.5) * dx, -0.017, 0); s.add(f); this.foil.push(f);
    }
    for (let z = 0; z < 3; z++) {
      const light = new THREE.PointLight(0xff6a20, 0, 0.5, 2);
      light.position.set(x0 + (this.nEnd + (z + 0.5) * this.nPerZone) * dx, 0, 0); s.add(light); this.zoneLights.push(light);
    }
    const label = (text: string, x: number) => {
      const c = document.createElement('canvas'); c.width = 256; c.height = 64;
      const g = c.getContext('2d')!; g.fillStyle = '#c9ced6'; g.font = '28px system-ui'; g.textAlign = 'center'; g.fillText(text, 128, 40);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({map: new THREE.CanvasTexture(c), transparent: true}));
      sp.scale.set(0.12, 0.03, 1); sp.position.set(x, 0.075, 0); s.add(sp);
    };
    for (let z = 0; z < 3; z++) label(`Zone ${z + 1}`, x0 + (this.nEnd + (z + 0.5) * this.nPerZone) * dx);
    label('gas in →', -this.L / 2 - 0.16);
  }

  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%'; this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  update(f: SceneFrame) {
    for (let i = 0; i < this.n; i++) {
      const m = this.cells[i].material as THREE.MeshStandardMaterial;
      m.emissive.copy(glow(f.Th[i] ?? 300)); m.emissiveIntensity = 0.6;
      (this.quartz[i].material as THREE.MeshPhysicalMaterial).emissive.copy(glow(f.Tq[i] ?? 300)).multiplyScalar(0.12);
    }
    for (let j = 0; j < this.nS; j++) {
      const c = Math.min(1, Math.max(0, f.coverage[j] ?? 0));
      const m = this.foil[j].material as THREE.MeshStandardMaterial;
      // Copper to graphene-gray as coverage rises; foil glow follows its temperature.
      m.color.setRGB(0.72 * (1 - c) + 0.22 * c, 0.45 * (1 - c) + 0.24 * c, 0.2 * (1 - c) + 0.27 * c);
      m.emissive.copy(glow(f.foilT[j] ?? 300)).multiplyScalar(0.18);
    }
    for (let z = 0; z < 3; z++) {
      const i = this.nEnd + z * this.nPerZone + Math.floor(this.nPerZone / 2);
      const T = f.Th[i] ?? 300;
      this.zoneLights[z].intensity = Math.max(0, (T - 800) / 600) * 0.6;
    }
    this.flowSpeed = Math.min(0.25, 0.01 + f.flow * 0.004);
    this.ch4Fraction = f.flow > 0 ? f.ch4 / f.flow : 0;
  }

  private animate() {
    this.controls.update();
    const pos = this.particles.geometry.getAttribute('position') as THREE.BufferAttribute;
    const col = this.particles.geometry.getAttribute('color') as THREE.BufferAttribute;
    const dt = 1 / 60, ext = this.L / 2 + 0.25;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i) + this.flowSpeed * dt;
      if (x > ext) x = -ext;
      pos.setX(i, x);
      const isCH4 = (i % 100) / 100 < this.ch4Fraction;
      if (this.flowSpeed < 0.012) col.setXYZ(i, 0.12, 0.13, 0.15);
      else if (isCH4) col.setXYZ(i, 0.95, 0.65, 0.2); else col.setXYZ(i, 0.45, 0.72, 1.0);
    }
    pos.needsUpdate = true; col.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
  }
}
