import type { Bounds, ConcaveEdge, MeshData, Vec3 } from './types';
import { computeBounds, cross, dot, normalize, sub } from './mathUtils';

interface BuildTriangle {
  i0: number;
  i1: number;
  i2: number;
  centroid: Vec3;
  normal: Vec3;
  area: number;
  bounds: Bounds;
}

interface BVHNode {
  bounds: Bounds;
  left: number;
  right: number;
  firstTri: number;
  triCount: number;
}

export interface ClosestHit {
  distance: number;
  point: Vec3;
  triangleIndex: number;
  normal: Vec3;
  signedDistance: number;
}

export interface RayHit {
  distance: number;
  point: Vec3;
  triangleIndex: number;
}

function triangleBounds(a: Vec3, b: Vec3, c: Vec3): Bounds {
  const min: Vec3 = [
    Math.min(a[0], b[0], c[0]),
    Math.min(a[1], b[1], c[1]),
    Math.min(a[2], b[2], c[2])
  ];
  const max: Vec3 = [
    Math.max(a[0], b[0], c[0]),
    Math.max(a[1], b[1], c[1]),
    Math.max(a[2], b[2], c[2])
  ];
  const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  return { min, max, center, size, radius: Math.hypot(...size) / 2 };
}

function mergeBounds(a: Bounds, b: Bounds): Bounds {
  const min: Vec3 = [
    Math.min(a.min[0], b.min[0]),
    Math.min(a.min[1], b.min[1]),
    Math.min(a.min[2], b.min[2])
  ];
  const max: Vec3 = [
    Math.max(a.max[0], b.max[0]),
    Math.max(a.max[1], b.max[1]),
    Math.max(a.max[2], b.max[2])
  ];
  const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  return { min, max, center, size, radius: Math.hypot(...size) / 2 };
}

export function computeNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const ia = indices[i] * 3;
    const ib = indices[i + 1] * 3;
    const ic = indices[i + 2] * 3;
    const a: Vec3 = [positions[ia], positions[ia + 1], positions[ia + 2]];
    const b: Vec3 = [positions[ib], positions[ib + 1], positions[ib + 2]];
    const c: Vec3 = [positions[ic], positions[ic + 1], positions[ic + 2]];
    const n = cross(sub(b, a), sub(c, a));
    for (const idx of [ia, ib, ic]) {
      normals[idx] += n[0];
      normals[idx + 1] += n[1];
      normals[idx + 2] += n[2];
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const n = normalize([normals[i], normals[i + 1], normals[i + 2]]);
    normals[i] = n[0];
    normals[i + 1] = n[1];
    normals[i + 2] = n[2];
  }
  return normals;
}

export function createMeshData(init: {
  name: string;
  positions: Float32Array | number[];
  indices: Uint32Array | number[];
  normals?: Float32Array;
  uvs?: Float32Array;
  sourceFormat?: MeshData['sourceFormat'];
}): MeshData {
  const positions = init.positions instanceof Float32Array ? init.positions : Float32Array.from(init.positions);
  const indices = init.indices instanceof Uint32Array ? init.indices : Uint32Array.from(init.indices);
  const normals = init.normals ?? computeNormals(positions, indices);
  const bounds = computeBounds(positions);
  return {
    name: init.name,
    positions,
    normals,
    indices,
    uvs: init.uvs,
    bounds,
    sourceFormat: init.sourceFormat,
    units: 'mm'
  };
}

