import * as THREE from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import type { MeshData } from './types';
import { createMeshData } from './geometry';

export interface ImportOptions {
  autoFit?: boolean;
  targetSizeMm?: number;
  manualScale?: number;
}

export function parseModelFile(fileName: string, data: ArrayBuffer | string, options: ImportOptions = {}): MeshData {
  const lower = fileName.toLowerCase();
  let parsed: THREE.Object3D | THREE.BufferGeometry;
  let format: 'obj' | 'stl';

  if (lower.endsWith('.obj')) {
    format = 'obj';
    const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
    parsed = new OBJLoader().parse(text);
  } else if (lower.endsWith('.stl')) {
    format = 'stl';
    const buffer = typeof data === 'string' ? new TextEncoder().encode(data).buffer : data;
    parsed = new STLLoader().parse(buffer as ArrayBuffer);
  } else {
    throw new Error('仅支持 .OBJ 或 .STL 文件');
  }

  const root: THREE.Object3D = parsed instanceof THREE.BufferGeometry ? new THREE.Mesh(parsed) : parsed;

  root.updateMatrixWorld(true);
  const positions: number[] = [];
  const indices: number[] = [];
  let sourceVertices = 0;

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const geo = mesh.geometry;
    const posAttr = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!posAttr) return;
    const startVertex = positions.length / 3;
    const v = new THREE.Vector3();
    for (let i = 0; i < posAttr.count; i++) {
      v.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
      positions.push(v.x, v.y, v.z);
    }
    sourceVertices += posAttr.count;
    if (geo.index) {
      for (let i = 0; i < geo.index.count; i++) indices.push(startVertex + geo.index.getX(i));
    } else {
      for (let i = 0; i < posAttr.count; i++) indices.push(startVertex + i);
    }
  });

  if (!positions.length || !indices.length) throw new Error('文件中没有找到可用于推演的三角网格');

  let mesh = createMeshData({
    name: fileName.replace(/\.(obj|stl)$/i, ''),
    positions: new Float32Array(positions),
    indices: new Uint32Array(indices),
    sourceFormat: format
  });

  const notes: string[] = [];
  const manualScale = options.manualScale ?? 1;
  if (Number.isFinite(manualScale) && manualScale > 0 && Math.abs(manualScale - 1) > 1e-6) {
    scaleMesh(mesh, manualScale);
    notes.push(`按 ${manualScale}× 缩放`);
  }

  if (options.autoFit !== false) {
    const target = options.targetSizeMm ?? 420;
    const longest = Math.max(mesh.bounds.size[0], mesh.bounds.size[1], mesh.bounds.size[2]);
    if (longest > 0 && Math.abs(longest - target) > target * 0.08) {
      const s = target / longest;
      scaleMesh(mesh, s);
      notes.push(`已自动居中，并将最长边归一到 ${target} mm（原始最长边 ${longest.toFixed(1)}）`);
    }
  }
  centerMesh(mesh);
  (mesh as MeshData & { notes?: string[] }).notes = notes;
  return mesh;
}

function scaleMesh(mesh: MeshData, s: number) {
  for (let i = 0; i < mesh.positions.length; i++) mesh.positions[i] *= s;
  mesh.bounds.min = mesh.bounds.min.map((v) => v * s) as [number, number, number];
  mesh.bounds.max = mesh.bounds.max.map((v) => v * s) as [number, number, number];
  mesh.bounds.center = mesh.bounds.center.map((v) => v * s) as [number, number, number];
  mesh.bounds.size = mesh.bounds.size.map((v) => v * s) as [number, number, number];
  mesh.bounds.radius *= s;
}

function centerMesh(mesh: MeshData) {
  const c = mesh.bounds.center;
  for (let i = 0; i < mesh.positions.length; i += 3) {
    mesh.positions[i] -= c[0];
    mesh.positions[i + 1] -= c[1];
    mesh.positions[i + 2] -= c[2];
  }
  mesh.bounds = {
    ...mesh.bounds,
    min: [mesh.bounds.min[0] - c[0], mesh.bounds.min[1] - c[1], mesh.bounds.min[2] - c[2]],
    max: [mesh.bounds.max[0] - c[0], mesh.bounds.max[1] - c[1], mesh.bounds.max[2] - c[2]],
    center: [0, 0, 0]
  };
  mesh.bounds.size = [
    mesh.bounds.max[0] - mesh.bounds.min[0],
    mesh.bounds.max[1] - mesh.bounds.min[1],
    mesh.bounds.size[2]
  ];
  mesh.bounds.size = [
    mesh.bounds.max[0] - mesh.bounds.min[0],
    mesh.bounds.max[1] - mesh.bounds.min[1],
    mesh.bounds.max[2] - mesh.bounds.min[2]
  ];
  mesh.bounds.radius = Math.hypot(...mesh.bounds.size) / 2;
  mesh.normals = new Float32Array(mesh.positions.length);
  const normals = createMeshData({
    name: mesh.name,
    positions: mesh.positions,
    indices: mesh.indices,
    sourceFormat: mesh.sourceFormat
  }).normals;
  mesh.normals = normals;
}
