import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { FilmSpec, Pose, SimResult, Workpiece } from '../core/types';
import { poseMatrix, matrixAtProgress } from '../core/pose';
import { createPatternCanvas, strainColor } from './filmTextures';

export class HydroViewport {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private resizeObserver?: ResizeObserver;
  private raf = 0;
  private disposed = false;

  private workpiece?: THREE.Mesh;
  private appearanceOverlay?: THREE.Mesh;
  private film?: THREE.Mesh;
  private heat?: THREE.Mesh;
  private water: THREE.Mesh;
  private grid: THREE.GridHelper;
  private patternTexture?: THREE.CanvasTexture;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene.background = new THREE.Color('#0b1220');
    this.scene.fog = new THREE.Fog('#0b1220', 900, 1900);

    this.camera = new THREE.PerspectiveCamera(42, 1, 1, 5000);
    this.camera.position.set(430, 300, 520);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(0, 0, 0);

    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
    } catch (e) {
      console.warn('Room environment unavailable, using direct lights only', e);
    }

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x111827, 1.25);
    this.scene.add(hemi);
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(360, 520, 260);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = -520;
    key.shadow.camera.right = 520;
    key.shadow.camera.top = 520;
    key.shadow.camera.bottom = -520;
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x7dd3fc, 1.1);
    rim.position.set(-420, 220, -360);
    this.scene.add(rim);

    this.water = new THREE.Mesh(
      new THREE.PlaneGeometry(1100, 820),
      new THREE.MeshPhysicalMaterial({
        color: '#1580a8',
        transparent: true,
        opacity: 0.2,
        roughness: 0.08,
        metalness: 0,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    this.water.rotation.x = -Math.PI / 2;
    this.water.position.y = 0;
    this.water.receiveShadow = true;
    this.scene.add(this.water);

    this.grid = new THREE.GridHelper(1000, 40, 0x38bdf8, 0x1e293b);
    (this.grid.material as THREE.Material).transparent = true;
    (this.grid.material as THREE.Material).opacity = 0.22;
    this.grid.position.y = -0.2;
    this.scene.add(this.grid);

    this.observeResize();
    this.resize();
    this.loop();
  }

  private observeResize() {
    if (typeof ResizeObserver === 'undefined' || !this.canvas.parentElement) return;
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.canvas.parentElement);
  }

  resize() {
    const parent = this.canvas.parentElement;
    const width = this.canvas.clientWidth || parent?.clientWidth || 640;
    const height = this.canvas.clientHeight || parent?.clientHeight || 420;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  frameCamera(radius = 320) {
    const d = radius * 2.35;
    this.camera.position.set(d * 0.72, d * 0.52, d * 0.9);
    this.controls.target.set(0, 0, 0);
    this.controls.minDistance = radius * 0.7;
    this.controls.maxDistance = radius * 7;
    this.controls.update();
  }

  setWorkpiece(workpiece: Workpiece, options: { appearanceOverlay?: boolean } = {}) {
    this.clearWorkpiece();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(workpiece.mesh.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(workpiece.mesh.normals, 3));
    g.setIndex(new THREE.BufferAttribute(workpiece.mesh.indices, 1));
    g.computeBoundingSphere();

    const mat = new THREE.MeshStandardMaterial({
      color: '#a8b3c1',
      metalness: 0.18,
      roughness: 0.48,
      side: THREE.DoubleSide
    });
    this.workpiece = new THREE.Mesh(g, mat);
    this.workpiece.castShadow = true;
    this.workpiece.receiveShadow = true;
    this.scene.add(this.workpiece);

    if (options.appearanceOverlay !== false) {
      const positions: number[] = [];
      for (let t = 0; t < workpiece.stats.triangleCount; t++) {
        if (!workpiece.appearance[t]) continue;
        for (let c = 0; c < 3; c++) {
          const vi = workpiece.mesh.indices[t * 3 + c] * 3;
          positions.push(workpiece.mesh.positions[vi], workpiece.mesh.positions[vi + 1], workpiece.mesh.positions[vi + 2]);
        }
      }
      const og = new THREE.BufferGeometry();
      og.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      og.computeVertexNormals();
      this.appearanceOverlay = new THREE.Mesh(
        og,
        new THREE.MeshBasicMaterial({
          color: 0x34d399,
          transparent: true,
          opacity: 0.16,
          side: THREE.DoubleSide,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2
        })
      );
      this.appearanceOverlay.renderOrder = 2;
      this.workpiece.add(this.appearanceOverlay);
    }

    this.frameCamera(workpiece.mesh.bounds.radius);
  }

  setPose(pose: Pose) {
    if (!this.workpiece) return;
    this.workpiece.matrixAutoUpdate = false;
    this.workpiece.matrix.copy(poseMatrix(pose));
    this.workpiece.matrixWorldNeedsUpdate = true;
  }

  setResultPose(result: SimResult) {
    if (!this.workpiece) return;
    this.workpiece.matrix.copy(matrixAtProgress(result.params, 1));
    this.workpiece.matrixWorldNeedsUpdate = true;
  }

  setWaterVisible(visible: boolean) {
    this.water.visible = visible;
    this.grid.visible = visible;
  }

  setAppearanceOverlayVisible(visible: boolean) {
    if (this.appearanceOverlay) this.appearanceOverlay.visible = visible;
  }

  setFilm(result: SimResult, film: FilmSpec, heatmap = false) {
    this.clearFilm();
    const { cols, rows } = result;
    const positions = result.positions;
    const uvs = new Float32Array(cols * rows * 2);
    const indices: number[] = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        uvs[i * 2] = x / (cols - 1);
        uvs[i * 2 + 1] = y / (rows - 1);
      }
    }
    for (let y = 0; y < rows - 1; y++) {
      for (let x = 0; x < cols - 1; x++) {
        const a = y * cols + x;
        const b = a + 1;
        const c = a + cols;
        const d = c + 1;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const canvas = createPatternCanvas(film, 768);
    this.patternTexture = new THREE.CanvasTexture(canvas);
    this.patternTexture.colorSpace = THREE.SRGBColorSpace;
    this.patternTexture.wrapS = this.patternTexture.wrapT = THREE.RepeatWrapping;
    this.patternTexture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    const material = new THREE.MeshPhysicalMaterial({
      map: this.patternTexture,
      color: 0xffffff,
      roughness: film.roughness,
      metalness: film.pattern === 'carbon' ? 0.18 : 0.02,
      clearcoat: film.clearcoat,
      clearcoatRoughness: film.pattern === 'wood' ? 0.12 : 0.22,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.965
    });
    material.anisotropy = film.anisotropy;
    material.anisotropyRotation = Math.PI / 5;

    this.film = new THREE.Mesh(geo, material);
    this.film.castShadow = true;
    this.film.receiveShadow = true;
    this.film.renderOrder = 3;
    this.scene.add(this.film);

    const colors = new Float32Array(cols * rows * 3);
    for (let i = 0; i < cols * rows; i++) {
      const stretch = result.strain.principalMax[i];
      const strain = Math.max(0, stretch - 1);
      const flag = result.strain.flags[i];
      let t = strain / 0.85;
      if (flag & 4) t = 1;
      else if (flag & 16) t = Math.max(t, 0.72);
      else if (flag & 8) t = Math.max(t, 0.55);
      const [r, g, b] = strainColor(Math.min(1, t));
      colors[i * 3] = r / 255;
      colors[i * 3 + 1] = g / 255;
      colors[i * 3 + 2] = b / 255;
    }
    const heatGeo = new THREE.BufferGeometry();
    heatGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    heatGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    heatGeo.setIndex(indices);
    heatGeo.computeVertexNormals();
    this.heat = new THREE.Mesh(
      heatGeo,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: heatmap ? 0.58 : 0,
        side: THREE.DoubleSide,
        depthWrite: false
      })
    );
    this.heat.renderOrder = 4;
    this.scene.add(this.heat);
  }

  setHeatmapVisible(visible: boolean) {
    if (this.heat) (this.heat.material as THREE.MeshBasicMaterial).opacity = visible ? 0.62 : 0;
  }

  private clearWorkpiece() {
    if (this.workpiece) {
      this.scene.remove(this.workpiece);
      this.workpiece.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose();
      });
      this.workpiece = undefined;
      this.appearanceOverlay = undefined;
    }
  }

  private clearFilm() {
    for (const mesh of [this.film, this.heat]) {
      if (!mesh) continue;
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material;
      mat.dispose();
    }
    this.film = undefined;
    this.heat = undefined;
    this.patternTexture?.dispose();
  }

  captureThumbnail(): string | undefined {
    this.renderer.render(this.scene, this.camera);
    try {
      return this.renderer.domElement.toDataURL('image/jpeg', 0.82);
    } catch {
      return undefined;
    }
  }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver?.disconnect();
    this.controls.dispose();
    this.clearFilm();
    this.clearWorkpiece();
    this.renderer.dispose();
  }
}