function closestPointOnTriangle(p: Vec3, a: Vec3, b: Vec3, c: Vec3): { point: Vec3; distanceSq: number } {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return { point: a, distanceSq: distSq(p, a) };

  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return { point: b, distanceSq: distSq(p, b) };

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    const point: Vec3 = [a[0] + v * ab[0], a[1] + v * ab[1], a[2] + v * ab[2]];
    return { point, distanceSq: distSq(p, point) };
  }

  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return { point: c, distanceSq: distSq(p, c) };

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    const point: Vec3 = [a[0] + w * ac[0], a[1] + w * ac[1], a[2] + w * ac[2]];
    return { point, distanceSq: distSq(p, point) };
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d1 - d2 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d1 - d2));
    const point: Vec3 = [b[0] + w * (c[0] - b[0]), b[1] + w * (c[1] - b[1]), b[2] + w * (c[2] - b[2])];
    return { point, distanceSq: distSq(p, point) };
  }

  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  const point: Vec3 = [
    a[0] + ab[0] * v + ac[0] * w,
    a[1] + ab[1] * v + ac[1] * w,
    a[2] + ab[2] * v + ac[2] * w
  ];
  return { point, distanceSq: distSq(p, point) };
}

interface RawClosestScratch {
  x: number;
  y: number;
  z: number;
  distSq: number;
}

const rawClosestScratch: RawClosestScratch = { x: 0, y: 0, z: 0, distSq: Infinity };

/** Robust allocation-free triangle closest point: plane projection plus edge Voronoi fallback. */
function closestPointOnTriangleRaw(
  v: Float32Array,
  o: number,
  px: number,
  py: number,
  pz: number,
  out: RawClosestScratch
): RawClosestScratch {
  const ax = v[o];
  const ay = v[o + 1];
  const az = v[o + 2];
  const bx = v[o + 3];
  const by = v[o + 4];
  const bz = v[o + 5];
  const cx = v[o + 6];
  const cy = v[o + 7];
  const cz = v[o + 8];

  const abx = bx - ax;
  const aby = by - ay;
  const abz = bz - az;
  const acx = cx - ax;
  const acy = cy - ay;
  const acz = cz - az;
  const apx = px - ax;
  const apy = py - ay;
  const apz = pz - az;

  const d00 = abx * abx + aby * aby + abz * abz;
  const d01 = abx * acx + aby * acy + abz * acz;
  const d11 = acx * acx + acy * acy + acz * acz;
  const d20 = apx * abx + apy * aby + apz * abz;
  const d21 = apx * acx + apy * acy + apz * acz;
  const denom = d00 * d11 - d01 * d01;

  let bestX = ax;
  let bestY = ay;
  let bestZ = az;
  let bestDistSq = (px - ax) ** 2 + (py - ay) ** 2 + (pz - az) ** 2;

  const consider = (qx: number, qy: number, qz: number) => {
    const dd = (px - qx) ** 2 + (py - qy) ** 2 + (pz - qz) ** 2;
    if (dd < bestDistSq) {
      bestDistSq = dd;
      bestX = qx;
      bestY = qy;
      bestZ = qz;
    }
  };

  const closestSegment = (
    p1x: number, p1y: number, p1z: number,
    p2x: number, p2y: number, p2z: number
  ) => {
    const ex = p2x - p1x;
    const ey = p2y - p1y;
    const ez = p2z - p1z;
    const t = clampNumber(((px - p1x) * ex + (py - p1y) * ey + (pz - p1z) * ez) / Math.max(1e-12, ex * ex + ey * ey + ez * ez), 0, 1);
    consider(p1x + ex * t, p1y + ey * t, p1z + ez * t);
  };

  if (Math.abs(denom) > 1e-10) {
    const baryV = (d11 * d20 - d01 * d21) / denom;
    const baryW = (d00 * d21 - d01 * d20) / denom;
    const baryU = 1 - baryV - baryW;
    if (baryU >= -1e-7 && baryV >= -1e-7 && baryW >= -1e-7) {
      consider(
        ax + abx * baryV + acx * baryW,
        ay + aby * baryV + acy * baryW,
        az + abz * baryV + acz * baryW
      );
    }
  }

  closestSegment(ax, ay, az, bx, by, bz);
  closestSegment(bx, by, bz, cx, cy, cz);
  closestSegment(cx, cy, cz, ax, ay, az);

  out.x = bestX;
  out.y = bestY;
  out.z = bestZ;
  out.distSq = bestDistSq;
  return out;
}

