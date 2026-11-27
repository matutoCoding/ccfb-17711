import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { MeshData, Vec3 } from './types';
import { createMeshData } from './geometry';

function roundedRectSDF(x: number, z: number, cx: number, cz: number, hx: number, hz: number, r: number) {
  const qx = Math.abs(x - cx) - (hx - r);
  const qz = Math.abs(z - cz) - (hz - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}

function centerMeshData(mesh: MeshData): MeshData {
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
    mesh.bounds.max[2] - mesh.bounds.min[2]
  ];
  mesh.bounds.radius = Math.hypot(...mesh.bounds.size) / 2;
  mesh.normals = new Float32Array(mesh.positions.length);
  return createMeshData({
    name: mesh.name,
    positions: mesh.positions,
    indices: mesh.indices,
    uvs: mesh.uvs,
    sourceFormat: mesh.sourceFormat
  });
}

export function createConsolePanelMesh(): MeshData {
  const W = 420;
  const D = 280;
  const nx = 96;
  const nz = 64;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const topY = (x: number, z: number) => {
    const edgeDist = Math.min(W / 2 - Math.abs(x), D / 2 - Math.abs(z));
    const edgeBevel = 1 - smoothstepLocal(0, 14, Math.max(0, edgeDist));
    const grooveD = roundedRectSDF(x, z, -18, 0, 142, 25, 13);
    const groove = 1 - smoothstepLocal(-2.5, 4.5, grooveD);
    const smallD = roundedRectSDF(x, z, 142, 72, 34, 20, 9);
    const smallTray = (1 - smoothstepLocal(-2, 4, smallD)) * 0.55;
    return 12 - 6 * edgeBevel - 9 * groove - 5 * smallTray;
  };

  for (let iz = 0; iz <= nz; iz++) {
    const z = -D / 2 + (iz / nz) * D;
    for (let ix = 0; ix <= nx; ix++) {
      const x = -W / 2 + (ix / nx) * W;
      positions.push(x, topY(x, z), z);
      uvs.push(ix / nx, iz / nz);
    }
  }

  const row = nx + 1;
  const topIndex = (ix: number, iz: number) => iz * row + ix;
  for (let iz = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++) {
      const a = topIndex(ix, iz);
      const b = topIndex(ix + 1, iz);
      const c = topIndex(ix, iz + 1);
      const d = topIndex(ix + 1, iz + 1);
      indices.push(a, c, b, b, c, d);
    }
  }

  // Vertical perimeter walls. Duplicate bottom vertices to keep hard side normals.
  const addSide = (topA: number, topB: number, x: number, z: number, x2: number, z2: number) => {
    const ba = positions.length / 3;
    positions.push(x, -12, z);
    const bb = positions.length / 3;
    positions.push(x2, -12, z2);
    uvs.push(0, 0, 1, 0);
    indices.push(topA, topB, bb, topA, bb, ba);
  };

  for (let ix = 0; ix < nx; ix++) {
    const a = topIndex(ix, 0);
    const b = topIndex(ix + 1, 0);
    addSide(a, b, -W / 2 + (ix / nx) * W, -D / 2, -W / 2 + ((ix + 1) / nx) * W, -D / 2);
  }
  for (let ix = 0; ix < nx; ix++) {
    const a = topIndex(ix, nz);
    const b = topIndex(ix + 1, nz);
    // Back/front side winding is corrected by normal recomputation; order kept outward.
    const ba = positions.length / 3;
    positions.push(-W / 2 + (ix / nx) * W, -12, D / 2);
    const bb = positions.length / 3;
    positions.push(-W / 2 + ((ix + 1) / nx) * W, -12, D / 2);
    uvs.push(0, 0, 1, 0);
    indices.push(a, ba, bb, a, bb, b);
  }
  for (let iz = 0; iz < nz; iz++) {
    const a = topIndex(0, iz);
    const b = topIndex(0, iz + 1);
    const ba = positions.length / 3;
    positions.push(-W / 2, -12, -D / 2 + (iz / nz) * D);
    const bb = positions.length / 3;
    positions.push(-W / 2, -12, -D / 2 + ((iz + 1) / nz) * D);
    uvs.push(0, 0, 1, 0);
    indices.push(a, ba, b, ba, bb, b);
  }
  for (let iz = 0; iz < nz; iz++) {
    const a = topIndex(nx, iz);
    const b = topIndex(nx, iz + 1);
    const ba = positions.length / 3;
    positions.push(W / 2, -12, -D / 2 + (iz / nz) * D);
    const bb = positions.length / 3;
    positions.push(W / 2, -12, -D / 2 + ((iz + 1) / nz) * D);
    uvs.push(0, 0, 1, 0);
    indices.push(a, b, ba, b, bb, ba);
  }

  const base = positions.length / 3;
  positions.push(
    -W / 2, -12, -D / 2,
    W / 2, -12, -D / 2,
    -W / 2, -12, D / 2,
    W / 2, -12, D / 2
  );
  uvs.push(0, 0, 1, 0, 0, 1, 1, 1);
  indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);

  return createMeshData({
    name: '带凹槽中控面板',
    positions: new Float32Array(positions),
    indices: new Uint32Array(indices),
    uvs: new Float32Array(uvs),
    sourceFormat: 'builtin'
  });
}

function smoothstepLocal(e0: number, e1: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export function createDoorHandleMesh(): MeshData {
  const geoms: THREE.BufferGeometry[] = [];
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-88, 0, 0),
    new THREE.Vector3(-62, 28, 0),
    new THREE.Vector3(-28, 42, 0),
    new THREE.Vector3(28, 42, 0),
    new THREE.Vector3(62, 28, 0),
    new THREE.Vector3(88, 0, 0)
  ]);
  const tube = new THREE.TubeGeometry(curve, 72, 14, 18, false);
  tube.scale(1, 1, 1.22);
  geoms.push(tube);

  for (const x of [-88, 88]) {
    const cap = new THREE.SphereGeometry(14.2, 24, 16);
    cap.scale(1, 0.92, 1.22);
    cap.translate(x, 0, 0);
    geoms.push(cap);
  }

  for (const x of [-66, 66]) {
    const pedestal = new RoundedBoxGeometry(38, 34, 46, 5, 9);
    pedestal.translate(x, -15, 0);
    geoms.push(pedestal);

    const neck = new RoundedBoxGeometry(28, 24, 34, 4, 8);
    neck.translate(x, 2, 0);
    geoms.push(neck);
  }

  const positions: number[] = [];
  const indices: number[] = [];
  for (const geo of geoms) {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const start = positions.length / 3;
    for (let i = 0; i < pos.count; i++) positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    if (geo.index) {
      for (let i = 0; i < geo.index.count; i++) indices.push(start + geo.index.getX(i));
    } else {
      for (let i = 0; i < pos.count; i++) indices.push(start + i);
    }
    geo.dispose();
  }

  return centerMeshData(
    createMeshData({
      name: '弧面车门把手',
      positions: new Float32Array(positions),
      indices: new Uint32Array(indices),
      sourceFormat: 'builtin'
    })
  );
}

export function createDemoMeshes(): MeshData[] {
  return [createDoorHandleMesh(), createConsolePanelMesh()];
}

export function vecFromThree(v: THREE.Vector3): Vec3 {
  return [v.x, v.y, v.z];
}