function clampNumber(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

function distSq(a: Vec3, b: Vec3): number {
  const x = a[0] - b[0];
  const y = a[1] - b[1];
  const z = a[2] - b[2];
  return x * x + y * y + z * z;
}

function aabbDistanceSq(b: Bounds, p: Vec3): number {
  let d = 0;
  for (let i = 0 as 0 | 1 | 2; i < 3; i = (i + 1) as 0 | 1 | 2) {
    if (p[i] < b.min[i]) d += (b.min[i] - p[i]) ** 2;
    else if (p[i] > b.max[i]) d += (p[i] - b.max[i]) ** 2;
  }
  return d;
}

function rayAABB(b: Bounds, origin: Vec3, dir: Vec3, maxT: number): boolean {
  let tmin = 0;
  let tmax = maxT;
  for (let i = 0 as 0 | 1 | 2; i < 3; i = (i + 1) as 0 | 1 | 2) {
    const inv = 1 / (dir[i] || 1e-12);
    let t1 = (b.min[i] - origin[i]) * inv;
    let t2 = (b.max[i] - origin[i]) * inv;
    if (inv < 0) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmax < tmin) return false;
  }
  return true;
}

export class BVH {
  readonly mesh: MeshData;
  private triangles: BuildTriangle[] = [];
  private nodes: BVHNode[] = [];
  private orderedIndices: Uint32Array;
  private triVerts!: Float32Array;
  private triNormals!: Float32Array;

  constructor(mesh: MeshData, triangleSubset?: Uint32Array | number[]) {
    this.mesh = mesh;
    const count = triangleSubset ? triangleSubset.length : mesh.indices.length / 3;
    const source = triangleSubset ?? null;
    this.orderedIndices = new Uint32Array(count);
    for (let k = 0; k < count; k++) {
      const tri = source ? source[k] : k;
      const ia = mesh.indices[tri * 3];
      const ib = mesh.indices[tri * 3 + 1];
      const ic = mesh.indices[tri * 3 + 2];
      const a = this.vertex(ia);
      const b = this.vertex(ib);
      const c = this.vertex(ic);
      const ab = sub(b, a);
      const ac = sub(c, a);
      const crossV = cross(ab, ac);
      const area = Math.hypot(...crossV) * 0.5;
      const normal = area > 1e-12 ? scale3(crossV, 1 / (2 * area)) : [0, 1, 0] as Vec3;
      const centroid: Vec3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
      this.triangles.push({ i0: ia, i1: ib, i2: ic, centroid, normal, area, bounds: triangleBounds(a, b, c) });
      this.orderedIndices[k] = k;
    }
    this.triVerts = new Float32Array(this.triangles.length * 9);
    this.triNormals = new Float32Array(this.triangles.length * 3);
    for (let t = 0; t < this.triangles.length; t++) {
      const tri = this.triangles[t];
      const bases = [tri.i0, tri.i1, tri.i2];
      for (let corner = 0; corner < 3; corner++) {
        const src = bases[corner] * 3;
        const dst = t * 9 + corner * 3;
        this.triVerts[dst] = mesh.positions[src];
        this.triVerts[dst + 1] = mesh.positions[src + 1];
        this.triVerts[dst + 2] = mesh.positions[src + 2];
      }
      this.triNormals[t * 3] = tri.normal[0];
      this.triNormals[t * 3 + 1] = tri.normal[1];
      this.triNormals[t * 3 + 2] = tri.normal[2];
    }

    const rootBounds = this.triangles.reduce((acc, t) => (acc ? mergeBounds(acc, t.bounds) : t.bounds), null as Bounds | null);
    if (rootBounds) {
      this.nodes.push({ bounds: rootBounds, left: -1, right: -1, firstTri: 0, triCount: count });
      this.subdivide(0, 0, count);
    }
  }

  private vertex(index: number): Vec3 {
    const p = index * 3;
    return [this.mesh.positions[p], this.mesh.positions[p + 1], this.mesh.positions[p + 2]];
  }

  private subdivide(nodeId: number, start: number, count: number) {
    const node = this.nodes[nodeId];
    node.firstTri = start;
    node.triCount = count;
    if (count <= 6) return;

    const ext = node.bounds.size;
    const axis = ext[0] > ext[1] && ext[0] > ext[2] ? 0 : ext[1] > ext[2] ? 1 : 2;
    const tris = this.triangles;
    const slice = Array.from(this.orderedIndices.subarray(start, start + count));
    slice.sort((ai, bi) => tris[ai].centroid[axis] - tris[bi].centroid[axis]);
    for (let i = 0; i < count; i++) this.orderedIndices[start + i] = slice[i];

    const mid = count >> 1;
    let leftBounds: Bounds | null = null;
    let rightBounds: Bounds | null = null;
    for (let i = 0; i < mid; i++) {
      const b = tris[this.orderedIndices[start + i]].bounds;
      leftBounds = leftBounds ? mergeBounds(leftBounds, b) : b;
    }
    for (let i = mid; i < count; i++) {
      const b = tris[this.orderedIndices[start + i]].bounds;
      rightBounds = rightBounds ? mergeBounds(rightBounds, b) : b;
    }
    if (!leftBounds || !rightBounds) return;

    const leftId = this.nodes.length;
    this.nodes.push({ bounds: leftBounds, left: -1, right: -1, firstTri: -1, triCount: 0 });
    const rightId = this.nodes.length;
    this.nodes.push({ bounds: rightBounds, left: -1, right: -1, firstTri: -1, triCount: 0 });
    node.left = leftId;
    node.right = rightId;
    node.triCount = 0;
    this.subdivide(leftId, start, mid);
    this.subdivide(rightId, start + mid, count - mid);
  }

  closestPoint(p: Vec3): ClosestHit | null {
    if (!this.nodes.length) return null;
    const px = p[0];
    const py = p[1];
    const pz = p[2];
    let bestDistSq = Infinity;
    let bestX = 0;
    let bestY = 0;
    let bestZ = 0;
    let bestTri = -1;
    const stack: number[] = [0];
    const scratch = rawClosestScratch;
    const verts = this.triVerts;

    while (stack.length) {
      const id = stack.pop()!;
      const node = this.nodes[id];
      if (aabbDistanceSq(node.bounds, p) > bestDistSq) continue;

      if (node.triCount > 0) {
        for (let k = 0; k < node.triCount; k++) {
          const localIndex = this.orderedIndices[node.firstTri + k];
          closestPointOnTriangleRaw(verts, localIndex * 9, px, py, pz, scratch);
          if (scratch.distSq < bestDistSq) {
            bestDistSq = scratch.distSq;
            bestX = scratch.x;
            bestY = scratch.y;
            bestZ = scratch.z;
            bestTri = localIndex;
          }
        }
      } else {
        const dl = aabbDistanceSq(this.nodes[node.left].bounds, p);
        const dr = aabbDistanceSq(this.nodes[node.right].bounds, p);
        if (dl < dr) {
          stack.push(node.right, node.left);
        } else {
          stack.push(node.left, node.right);
        }
      }
    }

    if (bestTri < 0) return null;
    const mesh = this.mesh;
    const ia = mesh.indices[bestTri * 3];
    const ib = mesh.indices[bestTri * 3 + 1];
    const ic = mesh.indices[bestTri * 3 + 2];

    // Interpolated area-weighted vertex normals act as pseudo-normals at edges and avoid
    // misclassifying an outside point near a convex edge as inside from one face plane.
    const ax = verts[bestTri * 9];
    const ay = verts[bestTri * 9 + 1];
    const az = verts[bestTri * 9 + 2];
    const abx = verts[bestTri * 9 + 3] - ax;
    const aby = verts[bestTri * 9 + 4] - ay;
    const abz = verts[bestTri * 9 + 5] - az;
    const acx = verts[bestTri * 9 + 6] - ax;
    const acy = verts[bestTri * 9 + 7] - ay;
    const acz = verts[bestTri * 9 + 8] - az;
    const qax = bestX - ax;
    const qay = bestY - ay;
    const qaz = bestZ - az;
    const d00 = abx * abx + aby * aby + abz * abz;
    const d01 = abx * acx + aby * acy + abz * acz;
    const d11 = acx * acx + acy * acy + acz * acz;
    const d20 = qax * abx + qay * aby + qaz * abz;
    const d21 = qax * acx + qay * acy + qaz * acz;
    const baryDen = d00 * d11 - d01 * d01;
    let bv = Math.abs(baryDen) > 1e-10 ? (d11 * d20 - d01 * d21) / baryDen : 0;
    let bw = Math.abs(baryDen) > 1e-10 ? (d00 * d21 - d01 * d20) / baryDen : 0;
    bv = clampNumber(bv, 0, 1);
    bw = clampNumber(bw, 0, 1);
    if (bv + bw > 1) {
      const sum = bv + bw;
      bv /= sum;
      bw /= sum;
    }
    const bu = 1 - bv - bw;

    let nx = mesh.normals[ia * 3] * bu + mesh.normals[ib * 3] * bv + mesh.normals[ic * 3] * bw;
    let ny = mesh.normals[ia * 3 + 1] * bu + mesh.normals[ib * 3 + 1] * bv + mesh.normals[ic * 3 + 1] * bw;
    let nz = mesh.normals[ia * 3 + 2] * bu + mesh.normals[ib * 3 + 2] * bv + mesh.normals[ic * 3 + 2] * bw;
    const nl = Math.hypot(nx, ny, nz);
    if (nl < 1e-6) {
      const nb = bestTri * 3;
      nx = this.triNormals[nb];
      ny = this.triNormals[nb + 1];
      nz = this.triNormals[nb + 2];
    } else {
      nx /= nl;
      ny /= nl;
      nz /= nl;
    }

    const dx = px - bestX;
    const dy = py - bestY;
    const dz = pz - bestZ;
    const distance = Math.sqrt(bestDistSq);
    const outside = dx * nx + dy * ny + dz * nz >= 0;
    return {
      distance,
      point: [bestX, bestY, bestZ],
      triangleIndex: bestTri,
      normal: [nx, ny, nz],
      signedDistance: outside ? distance : -distance
    };
  }

  rayIntersect(origin: Vec3, dir: Vec3, maxDistance = Infinity): RayHit | null {
    if (!this.nodes.length) return null;
    let bestT = maxDistance;
    let best: RayHit | null = null;
    const stack = [0];

    while (stack.length) {
      const id = stack.pop()!;
      const node = this.nodes[id];
      if (!rayAABB(node.bounds, origin, dir, bestT)) continue;

      if (node.triCount > 0) {
        for (let k = 0; k < node.triCount; k++) {
          const localIndex = this.orderedIndices[node.firstTri + k];
          const tri = this.triangles[localIndex];
          const a = this.vertex(tri.i0);
          const b = this.vertex(tri.i1);
          const c = this.vertex(tri.i2);
          const t = rayTriangle(origin, dir, a, b, c);
          if (t !== null && t > 0.05 && t < bestT) {
            bestT = t;
            best = {
              distance: t,
              point: [origin[0] + dir[0] * t, origin[1] + dir[1] * t, origin[2] + dir[2] * t],
              triangleIndex: localIndex
            };
          }
        }
      } else {
        stack.push(node.left, node.right);
      }
    }
    return best;
  }
}

function rayTriangle(origin: Vec3, dir: Vec3, a: Vec3, b: Vec3, c: Vec3): number | null {
  const eps = 1e-9;
  const edge1 = sub(b, a);
  const edge2 = sub(c, a);
  const h = cross(dir, edge2);
  const det = dot(edge1, h);
  if (det > -eps && det < eps) return null;
  const invDet = 1 / det;
  const s = sub(origin, a);
  const u = invDet * dot(s, h);
  if (u < 0 || u > 1) return null;
  const q = cross(s, edge1);
  const v = invDet * dot(dir, q);
  if (v < 0 || u + v > 1) return null;
  const t = invDet * dot(edge2, q);
  return t > eps ? t : null;
}

function scale3(v: Vec3, s: number): Vec3 {
  return [v[0] * s, v[1] * s, v[2] * s];
}

export function triangleArea(mesh: MeshData, tri: number): number {
  const ia = mesh.indices[tri * 3] * 3;
  const ib = mesh.indices[tri * 3 + 1] * 3;
  const ic = mesh.indices[tri * 3 + 2] * 3;
  const a: Vec3 = [mesh.positions[ia], mesh.positions[ia + 1], mesh.positions[ia + 2]];
  const b: Vec3 = [mesh.positions[ib], mesh.positions[ib + 1], mesh.positions[ib + 2]];
  const c: Vec3 = [mesh.positions[ic], mesh.positions[ic + 1], mesh.positions[ic + 2]];
  return Math.hypot(...cross(sub(b, a), sub(c, a))) * 0.5;
}

export function detectAppearance(mesh: MeshData, bvh?: BVH): {
  appearance: Uint8Array;
  area: number;
  ratio: number;
} {
  const triCount = mesh.indices.length / 3;
  const appearance = new Uint8Array(triCount);
  const rayBvh = bvh ?? new BVH(mesh);
  const diagonal = mesh.bounds.radius * 2 || 100;
  const coneDirs = [
    [1, 0, 0],
    [-1, 0, 0],
    [0, 1, 0],
    [0, 0, 1]
  ];

  let area = 0;
  let total = 0;
  for (let tri = 0; tri < triCount; tri++) {
    const ia = mesh.indices[tri * 3] * 3;
    const ib = mesh.indices[tri * 3 + 1] * 3;
    const ic = mesh.indices[tri * 3 + 2] * 3;
    const a: Vec3 = [mesh.positions[ia], mesh.positions[ia + 1], mesh.positions[ia + 2]];
    const b: Vec3 = [mesh.positions[ib], mesh.positions[ib + 1], mesh.positions[ib + 2]];
    const c: Vec3 = [mesh.positions[ic], mesh.positions[ic + 1], mesh.positions[ic + 2]];
    const centroid: Vec3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    const n = normalize(cross(sub(b, a), sub(c, a)));
    const triArea = Math.hypot(...cross(sub(b, a), sub(c, a))) * 0.5;
    total += triArea;

    let tangent = normalize(cross(n, Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const bitangent = cross(n, tangent);
    const origin: Vec3 = [centroid[0] + n[0] * 0.35, centroid[1] + n[1] * 0.35, centroid[2] + n[2] * 0.35];
    const directions: Vec3[] = [n];
    for (const d of coneDirs) {
      // Four deterministic cone rays around the face normal.
      const dir = normalize([
        n[0] * 0.72 + tangent[0] * 0.55 * d[0] + bitangent[0] * 0.42 * d[2],
        n[1] * 0.72 + tangent[1] * 0.55 * d[0] + bitangent[1] * 0.42 * d[2],
        n[2] * 0.72 + tangent[2] * 0.55 * d[0] + bitangent[2] * 0.42 * d[2]
      ]);
      directions.push(dir);
    }

    let exposedRays = 0;
    for (const dir of directions) {
      const hit = rayBvh.rayIntersect(origin, dir, diagonal * 1.8);
      if (!hit || hit.distance > 8) exposedRays++;
    }
    // A face is an appearance/A surface when a useful outward cone reaches open space.
    const isAppearance = exposedRays >= 2;
    if (isAppearance) {
      appearance[tri] = 1;
      area += triArea;
    }
  }
  return { appearance, area, ratio: total > 0 ? area / total : 0 };
}

interface EdgeRecord {
  tris: number[];
}

export function detectConcaveEdges(mesh: MeshData): ConcaveEdge[] {
  const edgeMap = new Map<string, EdgeRecord>();
  const triCount = mesh.indices.length / 3;
  const key = (a: number, b: number) => (a < b ? `${a}_${b}` : `${b}_${a}`);

  for (let tri = 0; tri < triCount; tri++) {
    const ids = [mesh.indices[tri * 3], mesh.indices[tri * 3 + 1], mesh.indices[tri * 3 + 2]];
    for (let e = 0; e < 3; e++) {
      const a = ids[e];
      const b = ids[(e + 1) % 3];
      const k = key(a, b);
      let rec = edgeMap.get(k);
      if (!rec) {
        rec = { tris: [] };
        edgeMap.set(k, rec);
      }
      rec.tris.push(tri);
    }
  }

  const result: ConcaveEdge[] = [];
  for (const [k, rec] of edgeMap) {
    if (rec.tris.length !== 2) continue;
    const [t1, t2] = rec.tris;
    const n1 = triangleNormal(mesh, t1);
    const n2 = triangleNormal(mesh, t2);
    const c1 = triangleCentroid(mesh, t1);
    const c2 = triangleCentroid(mesh, t2);
    const toward2 = sub(c2, c1);
    const concavity = dot(n1, toward2);
    const angle = Math.acos(Math.max(-1, Math.min(1, dot(n1, n2))));
    if (concavity > 0.35 && angle > 0.18) {
      const [as, bs] = k.split('_').map(Number);
      const ai = as * 3;
      const bi = bs * 3;
      result.push({
        a: as,
        b: bs,
        midpoint: [
          (mesh.positions[ai] + mesh.positions[bi]) / 2,
          (mesh.positions[ai + 1] + mesh.positions[bi + 1]) / 2,
          (mesh.positions[ai + 2] + mesh.positions[bi + 2]) / 2
        ],
        severity: angle
      });
    }
  }
  return result.sort((a, b) => b.severity - a.severity).slice(0, 240);
}

function triangleNormal(mesh: MeshData, tri: number): Vec3 {
  const ia = mesh.indices[tri * 3] * 3;
  const ib = mesh.indices[tri * 3 + 1] * 3;
  const ic = mesh.indices[tri * 3 + 2] * 3;
  const a: Vec3 = [mesh.positions[ia], mesh.positions[ia + 1], mesh.positions[ia + 2]];
  const b: Vec3 = [mesh.positions[ib], mesh.positions[ib + 1], mesh.positions[ib + 2]];
  const c: Vec3 = [mesh.positions[ic], mesh.positions[ic + 1], mesh.positions[ic + 2]];
  return normalize(cross(sub(b, a), sub(c, a)));
}

function triangleCentroid(mesh: MeshData, tri: number): Vec3 {
  const ia = mesh.indices[tri * 3] * 3;
  const ib = mesh.indices[tri * 3 + 1] * 3;
  const ic = mesh.indices[tri * 3 + 2] * 3;
  return [
    (mesh.positions[ia] + mesh.positions[ib] + mesh.positions[ic]) / 3,
    (mesh.positions[ia + 1] + mesh.positions[ib + 1] + mesh.positions[ic + 1]) / 3,
    (mesh.positions[ia + 2] + mesh.positions[ib + 2] + mesh.positions[ic + 2]) / 3
  ];
}

export function isClosedMesh(mesh: MeshData): boolean {
  const counts = new Map<string, number>();
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const ids = [mesh.indices[i], mesh.indices[i + 1], mesh.indices[i + 2]];
    for (let e = 0; e < 3; e++) {
      const a = ids[e];
      const b = ids[(e + 1) % 3];
      const k = a < b ? `${a}_${b}` : `${b}_${a}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
  }
  let boundary = 0;
  for (const v of counts.values()) if (v !== 2) boundary++;
  return boundary < counts.size * 0.02;
}
